import { useCallback, useEffect, useRef } from 'react';
import { translate } from '../lib/i18n';
import type { RefObject } from 'react';
import type { CanvasPreviewHandle } from '../components/CanvasPreview';
import type { SwatchEntry } from './useSwatches';
import { clampProgress } from '../lib/progress';
import { saveBlobToFile } from './saveBlobToFile';
import { openModelInSlicer, type SlicerApp } from '../lib/desktopSlicer';
import type * as THREE from 'three';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import { mergeColor, parseRgbaHex, swatchRgba, type Rgba } from '../lib/colorMerge';

export interface UseAppHandlersParams {
    /**
     * Take the shared image-edit lock, as Quantize and Dedither do, so no other edit can land
     * while a swatch remap encodes. Returns null when another edit holds it.
     */
    beginExclusiveEdit: () => (() => boolean) | null;
    endExclusiveEdit: () => void;
    canvasPreviewRef: RefObject<CanvasPreviewHandle | null>;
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
    /** Called after a model export reaches its destination (not when a save is cancelled). */
    onModelExported?: () => void;
    /** A swatch merge or recolor is being encoded; another must wait until it lands. */
    onSwatchRemapBusyChange?: (busy: boolean) => void;
}

export interface ExportProgressStep {
    title: string;
    stepLabel: string;
    stepIndex: number;
    stepCount: number;
    stepProgress?: number;
}

const DEFAULT_EXPORT_STEP: ExportProgressStep = {
    title: 'Exporting model',
    stepLabel: 'Preparing export',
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

function nextFrame() {
    return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

async function waitForOverlayPaint() {
    await nextFrame();
    await nextFrame();
}

async function keepOverlayVisibleSince(startedAt: number, minMs = 300) {
    const remainingMs = minMs - (performance.now() - startedAt);
    if (remainingMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, remainingMs));
    }
}

function compressionStepLabel(percent: number) {
    const roundedPercent = Math.max(0, Math.min(100, Math.floor(percent)));
    if (roundedPercent <= 0) return 'Starting 3MF package compression';
    if (roundedPercent >= 100) return 'Finalizing compressed 3MF package';
    return 'Compressing 3MF package';
}

/** Where a finished 3MF goes: a saved file, or the desktop's default 3MF app. */
interface ThreeMFDestination {
    stepLabel: string;
    /** Resolves to null when the user cancels, such as closing the desktop save dialog. */
    deliver: (blob: Blob, fileName: string) => Promise<string | null>;
    failureMessage: string;
}

function exportFileName(extension: string) {
    const timestamp = new Date().toISOString().slice(0, 10);
    return `kromacut-${timestamp}.${extension}`;
}

export function useAppHandlers(params: UseAppHandlersParams) {
    const {
        beginExclusiveEdit,
        endExclusiveEdit,
        canvasPreviewRef,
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
                filterName: 'PNG image',
            });
        } catch (err) {
            console.warn('Image export failed', err);
            alert(translate('messages:files.imageFailed'));
        }
    }, [canvasPreviewRef]);

    const onExportStl = useCallback(async () => {
        if (exportingSTL || stlUnavailable) return;
        interface KromacutWindow extends Window {
            __KROMACUT_LAST_MESH?: THREE.Object3D;
        }
        // A Flat Paint or multi-head mesh can outlive its build snapshot briefly.
        const readStlMesh = () => {
            const mesh = (window as KromacutWindow).__KROMACUT_LAST_MESH;
            return mesh && !mesh.userData.kromacutStlUnavailable ? mesh : undefined;
        };
        const threeObject = readStlMesh();
        if (!threeObject || threeDBuildBusy) {
            alert(translate('messages:files.modelNotReady'));
            return;
        }
        // A previous export's reset must not overwrite this export's progress.
        cancelExportReset();
        setExportingSTL(true);
        setExportStep?.({
            title: 'Exporting STL',
            stepLabel: 'Writing STL triangles',
            stepIndex: 1,
            stepCount: 2,
            stepProgress: 0,
        });
        setExportProgress(0);
        const overlayStartedAt = performance.now();
        let exported = false;
        try {
            await waitForOverlayPaint();
            // A build may have replaced the mesh while the overlay painted.
            if (readStlMesh() !== threeObject) {
                alert(translate('messages:files.modelNotReady'));
                return;
            }
            const blob = await exportObjectToStlBlob(
                threeObject,
                createExportProgressReporter(setExportProgress, (progress) => {
                    setExportStep?.({
                        title: 'Exporting STL',
                        stepLabel: 'Writing STL triangles',
                        stepIndex: 1,
                        stepCount: 2,
                        stepProgress: progress,
                    });
                })
            );
            setExportStep?.({
                title: 'Exporting STL',
                stepLabel: 'Saving STL file',
                stepIndex: 2,
                stepCount: 2,
                stepProgress: 1,
            });
            setExportProgress(1);
            const savedPath = await saveBlobToFile(blob, {
                defaultFileName: exportFileName('stl'),
                extension: 'stl',
                filterName: 'STL model',
            });
            exported = savedPath !== null;
        } catch (err) {
            console.warn('STL export failed', err);
            alert(translate('messages:files.stlFailed'));
        } finally {
            await keepOverlayVisibleSince(overlayStartedAt);
            setExportingSTL(false);
            scheduleExportReset();
        }
        if (exported) onModelExported?.();
    }, [
        exportingSTL,
        threeDBuildBusy,
        stlUnavailable,
        exportObjectToStlBlob,
        cancelExportReset,
        scheduleExportReset,
        setExportingSTL,
        setExportProgress,
        setExportStep,
        onModelExported,
    ]);

    const export3MF = useCallback(
        async (destination: ThreeMFDestination) => {
            if (exportingSTL) return;
            interface KromacutWindow extends Window {
                __KROMACUT_LAST_MESH?: THREE.Object3D;
            }
            const threeObject = (window as KromacutWindow).__KROMACUT_LAST_MESH;
            // Also covers exports that start later, such as after a slow slicer check.
            if (!threeObject || threeDBuildBusy) {
                alert(translate('messages:files.modelNotReady'));
                return;
            }
            // A previous export's reset must not overwrite this export's progress.
            cancelExportReset();
            setExportingSTL(true);
            setExportStep?.({
                title: 'Exporting 3MF',
                stepLabel: 'Writing 3MF geometry',
                stepIndex: 1,
                stepCount: 3,
                stepProgress: 0,
            });
            setExportProgress(0);
            const overlayStartedAt = performance.now();
            let delivering = false;
            let exported = false;
            try {
                await waitForOverlayPaint();
                let phase: 'geometry' | 'zip' = 'geometry';
                let lastGeometryStepPercent = -1;
                let lastZipLabelPercent = -1;
                const updateGeometryStep = (progress: number) => {
                    const stepPercent = Math.max(
                        0,
                        Math.min(100, Math.floor((progress / 0.8) * 100))
                    );
                    if (
                        stepPercent !== 0 &&
                        stepPercent !== 100 &&
                        stepPercent < lastGeometryStepPercent + 5
                    ) {
                        return;
                    }

                    lastGeometryStepPercent = stepPercent;
                    setExportStep?.({
                        title: 'Exporting 3MF',
                        stepLabel: 'Writing 3MF geometry',
                        stepIndex: 1,
                        stepCount: 3,
                        stepProgress: stepPercent / 100,
                    });
                };
                const updateZipStep = (percent: number) => {
                    const roundedPercent = Math.max(0, Math.min(100, Math.floor(percent)));
                    if (
                        roundedPercent !== 0 &&
                        roundedPercent !== 100 &&
                        roundedPercent < lastZipLabelPercent + 5
                    ) {
                        return;
                    }

                    lastZipLabelPercent = roundedPercent;
                    setExportStep?.({
                        title: 'Exporting 3MF',
                        stepLabel: compressionStepLabel(roundedPercent),
                        stepIndex: 2,
                        stepCount: 3,
                        stepProgress: roundedPercent / 100,
                    });
                };
                const progressReporter = createExportProgressReporter(
                    setExportProgress,
                    (progress) => {
                        const nextPhase = progress >= 0.8 ? 'zip' : 'geometry';
                        if (nextPhase === 'geometry') {
                            updateGeometryStep(progress);
                            return;
                        }

                        if (phase !== 'zip') {
                            phase = nextPhase;
                            updateZipStep(0);
                        }
                    }
                );
                const blob = await exportObjectTo3MFBlob(threeObject, progressReporter, (meta) =>
                    updateZipStep(meta.percent)
                );
                setExportStep?.({
                    title: 'Exporting 3MF',
                    stepLabel: destination.stepLabel,
                    stepIndex: 3,
                    stepCount: 3,
                    stepProgress: 1,
                });
                setExportProgress(1);
                delivering = true;
                exported = (await destination.deliver(blob, exportFileName('3mf'))) !== null;
            } catch (err) {
                console.warn(
                    delivering ? `${destination.stepLabel} failed` : '3MF export failed',
                    err
                );
                alert(
                    translate(
                        delivering ? destination.failureMessage : 'messages:files.threeMfFailed'
                    )
                );
            } finally {
                await keepOverlayVisibleSince(overlayStartedAt);
                setExportingSTL(false);
                scheduleExportReset();
            }
            if (exported) onModelExported?.();
        },
        [
            exportingSTL,
            threeDBuildBusy,
            exportObjectTo3MFBlob,
            cancelExportReset,
            scheduleExportReset,
            setExportingSTL,
            setExportProgress,
            setExportStep,
            onModelExported,
        ]
    );

    const onExport3MF = useCallback(
        () =>
            export3MF({
                stepLabel: 'Saving 3MF file',
                deliver: (blob, fileName) =>
                    saveBlobToFile(blob, {
                        defaultFileName: fileName,
                        extension: '3mf',
                        filterName: '3MF model',
                    }),
                failureMessage: 'messages:files.threeMfFailed',
            }),
        [export3MF]
    );

    const onOpenInSlicer = useCallback(
        (slicer: SlicerApp | null) =>
            export3MF({
                stepLabel: 'Opening 3MF in slicer',
                deliver: (blob, fileName) => openModelInSlicer(blob, fileName, slicer),
                failureMessage: 'messages:files.slicerFailed',
            }),
        [export3MF]
    );

    /**
     * Move every pixel of one swatch color to another, as exact RGBA, as one Undo step. Only that
     * color's pixels change; nothing is requantized, and other pixels keep their alpha.
     */
    const remapSwatchColor = useCallback(
        (from: Rgba, to: Rgba): boolean => {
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
                    if (mergeColor(data.data, from, to).length === 0) return;
                    const c = document.createElement('canvas');
                    c.width = data.width;
                    c.height = data.height;
                    const ctx = c.getContext('2d');
                    if (!ctx) return;
                    ctx.putImageData(data, 0, 0);
                    const outBlob = await new Promise<Blob | null>((res) =>
                        c.toBlob((b) => res(b), 'image/png')
                    );
                    if (!outBlob || !current()) return;
                    const url = createHistoryImageUrl(outBlob);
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

    /** Merge one image color into another color already in the image. */
    const onSwatchMerge = useCallback(
        (from: SwatchEntry, to: SwatchEntry) =>
            remapSwatchColor(swatchRgba(from.hex, from.a), swatchRgba(to.hex, to.a)),
        [remapSwatchColor]
    );

    /** Recolor: replace one image color with any RGBA color ("#rrggbb" or "#rrggbbaa"). */
    const onSwatchApply = useCallback(
        (original: SwatchEntry, newHex: string) =>
            remapSwatchColor(swatchRgba(original.hex, original.a), parseRgbaHex(newHex)),
        [remapSwatchColor]
    );

    return {
        onExportImage,
        onExportStl,
        onExport3MF,
        onOpenInSlicer,
        onSwatchMerge,
        onSwatchApply,
    } as const;
}

export default useAppHandlers;
