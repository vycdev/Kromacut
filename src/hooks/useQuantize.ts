import { useImageEditGuard } from './useImageEditGuard';
import {
    posterizeImageData,
    medianCutImageData,
    kmeansImageData,
    octreeImageData,
    wuImageData,
    enforcePaletteSizeAsync,
    mapImageToPalette,
    countImageColors,
} from '../lib/algorithms';
import { WasmColorPasses } from '../lib/colorPassesWasm';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import { loadWasmKernels, retireWasmKernels } from '../lib/wasmKernels';
import { findBuiltInPalette } from '../data/palettes';
import { enabledColors } from '../lib/paletteManager';
import type { CustomPalette } from '../types';
import { rgbToHsl } from '../lib/color';
import { decodeImage } from '../lib/decodeImage';
import {
    clampProgress,
    quantizeAlgorithmProgress,
    quantizePostProgress,
    quantizeSwatchProgress,
} from '../lib/progress';
import type { CanvasPreviewHandle } from '../components/CanvasPreview';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import { autoAlgorithmWeight } from '../lib/algorithmWeight';
import type { AppliedPaletteGap, PaletteGap } from '../lib/paletteMapping';

interface Params {
    algorithm: string;
    finalColors: number;
    selectedPalette: string;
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
async function quantizeWasmPasses(): Promise<WasmColorPasses | undefined> {
    if (!getWasmEnabled()) return undefined;
    try {
        const kernels = await loadWasmKernels();
        if (kernels) {
            return new WasmColorPasses(kernels, (reason) => {
                retireWasmKernels();
                warnWasmFallback(reason);
            });
        }
        warnWasmFallback('this build has no WebAssembly kernels');
    } catch (error) {
        warnWasmFallback(error instanceof Error ? error.message : String(error));
    }
    return undefined;
}

function quantizeAlgorithmLabel(algorithm: string) {
    if (algorithm === 'median-cut') return 'Running median cut quantizer';
    if (algorithm === 'kmeans') return 'Running k-means quantizer';
    if (algorithm === 'octree') return 'Running octree quantizer';
    if (algorithm === 'wu') return 'Running Wu quantizer';
    if (algorithm === 'none') return 'Preparing source colors';
    return 'Posterizing colors';
}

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
    selectedPalette,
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
        // setTimeout(0) schedules on the macrotask queue, guaranteeing a render
        // opportunity between heavy synchronous blocks.
        const yieldFrame = () => new Promise<void>((r) => setTimeout(r, 0));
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
        const data = ctx.getImageData(0, 0, w, h);
        reportStep(1, 'Loading image data', 1);
        bump(0.1);
        await yieldFrame();
        if (!current()) return;
        // helper to finalize alpha after postprocessing
        const finalizeAlpha = (imgd: ImageData) => {
            // Any partially transparent (0<alpha<255) pixel becomes fully opaque
            const dd = imgd.data;
            for (let i = 0; i < dd.length; i += 4) {
                const a = dd[i + 3];
                if (a > 0 && a < 255) dd[i + 3] = 255;
            }
        };
        // Resolve the target first: it decides the intermediate palette size (Algorithm Weight),
        // which is chosen automatically rather than set by the user. A selected palette that
        // can't be found, or has no enabled colors, falls back to Auto's count.
        const customPalette = customPalettes.find((p) => p.id === selectedPalette);
        const namedPaletteColors =
            selectedPalette !== 'auto'
                ? (findBuiltInPalette(selectedPalette)?.colors ??
                  (customPalette ? enabledColors(customPalette) : undefined))
                : undefined;
        const target: QuantizeTarget =
            namedPaletteColors && namedPaletteColors.length > 0
                ? { kind: 'fixed-palette', colors: namedPaletteColors }
                : { kind: 'auto', finalColors };
        const weight = autoAlgorithmWeight(
            algorithm,
            target.kind === 'fixed-palette'
                ? { kind: 'fixed-palette' }
                : { kind: 'auto', finalColors: target.finalColors }
        );
        const wasm = await quantizeWasmPasses();
        if (!current()) return;
        // Algorithm progress maps from 0.10 to 0.65.
        // The algorithm functions now accept { onProgress } and yield internally.
        const algorithmLabel = quantizeAlgorithmLabel(algorithm);
        const algoEnd = quantizeAlgorithmProgress(1);
        const algoProgress = (f: number) => {
            reportStep(2, algorithmLabel, f);
            bump(quantizeAlgorithmProgress(f));
        };
        onStage?.('algorithm');
        reportStep(2, algorithmLabel, 0);
        if (algorithm === 'none') {
            // no algorithm pass, leave data as-is for postprocessing
        } else if (algorithm === 'median-cut')
            await medianCutImageData(data, weight, { onProgress: algoProgress, wasm });
        else if (algorithm === 'kmeans')
            await kmeansImageData(data, weight, { onProgress: algoProgress, wasm });
        else if (algorithm === 'octree')
            await octreeImageData(data, weight, { onProgress: algoProgress, wasm });
        else if (algorithm === 'wu')
            await wuImageData(data, weight, { onProgress: algoProgress, wasm });
        else await posterizeImageData(data, weight, { onProgress: algoProgress, wasm });
        reportStep(2, algorithmLabel, 1);
        bump(algoEnd);
        await yieldFrame();
        if (!current()) return;

        // put algorithm result (or original) into canvas
        onStage?.('post');
        ctx.putImageData(data, 0, 0);
        bump(0.68);
        await yieldFrame();
        if (!current()) return;
        // postprocessing: map to the selected palette, or auto (enforce finalColors)
        const postLabel = quantizePostLabel(target);
        const postEnd = quantizePostProgress(1);
        const postProgress = (f: number) => {
            reportStep(3, postLabel, f);
            bump(quantizePostProgress(f));
        };
        reportStep(3, postLabel, 0);
        const measured: { gap: PaletteGap | null } = { gap: null };
        if (target.kind === 'auto') {
            await enforcePaletteSizeAsync(data, target.finalColors, postProgress, { wasm });
        } else {
            await mapImageToPalette(data, target.colors, {
                onProgress: postProgress,
                wasm,
                keepDetail,
                onPaletteGap: (gap) => {
                    measured.gap = gap;
                },
            });
        }
        ctx.putImageData(data, 0, 0);
        reportStep(3, postLabel, 1);
        bump(postEnd);
        await yieldFrame();
        if (!current()) return;
        // Normalize any partial alpha AFTER post processing so uniqueness isn't skewed
        finalizeAlpha(data);
        ctx.putImageData(data, 0, 0);
        bump(0.88);
        await yieldFrame();
        if (!current()) return;
        // diagnostic: log final counts and what was applied

        // immediate swatches
        try {
            onStage?.('swatches');
            const swatchLabel = 'Collecting final swatches';
            reportStep(4, swatchLabel, 0);
            const dd = data.data;
            const SWATCH_CAP = 2 ** 14;
            const total = dd.length / 4;
            const colors = await countImageColors(
                dd,
                (fraction) => {
                    reportStep(4, swatchLabel, fraction);
                    bump(quantizeSwatchProgress(fraction * total, total));
                },
                { wasm }
            );
            if (!current()) return;
            let transparentCount = total;
            for (const { count } of colors) transparentCount -= count;
            // Most used first; the sort is stable, so equal counts keep first-appearance order.
            const topLocal = [...colors]
                .sort((a, b) => b.count - a.count)
                .slice(0, Math.min(colors.length, SWATCH_CAP))
                .map(({ key, count }) => {
                    const r = (key >> 16) & 0xff;
                    const g = (key >> 8) & 0xff;
                    const b = key & 0xff;
                    const hex =
                        '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
                    return { hex, hsl: rgbToHsl(r, g, b), count };
                });
            topLocal.sort((a, b) => {
                if (a.hsl.h !== b.hsl.h) return a.hsl.h - b.hsl.h;
                if (a.hsl.s !== b.hsl.s) return b.hsl.s - a.hsl.s;
                return b.hsl.l - a.hsl.l;
            });
            const structured = topLocal.map((t) => ({
                hex: t.hex,
                a: 255,
                count: t.count,
                isTransparent: false,
            }));
            if (transparentCount > 0) {
                structured.push({
                    hex: '#000000',
                    a: 0,
                    count: transparentCount,
                    isTransparent: true,
                });
            }
            if (!current()) return;
            onImmediateSwatches(structured);
            reportStep(4, swatchLabel, 1);
        } catch (err) {
            console.warn('immediate swatches failed', err);
        }
        bump(0.98);
        onStage?.('final');
        reportStep(5, 'Encoding processed image', 0);
        const outBlob = await new Promise<Blob | null>((res) =>
            c.toBlob((b) => res(b), 'image/png')
        );
        if (!outBlob || !current()) return;
        reportStep(5, 'Encoding processed image', 1);
        bump(1);
        const url = createHistoryImageUrl(outBlob);
        setImage(url, true);
        onPaletteGap?.(
            target.kind === 'fixed-palette' && measured.gap
                ? {
                      paletteId: selectedPalette,
                      colors: target.colors,
                      imageSrc: url,
                      gap: measured.gap,
                  }
                : null
        );
    };

    return { applyQuantize };
}
