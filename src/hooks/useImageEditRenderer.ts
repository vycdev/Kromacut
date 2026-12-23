import { useCallback, useEffect, useRef, useState } from 'react';
import { createImageEditingClient } from '../lib/imageEditingClient';
import type { NarrowMergeRule, NarrowMergeSettings, NozzleSourceImage } from '../types';
import type { ImageEditSnapshot } from '../types/imageEditing';

type Preview = HTMLCanvasElement;
/** Live adjustments plus optional color replacements and thresholds, as the image worker takes them. */
type ImageEdit = Omit<ImageEditSnapshot, 'bitmap'>;

function releasePreview(image: Preview | undefined) {
    if (image) image.width = image.height = 1;
}

export function useImageEditRenderer(imageSrc: string | null) {
    const [previewFailed, setPreviewFailed] = useState(false);
    const client = useRef<ReturnType<typeof createImageEditingClient> | null>(null);
    const preview = useRef<{
        key?: string;
        source?: HTMLCanvasElement;
        image?: Preview;
        request?: AbortController;
    }>({});
    // Each pending export remembers the image it started from. A new image cancels it, but
    // unmounting the preview (switching to 3D) lets it finish, so work such as Dedither that
    // waits on its input still lands.
    const exports = useRef(
        new Map<AbortController, { src: string | null; done: Promise<unknown> }>()
    );

    const merge = useRef<Promise<unknown> | null>(null);

    const render = useCallback(
        (
            source: HTMLCanvasElement | Blob,
            edit: ImageEdit,
            output: 'preview' | 'png',
            signal: AbortSignal
        ) => {
            client.current ??= createImageEditingClient();
            return client.current.render(source, edit, output, signal);
        },
        []
    );

    const getClient = useCallback(() => (client.current ??= createImageEditingClient()), []);

    /** Read-only nozzle preview work shares the same worker as the adjustment preview. */
    const nozzleSource = useCallback(
        (
            source: HTMLCanvasElement,
            adjustments: Record<string, number>,
            maxSide: number,
            signal: AbortSignal
        ) => getClient().nozzleSource(source, { adjustments }, maxSide, signal),
        [getClient]
    );
    const nozzlePreview = useCallback(
        (
            source: NozzleSourceImage,
            printWidthMm: number,
            lineWidthMm: number,
            mergeRule: NarrowMergeRule,
            signal: AbortSignal
        ) => getClient().nozzlePreview(source, printWidthMm, lineWidthMm, mergeRule, signal),
        [getClient]
    );
    /** Live adjustments on a whole frame of pixels, for the swatch and tool previews. */
    const adjustPixels = useCallback(
        (image: ImageData, adjustments: Record<string, number>, signal: AbortSignal) =>
            getClient().adjustPixels(image, adjustments, signal),
        [getClient]
    );
    /** Full-resolution narrow-region merge for the nozzle preview's Apply. Unmounting lets it finish. */
    const narrowMerge = useCallback(
        (
            source: HTMLCanvasElement,
            adjustments: Record<string, number>,
            settings: NarrowMergeSettings,
            signal: AbortSignal
        ) => {
            const done = getClient().narrowMerge(source, { adjustments }, settings, signal);
            merge.current = done;
            const release = () => {
                if (merge.current === done) merge.current = null;
            };
            done.then(release, release);
            return done;
        },
        [getClient]
    );

    const invalidatePreview = useCallback(() => {
        preview.current.request?.abort();
        releasePreview(preview.current.image);
        preview.current = {};
        setPreviewFailed(false);
    }, []);

    /**
     * Re-renders from the same source after its pixels changed in place (a committed touch-up),
     * keeping the current adjusted image on screen until the new render replaces it.
     */
    const refreshPreview = useCallback(() => {
        const { source, image, request } = preview.current;
        request?.abort();
        preview.current = { source, image };
        setPreviewFailed(false);
    }, []);

    // Updated during render, so an export started before the effect below runs records the
    // image it actually reads.
    const imageSrcRef = useRef(imageSrc);
    imageSrcRef.current = imageSrc;
    useEffect(() => {
        for (const [controller, { src }] of exports.current) {
            if (src !== imageSrc) controller.abort();
        }
    }, [imageSrc]);

    useEffect(() => {
        const pending = exports.current;
        return () => {
            preview.current.request?.abort();
            releasePreview(preview.current.image);
            preview.current = {};
            const owned = client.current;
            client.current = null;
            if (!owned) return;
            // Keep the worker until exports and a merge still in flight have settled.
            const inFlight: unknown[] = [...pending.values()].map(({ done }) => done);
            if (merge.current) inFlight.push(merge.current);
            if (inFlight.length === 0) owned.dispose();
            else void Promise.allSettled(inFlight).then(() => owned.dispose());
        };
    }, []);

    const adjustedPreview = useCallback(
        (source: HTMLCanvasElement, key: string, edit: ImageEdit, redraw: () => void) => {
            const previous = preview.current;
            if (previous.source !== source || previous.key !== key) {
                previous.request?.abort();
                if (previous.source !== source) releasePreview(previous.image);
                const request = new AbortController();
                const next = {
                    key,
                    source,
                    request,
                    image: previous.source === source ? previous.image : undefined,
                };
                preview.current = next;
                setPreviewFailed(false);
                void render(source, edit, 'preview', request.signal)
                    .then((result) => {
                        if (result instanceof Blob) throw new Error('Invalid preview result');
                        const canvas =
                            result instanceof HTMLCanvasElement
                                ? result
                                : (() => {
                                      try {
                                          const display = document.createElement('canvas');
                                          display.width = result.width;
                                          display.height = result.height;
                                          const ctx = display.getContext('2d');
                                          if (!ctx) throw new Error('Cannot display image preview');
                                          ctx.drawImage(result, 0, 0);
                                          return display;
                                      } finally {
                                          result.close();
                                      }
                                  })();
                        if (request.signal.aborted) {
                            releasePreview(canvas);
                            return;
                        }
                        releasePreview(next.image);
                        next.image = canvas;
                        redraw();
                    })
                    .catch((error: unknown) => {
                        if (request.signal.aborted) return;
                        console.warn('Image preview failed', error);
                        setPreviewFailed(true);
                    });
            }
            return preview.current.image ?? source;
        },
        [render]
    );

    const exportAdjusted = useCallback(
        async (source: HTMLCanvasElement, edit: ImageEdit, signal?: AbortSignal) => {
            if (signal?.aborted) return null;
            const controller = new AbortController();
            const cancel = () => controller.abort();
            signal?.addEventListener('abort', cancel, { once: true });
            const done = render(source, edit, 'png', controller.signal);
            exports.current.set(controller, { src: imageSrcRef.current, done });
            try {
                const result = await done;
                if (!(result instanceof Blob)) {
                    if (result instanceof HTMLCanvasElement) releasePreview(result);
                    else result.close();
                    throw new Error('Invalid image export result');
                }
                return controller.signal.aborted ? null : result;
            } catch (error) {
                if (controller.signal.aborted) return null;
                throw error;
            } finally {
                signal?.removeEventListener('abort', cancel);
                exports.current.delete(controller);
            }
        },
        [render]
    );

    const editPreview = () => {
        // Preserve immediate brush/text feedback. Recompute from the new
        // original only when the stroke/operation has committed.
        preview.current.request?.abort();
        return preview.current.image;
    };

    return {
        adjustedPreview,
        invalidatePreview,
        refreshPreview,
        editPreview,
        exportAdjusted,
        nozzleSource,
        nozzlePreview,
        narrowMerge,
        adjustPixels,
        previewFailed,
        render,
    };
}
