import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeImage } from '../lib/decodeImage';
import type { HistoryOp } from '../lib/historySteps';
import type { ThresholdBands, ThresholdCapture } from '../types';
import { useImageEditGuard } from './useImageEditGuard';
import { releaseThresholdPreview, type ThresholdRenderer } from './useThresholdPreview';
import { nextAnimationFrame } from '../lib/yield';

/** The longest preview side. Apply always renders the full-resolution capture. */
const PREVIEW_SIZE = 800;

/** busy: another edit holds the image. capture: no image to read. render: mapping failed. */
export type ThresholdSessionError = 'busy' | 'capture' | 'render';

interface Params {
    open: boolean;
    imageSrc: string | null;
    /** The image is decoding or another edit runs: hold the session and disable Apply. */
    blocked: boolean;
    capture: (signal: AbortSignal) => Promise<ThresholdCapture | null>;
    render: ThresholdRenderer;
    /** Commit the mapped image as an undo step. False when the image is no longer editable. */
    onApply: (image: Blob, op: HistoryOp) => boolean;
    onClose: () => void;
}

function previewOf(image: HTMLCanvasElement | HTMLImageElement) {
    const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    const scale = Math.min(1, PREVIEW_SIZE / Math.max(width, height));
    const preview = document.createElement('canvas');
    preview.width = Math.max(1, Math.round(width * scale));
    preview.height = Math.max(1, Math.round(height * scale));
    const ctx = preview.getContext('2d');
    if (!ctx) throw new Error('Cannot create the threshold preview');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, preview.width, preview.height);
    return preview;
}

function releaseCanvases(canvases: HTMLCanvasElement[]) {
    for (const canvas of canvases.splice(0)) canvas.width = canvas.height = 1;
}

async function decodeBlob(blob: Blob) {
    const url = URL.createObjectURL(blob);
    try {
        return await decodeImage(url);
    } finally {
        URL.revokeObjectURL(url);
    }
}

/**
 * Own one threshold editing session: capture the adjusted image when the editor opens, keep a
 * bounded preview source, and render Apply at full resolution. Closing, a new image or a
 * competing edit cancels pending work, so a stale Apply can never land.
 */
export function useThresholdSession({
    open,
    imageSrc,
    blocked,
    capture,
    render,
    onApply,
    onClose,
}: Params) {
    const [source, setSource] = useState<HTMLCanvasElement | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<ThresholdSessionError | null>(null);
    const fullImage = useRef<{
        src: string;
        image: HTMLCanvasElement | Blob;
        adjustments: Record<string, number>;
    } | null>(null);
    const applying = useRef<AbortController | null>(null);
    const beginEdit = useImageEditGuard(imageSrc, blocked || !open);
    const captureRef = useRef(capture);
    captureRef.current = capture;

    useEffect(() => {
        setSource(null);
        setBusy(false);
        setError(null);
        if (!open || !imageSrc || blocked) return;
        const current = beginEdit();
        const controller = new AbortController();
        const live = () => !!current?.() && !controller.signal.aborted;
        // Canvases this session owns, shrunk on close so large pixel buffers go promptly.
        const owned: HTMLCanvasElement[] = [];
        void (async () => {
            try {
                // Allow a pending slider blur to publish its final value.
                await nextAnimationFrame();
                if (!live()) return;
                const result = await captureRef.current(controller.signal);
                if (result && 'image' in result && result.image instanceof HTMLCanvasElement)
                    owned.push(result.image);
                if (!result || !live()) {
                    releaseCanvases(owned);
                    return;
                }
                if ('error' in result) {
                    setError(result.error === 'busy' ? 'busy' : 'capture');
                    return;
                }
                const decoded =
                    result.image instanceof Blob ? await decodeBlob(result.image) : result.image;
                if (!live()) {
                    releaseCanvases(owned);
                    return;
                }
                if (!decoded) {
                    setError('capture');
                    return;
                }
                fullImage.current = {
                    src: imageSrc,
                    image: result.image,
                    adjustments: result.adjustments,
                };
                const preview = previewOf(decoded);
                owned.push(preview);
                setSource(preview);
            } catch {
                if (live()) setError('render');
            }
        })();
        return () => {
            controller.abort();
            applying.current?.abort();
            applying.current = null;
            fullImage.current = null;
            releaseCanvases(owned);
        };
    }, [open, imageSrc, blocked, beginEdit]);

    const cancel = useCallback(() => {
        applying.current?.abort();
        onClose();
    }, [onClose]);

    const apply = async (bands: ThresholdBands) => {
        const snapshot = fullImage.current;
        if (!snapshot || applying.current) return;
        const current = beginEdit();
        if (!current || snapshot.src !== imageSrc) {
            setError('busy');
            return;
        }
        const controller = new AbortController();
        applying.current = controller;
        setBusy(true);
        setError(null);
        try {
            const result = await render(snapshot.image, bands, 'png', controller.signal);
            if (!(result instanceof Blob)) {
                releaseThresholdPreview(result);
                throw new Error('Invalid threshold image');
            }
            if (!current() || controller.signal.aborted) return;
            const op: HistoryOp = {
                type: 'threshold',
                adjustments: snapshot.adjustments,
                boundaries: [...bands.boundaries],
                colors: [...bands.colors],
            };
            if (onApply(result, op)) onClose();
            else setError('busy');
        } catch {
            if (current() && !controller.signal.aborted) setError('render');
        } finally {
            if (applying.current === controller) {
                applying.current = null;
                setBusy(false);
            }
        }
    };

    return { source, busy, error, apply, cancel };
}
