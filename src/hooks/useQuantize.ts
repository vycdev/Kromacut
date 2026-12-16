import { useImageEditGuard } from './useImageEditGuard';
import { useEffect, useRef } from 'react';
import { quantizeAlgorithmFor, type QuantizeOp } from '../lib/quantizeImage';
import { createQuantizeRunner, type QuantizeRunnerDeps } from '../lib/quantizeClient';
import { recordHistoryOp } from '../lib/historySteps';
import { colorPassesForApply, type WasmColorPasses } from '../lib/colorPassesWasm';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import { loadWasmKernels, retireWasmKernels } from '../lib/wasmKernels';
import { ALL_BUILTIN_PALETTES } from '../data/palettes';
import { enabledColors } from '../lib/paletteManager';
import { selectedPaletteColors } from '../lib/paletteSelection';
import type { CustomPalette } from '../types';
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
import { autoAlgorithmWeight } from '../lib/algorithmWeight';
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
    onStepChange?: (step: {
        stepIndex: number;
        stepCount: number;
        label: string;
        stepProgress?: number;
    }) => void;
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

const ALGORITHM_LABELS: Record<QuantizeOp['algorithm'], string> = {
    'median-cut': 'Running median cut quantizer',
    kmeans: 'Running k-means quantizer',
    octree: 'Running octree quantizer',
    wu: 'Running Wu quantizer',
    none: 'Preparing source colors',
    posterize: 'Posterizing colors',
};

/** Where the quantized colors end up: a palette, or Auto's count. */
type QuantizeTarget =
    | { kind: 'fixed-palette'; colors: string[] }
    | { kind: 'auto'; finalColors: number };

function quantizePostLabel(target: QuantizeTarget) {
    if (target.kind === 'fixed-palette') return 'Mapping to selected palette';
    return `Reducing palette to ${target.finalColors} colors`;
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
    const applyQuantize = async (canvasPreviewRef: React.RefObject<CanvasPreviewHandle | null>) => {
        const current = beginEdit();
        if (!current || !canvasPreviewRef.current || !imageSrc) return;
        const bump = (value: number) => {
            onProgress?.(clampProgress(value));
        };
        const reportStep = (stepIndex: number, label: string, stepProgress = 0) => {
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
        reportStep(1, 'Loading image data', 0);
        const blob = await canvasPreviewRef.current.exportImageBlob();
        if (!blob || !current()) return;
        reportStep(1, 'Loading image data', 0.2);
        bump(0.02);
        const img = await decodeImage(URL.createObjectURL(blob));
        if (!img || !current()) return;
        reportStep(1, 'Loading image data', 0.4);
        bump(0.04);
        try {
            if (typeof img.decode === 'function') {
                await img.decode();
            }
        } catch {
            // ignore decode errors; onload already fired
        }
        reportStep(1, 'Loading image data', 0.6);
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
        reportStep(1, 'Loading image data', 1);
        bump(0.1);
        await yieldFrame();
        if (!current()) return;
        // Resolve the target first: it decides the intermediate palette size (Algorithm Weight),
        // which is chosen automatically rather than set by the user. The checked palettes map to
        // their enabled colors combined; when none can be found or none has enabled colors, the
        // Apply falls back to Auto's count.
        const paletteIds = selectedPaletteIds;
        const namedPaletteColors = selectedPaletteColors(paletteIds, [
            ...ALL_BUILTIN_PALETTES,
            ...customPalettes.map((p) => ({ id: p.id, colors: enabledColors(p) })),
        ]);
        const target: QuantizeTarget =
            namedPaletteColors.length > 0
                ? { kind: 'fixed-palette', colors: namedPaletteColors }
                : { kind: 'auto', finalColors };
        const weight = autoAlgorithmWeight(
            algorithm,
            target.kind === 'fixed-palette'
                ? { kind: 'fixed-palette' }
                : { kind: 'auto', finalColors: target.finalColors }
        );
        // Algorithm progress maps from 0.10 to 0.65.
        const resolvedAlgorithm = quantizeAlgorithmFor(algorithm);
        const algorithmLabel = ALGORITHM_LABELS[resolvedAlgorithm];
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
        const swatchLabel = 'Collecting final swatches';
        const op: QuantizeOp = {
            type: 'quantize',
            algorithm: resolvedAlgorithm,
            weight,
            target:
                target.kind === 'auto'
                    ? { kind: 'auto', finalColors: target.finalColors }
                    : { kind: 'palette', colors: target.colors, keepDetail },
        };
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
        reportStep(5, 'Encoding processed image', 0);
        const outBlob = await canvasToPngBlob(c);
        if (!outBlob || !current()) return;
        reportStep(5, 'Encoding processed image', 1);
        bump(1);
        const url = createHistoryImageUrl(outBlob);
        recordHistoryOp(url, imageSrc, op);
        setImage(url, true);
        onPaletteGap?.(
            target.kind === 'fixed-palette' && measured.gap
                ? {
                      paletteIds,
                      colors: target.colors,
                      imageSrc: url,
                      gap: measured.gap,
                  }
                : null
        );
    };

    return { applyQuantize };
}
