/** Records a canvas as a short video, where the browser can. */

export interface VideoType {
    mimeType: string;
    extension: 'mp4' | 'webm';
}

/** Best first: H.264 opens almost everywhere, WebM is what Firefox writes. */
const VIDEO_TYPES: VideoType[] = [
    { mimeType: 'video/mp4;codecs=avc1.640028', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
];
const BITS_PER_SECOND = 10_000_000;
/** The largest frame that H.264 level 4.0 takes, about 1920 × 1080 in any shape. */
const MAX_PIXELS = 1920 * 1080;

/** The kind of video this browser can record a canvas as, or null when it cannot. */
export function recordableVideoType(): VideoType | null {
    if (typeof MediaRecorder === 'undefined') return null;
    if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null;
    return VIDEO_TYPES.find(({ mimeType }) => MediaRecorder.isTypeSupported(mimeType)) ?? null;
}

/** The size to record a `width` × `height` view at. Encoders need even numbers. */
export function videoSize(width: number, height: number) {
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)));
    const even = (length: number) => Math.max(2, Math.floor((length * scale) / 2) * 2);
    return { width: even(width), height: even(height) };
}

/**
 * Records `canvas` while `paint` draws on it, once per screen frame, until it returns false.
 * `paint` gets the milliseconds recorded so far, which stand still while the page is hidden.
 * Resolves null when `signal` aborts.
 */
export async function recordCanvas(
    canvas: HTMLCanvasElement,
    { mimeType }: VideoType,
    paint: (elapsedMs: number) => boolean,
    signal: AbortSignal
): Promise<Blob | null> {
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: BITS_PER_SECOND });
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    const stopped = new Promise<void>((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = (event) =>
            reject((event as ErrorEvent).error ?? new Error('The video recorder failed'));
    });
    const followVisibility = () => {
        if (recorder.state === 'inactive') return;
        if (document.hidden) recorder.pause();
        else recorder.resume();
    };
    document.addEventListener('visibilitychange', followVisibility);
    let frame = 0;
    try {
        paint(0);
        recorder.start();
        const painted = new Promise<void>((resolve, reject) => {
            let elapsed = 0;
            let last = performance.now();
            const next = (now: number) => {
                try {
                    // A long gap means a hidden page or a stall, not time to skip layers over.
                    elapsed += Math.max(0, Math.min(now - last, 100));
                    last = now;
                    if (signal.aborted || !paint(elapsed)) resolve();
                    else frame = requestAnimationFrame(next);
                } catch (error) {
                    reject(error);
                }
            };
            frame = requestAnimationFrame(next);
        });
        // The recorder only stops before the painting does when it fails.
        await Promise.race([painted, stopped]);
        if (recorder.state !== 'inactive') recorder.stop();
        await stopped;
        return signal.aborted ? null : new Blob(chunks, { type: mimeType.split(';')[0] });
    } finally {
        cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange', followVisibility);
        if (recorder.state !== 'inactive') recorder.stop();
        stream.getTracks().forEach((track) => track.stop());
    }
}
