import { useImageEditGuard } from './useImageEditGuard';
import { useEffect, useRef } from 'react';
import type { QuantizeOp } from '../lib/quantizeImage';
import { resolveQuantizeApply, type QuantizeTarget } from '../lib/quantizeApply';
import { createQuantizeRunner, type QuantizeRunnerDeps } from '../lib/quantizeClient';
import { recordHistoryOp } from '../lib/historySteps';
import { colorPassesForApply, type WasmColorPasses } from '../lib/colorPassesWasm';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import { loadWasmKernels, retireWasmKernels } from '../lib/wasmKernels';
import type { CustomPalette, MessageCode, ProgressStep } from '../types';
import { messageCode } from '../lib/messageCode.ts';
import { decodeImage } from '../lib/decodeImage';
import {
    clampProgress,
    quantizeAlgorithmProgress,
    quantizePostProgress,
    quantizeSwatchProgress,
} from '../lib/progress';
import type { CanvasPreviewHandle } from '../components/CanvasPreview';
import { canvasToPngBlob } from './canvasTools';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import type { AppliedPaletteGap } from '../lib/paletteMapping';
import { yieldToEventLoop } from '../lib/yield';

interface Params {
    algorithm: string;
    finalColors: number;
    /** The checked palettes; [] is Auto. */
    selectedPaletteIds: string[];
    customPalettes: CustomPalette[];
    /** "Keep detail" for fixed palettes; Auto and swatch Delete ignore it. */
    keepDetail?: boolean;
    /** Called after each Apply: the gap for a fixed palette, otherwise null. */
    onPaletteGap?: (gap: AppliedPaletteGap | null) => void;
    imageSrc: string | null;
    setImage: (url: string | null, pushHistory?: boolean) => void;
    onImmediateSwatches: (
        colors: {
            hex: string;
            a: number;
            count: number;
            isTransparent?: boolean;
        }[]
    ) => void;
    onProgress?: (value: number) => void;
    onStage?: (stage: 'load' | 'algorithm' | 'post' | 'swatches' | 'final') => void;
    onStepChange?: (step: ProgressStep) => void;
}

const QUANTIZE_STEP_COUNT = 5;

let warnedWasmFallback = false;
function warnWasmFallback(reason: string) {
    if (warnedWasmFallback) return;
    warnedWasmFallback = true;
    console.warn(`Quantize used JavaScript instead of WebAssembly: ${reason}`);
}

/**
 * The WebAssembly kernels for this Apply's pixel passes when the experimental switch is on, or
 * undefined. They give the same pixels as JavaScript; if they cannot load, or one fails, the
 * passes run in JavaScript, and a kernel that failed is not used again this session.
 */
export function quantizeWasmPasses(): Promise<WasmColorPasses | undefined> {
    if (!getWasmEnabled()) return Promise.resolve(undefined);
    return colorPassesForApply(loadWasmKernels, retireWasmKernels, warnWasmFallback);
}

/** How a quantize runner reaches WebAssembly here, and reports falling back to JavaScript. */
export const quantizeRunnerDeps: QuantizeRunnerDeps = {
    mainThreadWasm: quantizeWasmPasses,
    onWasmFallback: warnWasmFallback,
    retireMainThreadWasm: retireWasmKernels,
};

const ALGORITHM_LABELS: Record<QuantizeOp['algorithm'], MessageCode> = {
    'median-cut': messageCode('messages:progress.medianCut'),
    kmeans: messageCode('messages:progress.kMeans'),
    octree: messageCode('messages:progress.octree'),
    wu: messageCode('messages:progress.wu'),
    none: messageCode('messages:progress.sourceColors'),
    posterize: messageCode('messages:progress.posterize'),
};
const LOADING_LABEL = messageCode('messages:progress.loadImage');
const SWATCH_LABEL = messageCode('messages:progress.collectSwatches');
const ENCODING_LABEL = messageCode('messages:progress.encodeImage');

function quantizePostLabel(target: QuantizeTarget): MessageCode {
    if (target.kind === 'fixed-palette') return messageCode('messages:progress.selectedPalette');
    return messageCode('messages:progress.reducePalette', { count: target.finalColors });
}

export function useQuantize({
    algorithm,
    finalColors,
    selectedPaletteIds,
    customPalettes,
    keepDetail = false,
    onPaletteGap,
    imageSrc,
    setImage,
    onImmediateSwatches,
    onProgress,
    onStage,
    onStepChange,
}: Params) {
    const beginEdit = useImageEditGuard(imageSrc, false);
    const runnerRef = useRef<ReturnType<typeof createQuantizeRunner> | null>(null);
    useEffect(
        () => () => {
            runnerRef.current?.dispose();
            runnerRef.current = null;
        },
        []
    );
    const applyQuantize = async (
        canvasPreviewRef: React.RefObject<CanvasPreviewHandle | null>,
        /** The algorithm to use, when it was chosen together with this Apply. */
        chosenAlgorithm = algorithm
    ) => {
        const current = beginEdit();
        if (!current || !canvasPreviewRef.current || !imageSrc) return;
        const bump = (value: number) => {
            onProgress?.(clampProgress(value));
        };
        const reportStep = (stepIndex: number, label: MessageCode, stepProgress = 0) => {
            onStepChange?.({
                stepIndex,
                stepCount: QUANTIZE_STEP_COUNT,
                label,
                stepProgress: clampProgress(stepProgress),
            });
        };
        // Yield to the event loop so the browser can paint the progress bar.
        const yieldFrame = yieldToEventLoop;
        bump(0.01);
        onStage?.('load');
        reportStep(1, LOADING_LABEL, 0);
        const blob = await canvasPreviewRef.current.exportImageBlob();
        if (!blob || !current()) return;
        reportStep(1, LOADING_LABEL, 0.2);
        bump(0.02);
        const img = await decodeImage(URL.createObjectURL(blob));
        if (!img || !current()) return;
        reportStep(1, LOADING_LABEL, 0.4);
        bump(0.04);
        try {
            if (typeof img.decode === 'function') {
                await img.decode();
            }
        } catch {
            // ignore decode errors; onload already fired
        }
        reportStep(1, LOADING_LABEL, 0.6);
        bump(0.06);
        await yieldFrame();
        if (!current()) return;

        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        reportStep(1, LOADING_LABEL, 1);
        bump(0.1);
        await yieldFrame();
        if (!current()) return;
        // The target decides the intermediate palette size (Algorithm Weight); see
        // resolveQuantizeApply.
        const { target, op } = resolveQuantizeApply({
            algorithm: chosenAlgorithm,
            finalColors,
            selectedPaletteIds,
            customPalettes,
            keepDetail,
        });
        // Algorithm progress maps from 0.10 to 0.65.
        const algorithmLabel = ALGORITHM_LABELS[op.algorithm];
        const algoEnd = quantizeAlgorithmProgress(1);
        const algoProgress = (f: number) => {
            reportStep(2, algorithmLabel, f);
            bump(quantizeAlgorithmProgress(f));
        };
        onStage?.('algorithm');
        reportStep(2, algorithmLabel, 0);
        // postprocessing: map to the selected palette, or auto (enforce finalColors)
        const postLabel = quantizePostLabel(target);
        const postEnd = quantizePostProgress(1);
        const postProgress = (f: number) => {
            reportStep(3, postLabel, f);
            bump(quantizePostProgress(f));
        };
        const swatchLabel = SWATCH_LABEL;
        // The passes and the swatch count run in the quantize worker (or here, without one).
        runnerRef.current ??= createQuantizeRunner(quantizeRunnerDeps);
        const quantized = await runnerRef.current.run({
            readPixels: () => ctx.getImageData(0, 0, w, h),
            settings: op,
            wasm: getWasmEnabled(),
            swatches: true,
            isCurrent: current,
            onAlgorithmProgress: algoProgress,
            onAlgorithmDone: async () => {
                reportStep(2, algorithmLabel, 1);
                bump(algoEnd);
                await yieldFrame();
                if (!current()) return;
                onStage?.('post');
                bump(0.68);
                await yieldFrame();
                reportStep(3, postLabel, 0);
            },
            onPostProgress: postProgress,
            onPostDone: async () => {
                reportStep(3, postLabel, 1);
                bump(postEnd);
                await yieldFrame();
            },
            onSwatchesStart: async () => {
                bump(0.88);
                await yieldFrame();
                onStage?.('swatches');
                reportStep(4, swatchLabel, 0);
            },
            onSwatchProgress: (fraction) => {
                reportStep(4, swatchLabel, fraction);
                bump(quantizeSwatchProgress(fraction * w * h, w * h));
            },
        });
        if (!quantized || !current()) return;
        ctx.putImageData(new ImageData(quantized.pixels, w, h), 0, 0);
        const measured = { gap: quantized.gap };
        if (quantized.swatches) {
            onImmediateSwatches(quantized.swatches);
            reportStep(4, swatchLabel, 1);
        } else {
            console.warn('immediate swatches failed', quantized.swatchError);
        }
        bump(0.98);
        onStage?.('final');
        reportStep(5, ENCODING_LABEL, 0);
        const outBlob = await canvasToPngBlob(c);
        if (!outBlob || !current()) return;
        reportStep(5, ENCODING_LABEL, 1);
        bump(1);
        const url = createHistoryImageUrl(outBlob);
        recordHistoryOp(url, imageSrc, op);
        setImage(url, true);
        onPaletteGap?.(
            target.kind === 'fixed-palette' && measured.gap
                ? {
                      paletteIds: selectedPaletteIds,
                      colors: target.colors,
                      imageSrc: url,
                      gap: measured.gap,
                  }
                : null
        );
    };

    return { applyQuantize };
}
