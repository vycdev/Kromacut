import { useCallback, useEffect, useRef } from 'react';
import { translate } from '../lib/i18n';
import { messageCode, type MessageTranslator } from '../lib/messageCode.ts';
import { failureText } from '../lib/failureMessage.ts';
import { englishMessageText } from '../lib/messageError.ts';
import type { RefObject } from 'react';
import type { MessageCode } from '../types';
import type { CanvasPreviewHandle } from '../types/workspace';
import type { SwatchEntry } from './useSwatches';
import { clampProgress } from '../lib/progress';
import { saveBlobToFile } from './saveBlobToFile';
import { canvasToPngBlob } from './canvasTools';
import { openModelInSlicer, type SlicerApp } from '../lib/desktopSlicer';
import type * as THREE from 'three';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import type { PictureOptions } from '../lib/pictureOptions';
import { recordHistoryOp } from '../lib/historySteps';
import { mergeColors, parseRgbaHex, swatchRgba, type Rgba } from '../lib/colorMerge';
import { delay, nextAnimationFrame } from '../lib/yield';

interface UseAppHandlersParams {
    /**
     * Take the shared image-edit lock, as Quantize and Dedither do, so no other edit can land
     * while a swatch remap encodes. Returns null when another edit holds it.
     */
    beginExclusiveEdit: () => (() => boolean) | null;
    endExclusiveEdit: () => void;
    canvasPreviewRef: RefObject<CanvasPreviewHandle | null>;
    /** The 3D view as it is on screen; null when it cannot be drawn. */
    capturePicture: (options: PictureOptions) => HTMLCanvasElement | null;
    imageSrc?: string | null;
    invalidate: () => void;
    setImage: (url: string, push?: boolean) => void;
    setExportingSTL: (b: boolean) => void;
    setExportProgress: (n: number) => void;
    setExportStep?: (step: ExportProgressStep) => void;
    exportingSTL: boolean;
    /** A 3D build is starting or running, so the exported mesh may not match its settings. */
    threeDBuildBusy: boolean;
    /** Flat Paint and multi-head models only export correctly as 3MF. */
    stlUnavailable?: boolean;
    exportObjectToStlBlob: (
        object: THREE.Object3D,
        onProgress?: (p: number) => void
    ) => Promise<Blob>;
    exportObjectTo3MFBlob: (
        object: THREE.Object3D,
        onProgress?: (p: number) => void,
        onZipProgress?: (progress: { percent: number; currentFile?: string | null }) => void
    ) => Promise<Blob>;
    /**
     * Called after a model export reaches its destination (not when a save is cancelled), with
     * the saved file's name or path for a 3MF download.
     */
    onModelExported?: (downloaded3mf: string | null) => void;
    /** A swatch merge or recolor is being encoded; another must wait until it lands. */
    onSwatchRemapBusyChange?: (busy: boolean) => void;
}

/** Alerts a failed export: its title, then why when that is known (memory, a lib reason). */
function alertFailure(key: string, error: unknown) {
    alert(failureText(translate(key), error, translate as MessageTranslator));
}

export interface ExportProgressStep {
    title: MessageCode;
    stepLabel: MessageCode;
    stepIndex: number;
    stepCount: number;
    stepProgress?: number;
}

export const DEFAULT_EXPORT_STEP: ExportProgressStep = {
    title: messageCode('messages:progress.exportModel'),
    stepLabel: messageCode('messages:progress.prepareExport'),
    stepIndex: 1,
    stepCount: 1,
};

function createExportProgressReporter(
    setExportProgress: (n: number) => void,
    onSample?: (progress: number) => void
) {
    let lastProgressUpdate = 0;

    return (progress: number) => {
        const clamped = clampProgress(progress);
        const now = performance.now();
        onSample?.(clamped);

        if (clamped >= 1 || now - lastProgressUpdate >= 250) {
            lastProgressUpdate = now;
            setExportProgress(clamped);
        }
    };
}

async function waitForOverlayPaint() {
    await nextAnimationFrame();
    await nextAnimationFrame();
}

async function keepOverlayVisibleSince(startedAt: number, minMs = 300) {
    const remainingMs = minMs - (performance.now() - startedAt);
    if (remainingMs > 0) {
        await delay(remainingMs);
    }
}

const COMPRESSION_STEPS = {
    start: messageCode('messages:progress.startCompression'),
    compress: messageCode('messages:progress.compress'),
    finish: messageCode('messages:progress.finishCompression'),
};

function compressionStepLabel(percent: number): MessageCode {
    const roundedPercent = Math.max(0, Math.min(100, Math.floor(percent)));
    if (roundedPercent <= 0) return COMPRESSION_STEPS.start;
    if (roundedPercent >= 100) return COMPRESSION_STEPS.finish;
    return COMPRESSION_STEPS.compress;
}

/** Where a finished 3MF goes: a saved file, or the desktop's default 3MF app. */
interface ThreeMFDestination {
    /** Saves a file, rather than handing the model to a slicer. */
    download?: boolean;
    stepLabel: MessageCode;
    /** Resolves to null when the user cancels, such as closing the desktop save dialog. */
    deliver: (blob: Blob, fileName: string) => Promise<string | null>;
    failureMessage: string;
}

interface KromacutWindow extends Window {
    __KROMACUT_LAST_MESH?: THREE.Object3D;
}

function createPercentStepThrottler(onStep: (percent: number) => void) {
    let lastPercent = -1;
    return (rawPercent: number) => {
        const percent = Math.max(0, Math.min(100, Math.floor(rawPercent)));
        if (percent !== 0 && percent !== 100 && percent < lastPercent + 5) return;
        lastPercent = percent;
        onStep(percent);
    };
}

function exportFileName(extension: string, name = 'kromacut') {
    const timestamp = new Date().toISOString().slice(0, 10);
    return `${name}-${timestamp}.${extension}`;
}

export function useAppHandlers(params: UseAppHandlersParams) {
    const {
        beginExclusiveEdit,
        endExclusiveEdit,
        canvasPreviewRef,
        capturePicture,
        imageSrc,
        invalidate,
        setImage,
        setExportingSTL,
        setExportProgress,
        setExportStep,
        exportingSTL,
        threeDBuildBusy,
        stlUnavailable = false,
        exportObjectToStlBlob,
        exportObjectTo3MFBlob,
        onModelExported,
        onSwatchRemapBusyChange,
    } = params;

    const exportResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const remapBusyRef = useRef(false);

    const cancelExportReset = useCallback(() => {
        if (exportResetTimerRef.current === null) return;
        clearTimeout(exportResetTimerRef.current);
        exportResetTimerRef.current = null;
    }, []);

    const scheduleExportReset = useCallback(() => {
        cancelExportReset();
        exportResetTimerRef.current = setTimeout(() => {
            exportResetTimerRef.current = null;
            setExportProgress(0);
            setExportStep?.(DEFAULT_EXPORT_STEP);
        }, 300);
    }, [cancelExportReset, setExportProgress, setExportStep]);

    useEffect(() => cancelExportReset, [cancelExportReset]);

    const onExportImage = useCallback(async () => {
        if (!canvasPreviewRef.current) return;
        try {
            const blob = await canvasPreviewRef.current.exportImageBlob();
            if (!blob) {
                alert(translate('messages:files.noImage'));
                return;
            }
            await saveBlobToFile(blob, {
                defaultFileName: exportFileName('png'),
                extension: 'png',
                filterName: messageCode('messages:files.png'),
            });
        } catch (err) {
            console.warn('Image export failed', err);
            alertFailure('messages:files.imageFailed', err);
        }
    }, [canvasPreviewRef]);

    /** Puts the image on the clipboard; true once it is there. */
    const onCopyImage = useCallback(async () => {
        const image = canvasPreviewRef.current?.exportImageBlob();
        if (!image) return false;
        try {
            // Safari only allows the write during the click, so the picture follows as a promise.
            const png = image.then((blob) => blob ?? Promise.reject(new Error('No image')));
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
            return true;
        } catch (err) {
            console.warn('Image copy failed', err);
            alert(translate('messages:files.copyFailed'));
            return false;
        }
    }, [canvasPreviewRef]);

    const onSavePicture = useCallback(
        async (options: PictureOptions) => {
            try {
                const picture = capturePicture(options);
                const blob = picture && (await canvasToPngBlob(picture));
                if (!blob) {
                    alert(translate('messages:files.modelNotReady'));
                    return;
                }
                await saveBlobToFile(blob, {
                    defaultFileName: exportFileName('png', 'kromacut-3d'),
                    extension: 'png',
                    filterName: messageCode('messages:files.png'),
                });
            } catch (err) {
                console.warn('3D picture could not be saved', err);
                alertFailure('messages:files.imageFailed', err);
            }
        },
        [capturePicture]
    );

    const runModelExport = useCallback(
        async (destination: ThreeMFDestination | 'stl') => {
            const stl = destination === 'stl';
            if (exportingSTL || (stl && stlUnavailable)) return;
            // Flat Paint and multi-head meshes may outlive their build snapshot briefly.
            const readMesh = () => {
                const mesh = (window as KromacutWindow).__KROMACUT_LAST_MESH;
                return stl && mesh?.userData.kromacutStlUnavailable ? undefined : mesh;
            };
            const mesh = readMesh();
            if (!mesh || threeDBuildBusy) {
                alert(translate('messages:files.modelNotReady'));
                return;
            }
            const title = stl
                ? messageCode('messages:progress.exportStl')
                : messageCode('messages:progress.export3mf');
            const writing = stl
                ? messageCode('messages:progress.writeStl')
                : messageCode('messages:progress.write3mf');
            const stepCount = stl ? 2 : 3;
            const report = (stepIndex: number, stepLabel: MessageCode, stepProgress: number) =>
                setExportStep?.({ title, stepLabel, stepIndex, stepCount, stepProgress });

            cancelExportReset();
            setExportingSTL(true);
            report(1, writing, 0);
            setExportProgress(0);
            const overlayStartedAt = performance.now();
            let delivering = false;
            let savedAs: string | null = null;
            try {
                await waitForOverlayPaint();
                let blob: Blob;
                if (stl) {
                    // A build may have replaced the mesh while the overlay painted.
                    if (readMesh() !== mesh) {
                        alert(translate('messages:files.modelNotReady'));
                        return;
                    }
                    blob = await exportObjectToStlBlob(
                        mesh,
                        createExportProgressReporter(setExportProgress, (p) =>
                            report(1, writing, p)
                        )
                    );
                } else {
                    const geometry = createPercentStepThrottler((p) => report(1, writing, p / 100));
                    const zip = createPercentStepThrottler((p) =>
                        report(2, compressionStepLabel(p), p / 100)
                    );
                    let compressing = false;
                    const progress = createExportProgressReporter(setExportProgress, (p) => {
                        if (p < 0.8) geometry((p / 0.8) * 100);
                        else if (!compressing) {
                            compressing = true;
                            zip(0);
                        }
                    });
                    blob = await exportObjectTo3MFBlob(mesh, progress, (meta) => zip(meta.percent));
                }
                report(
                    stepCount,
                    stl ? messageCode('messages:progress.saveStl') : destination.stepLabel,
                    1
                );
                setExportProgress(1);
                delivering = true;
                savedAs = stl
                    ? await saveBlobToFile(blob, {
                          defaultFileName: exportFileName('stl'),
                          extension: 'stl',
                          filterName: messageCode('messages:files.stl'),
                      })
                    : await destination.deliver(blob, exportFileName('3mf'));
            } catch (err) {
                if (stl) {
                    console.warn('STL export failed', err);
                    alertFailure('messages:files.stlFailed', err);
                } else {
                    console.warn(
                        delivering
                            ? `${englishMessageText(destination.stepLabel)} failed`
                            : '3MF export failed',
                        err
                    );
                    alertFailure(
                        delivering ? destination.failureMessage : 'messages:files.threeMfFailed',
                        err
                    );
                }
            } finally {
                await keepOverlayVisibleSince(overlayStartedAt);
                setExportingSTL(false);
                scheduleExportReset();
            }
            if (savedAs === null) return;
            onModelExported?.(!stl && destination.download ? savedAs : null);
        },
        [
            exportingSTL,
            threeDBuildBusy,
            stlUnavailable,
            exportObjectToStlBlob,
            exportObjectTo3MFBlob,
            cancelExportReset,
            scheduleExportReset,
            setExportingSTL,
            setExportProgress,
            setExportStep,
            onModelExported,
        ]
    );

    const onExportStl = useCallback(() => runModelExport('stl'), [runModelExport]);
    const onExport3MF = useCallback(
        () =>
            runModelExport({
                download: true,
                stepLabel: messageCode('messages:progress.save3mf'),
                deliver: (blob, fileName) =>
                    saveBlobToFile(blob, {
                        defaultFileName: fileName,
                        extension: '3mf',
                        filterName: messageCode('messages:files.threeMf'),
                    }),
                failureMessage: 'messages:files.threeMfFailed',
            }),
        [runModelExport]
    );

    const onOpenInSlicer = useCallback(
        (slicer: SlicerApp | null) =>
            runModelExport({
                stepLabel: messageCode('messages:progress.openInSlicer'),
                deliver: (blob, fileName) => openModelInSlicer(blob, fileName, slicer),
                failureMessage: 'messages:files.slicerFailed',
            }),
        [runModelExport]
    );

    /**
     * Move every pixel of one swatch color to another, as exact RGBA, as one Undo step. Only that
     * color's pixels change; nothing is requantized, and other pixels keep their alpha.
     */
    const remapSwatchColors = useCallback(
        (from: readonly Rgba[], to: Rgba): boolean => {
            const preview = canvasPreviewRef.current;
            // One remap at a time, and never while a touch-up is still being saved: taking the
            // lock then would refuse that stroke's own Undo step. The caller keeps its popover
            // open; the stroke landing changes the image, which closes it.
            if (remapBusyRef.current || !preview || !imageSrc || preview.hasPendingTouchUps?.()) {
                return false;
            }
            // The lock is taken now, on the image the selection belongs to.
            const current = beginExclusiveEdit();
            if (!current) return false;
            let data: ImageData | null = null;
            try {
                data = preview.readImageData();
            } catch (err) {
                console.warn('swatch remap readback failed', err);
            }
            if (!data) {
                endExclusiveEdit();
                return false;
            }
            remapBusyRef.current = true;
            onSwatchRemapBusyChange?.(true);
            void (async () => {
                try {
                    if (mergeColors(data.data, from, to).length === 0) return;
                    const c = document.createElement('canvas');
                    c.width = data.width;
                    c.height = data.height;
                    const ctx = c.getContext('2d');
                    if (!ctx) return;
                    ctx.putImageData(data, 0, 0);
                    const outBlob = await canvasToPngBlob(c);
                    if (!outBlob || !current()) return;
                    const url = createHistoryImageUrl(outBlob);
                    recordHistoryOp(
                        url,
                        imageSrc,
                        from.length === 1
                            ? { type: 'remapColor', from: from[0], to }
                            : { type: 'mergeColors', from: [...from], to }
                    );
                    invalidate();
                    setImage(url, true);
                } catch (err) {
                    if (current()) console.warn('swatch remap failed', err);
                } finally {
                    endExclusiveEdit();
                    remapBusyRef.current = false;
                    onSwatchRemapBusyChange?.(false);
                }
            })();
            return true;
        },
        [
            beginExclusiveEdit,
            endExclusiveEdit,
            canvasPreviewRef,
            imageSrc,
            invalidate,
            setImage,
            onSwatchRemapBusyChange,
        ]
    );

    /**
     * Swap exact colors throughout the image (the filament matcher's choices), as one Undo step.
     * The shared image worker renders the full-resolution result; live adjustments stay live.
     * Returns false when it can't start (another edit holds the lock or is being saved). A render
     * that fails, or yields nothing, while the image is still current shows an error.
     */
    const onApplyColorReplacements = useCallback(
        (replacements: Record<string, string>): boolean => {
            const preview = canvasPreviewRef.current;
            if (
                remapBusyRef.current ||
                !preview?.exportAdjustedImageBlob ||
                !imageSrc ||
                preview.hasPendingTouchUps?.() ||
                Object.keys(replacements).length === 0
            ) {
                return false;
            }
            const current = beginExclusiveEdit();
            if (!current) return false;
            remapBusyRef.current = true;
            onSwatchRemapBusyChange?.(true);
            void (async () => {
                try {
                    // Default adjustments: only the replacements are baked in.
                    const blob = await preview.exportAdjustedImageBlob?.({}, replacements);
                    // A lost lock: the image changed meanwhile, so the result is stale.
                    if (!current()) return;
                    if (!blob) throw new Error('The image worker returned no image');
                    const url = createHistoryImageUrl(blob);
                    recordHistoryOp(url, imageSrc, {
                        type: 'replaceColors',
                        replacements: { ...replacements },
                    });
                    invalidate();
                    setImage(url, true);
                } catch (err) {
                    if (current()) {
                        console.warn('Filament color apply failed', err);
                        alert(translate('workspace:filamentMatch.applyFailed'));
                    }
                } finally {
                    endExclusiveEdit();
                    remapBusyRef.current = false;
                    onSwatchRemapBusyChange?.(false);
                }
            })();
            return true;
        },
        [
            beginExclusiveEdit,
            endExclusiveEdit,
            canvasPreviewRef,
            imageSrc,
            invalidate,
            setImage,
            onSwatchRemapBusyChange,
        ]
    );

    /** Merge image colors into another color already in the image. */
    const onSwatchMerge = useCallback(
        (from: readonly SwatchEntry[], to: SwatchEntry) =>
            remapSwatchColors(
                from.map((s) => swatchRgba(s.hex, s.a)),
                swatchRgba(to.hex, to.a)
            ),
        [remapSwatchColors]
    );

    /** Recolor: replace one image color with any RGBA color ("#rrggbb" or "#rrggbbaa"). */
    const onSwatchApply = useCallback(
        (original: SwatchEntry, newHex: string) =>
            remapSwatchColors([swatchRgba(original.hex, original.a)], parseRgbaHex(newHex)),
        [remapSwatchColors]
    );

    return {
        onExportImage,
        onCopyImage,
        onSavePicture,
        onExportStl,
        onExport3MF,
        onOpenInSlicer,
        onSwatchMerge,
        onSwatchApply,
        onApplyColorReplacements,
    } as const;
}
