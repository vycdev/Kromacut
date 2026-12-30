import { useCallback, useEffect, useRef, useState } from 'react';
import { loadImageCanvas } from '../lib/imageCanvas';

/** Shares committed pixels without retaining decoded bitmaps in image history. */
export function useImageCanvas(
    imageSrc: string | null,
    past: readonly string[],
    future: readonly string[],
    /** A removed image and its steps, which can still come back. */
    removed: readonly string[]
) {
    // A matching result with no canvas records a failed load, distinct from a
    // load still in progress or an empty workspace.
    const [result, setResult] = useState<{ src: string; canvas: HTMLCanvasElement | null } | null>(
        null
    );
    const preparedRef = useRef<{ src: string; canvas: HTMLCanvasElement } | null>(null);
    const cancelLoadRef = useRef<(() => void) | null>(null);
    // These files share the encoded data already owned by history's object
    // URLs. Keep no decoded bitmaps here, and release unreachable references.
    const importedFilesRef = useRef(new Map<string, Blob>());

    // Imports already decoded during validation. Publish their snapshot in the
    // same event as the history commit, without a second URL decode.
    const prepareImageCanvas = useCallback(
        (src: string, canvas: HTMLCanvasElement, file?: Blob) => {
            cancelLoadRef.current?.();
            preparedRef.current = { src, canvas };
            if (file) importedFilesRef.current.set(src, file);
            setResult(preparedRef.current);
        },
        []
    );
    // Recovered imports must decode from their original file again after undo or redo.
    const adoptImportedFile = useCallback((src: string, file: Blob) => {
        importedFilesRef.current.set(src, file);
    }, []);
    const importedFileFor = useCallback(
        (src: string): Blob | undefined => importedFilesRef.current.get(src),
        []
    );

    const imageSrcRef = useRef(imageSrc);
    imageSrcRef.current = imageSrc;
    /** Decodes the current image again, for when its canvas lost its pixels. */
    const reloadImageCanvas = useCallback(
        async (accept: (canvas: HTMLCanvasElement) => boolean) => {
            const src = imageSrcRef.current;
            if (!src) return;
            const isCurrent = () => imageSrcRef.current === src;
            const canvas = await loadImageCanvas(src, isCurrent, importedFilesRef.current.get(src));
            if (canvas && isCurrent() && accept(canvas)) prepareImageCanvas(src, canvas);
        },
        [prepareImageCanvas]
    );

    useEffect(() => {
        let cancelled = false;
        cancelLoadRef.current = () => {
            cancelled = true;
        };
        if (!imageSrc) {
            preparedRef.current = null;
            setResult(null);
        } else if (preparedRef.current?.src !== imageSrc) {
            preparedRef.current = null;
            setResult(null);
            void loadImageCanvas(imageSrc, () => !cancelled, importedFilesRef.current.get(imageSrc))
                .then((canvas) => {
                    if (cancelled) return;
                    setResult({ src: imageSrc, canvas });
                })
                .catch((error) => {
                    if (!cancelled) {
                        setResult({ src: imageSrc, canvas: null });
                        console.warn('Image canvas could not be loaded', error);
                    }
                });
        }
        return () => {
            cancelled = true;
        };
    }, [imageSrc]);

    useEffect(() => {
        const retained = new Set([...past, ...future, ...removed]);
        if (imageSrc) retained.add(imageSrc);
        // A prepared import is published in the same batch as its history
        // commit. An older render's effect must not prune that pending file.
        if (preparedRef.current) retained.add(preparedRef.current.src);
        for (const src of importedFilesRef.current.keys()) {
            if (!retained.has(src)) importedFilesRef.current.delete(src);
        }
    }, [imageSrc, past, future, removed]);

    return {
        // Never expose pixels belonging to the previous history entry while a
        // new URL is loading. An obsolete completion cannot publish them either.
        imageCanvas: result?.src === imageSrc ? result.canvas : null,
        imageCanvasLoading: !!imageSrc && result?.src !== imageSrc,
        prepareImageCanvas,
        reloadImageCanvas,
        adoptImportedFile,
        importedFileFor,
    };
}
