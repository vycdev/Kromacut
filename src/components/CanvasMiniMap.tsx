import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

/** What the 2D view shows: the drawn image, and the part of it in view, in image pixels. */
export interface MiniMapView {
    image: HTMLCanvasElement;
    left: number;
    top: number;
    width: number;
    height: number;
}

export interface CanvasMiniMapHandle {
    update: (view: MiniMapView) => void;
}

interface Props {
    ref: Ref<CanvasMiniMapHandle>;
    /** The longest side, in CSS pixels. */
    size: number;
    /** Moves this image point to the middle of the 2D view. */
    onCenter: (x: number, y: number) => void;
}

/** The picture is redrawn once the view rests; moving it only moves the frame. */
const REDRAW_MS = 120;
/** A very long image still leaves something to grab. */
const MIN_SIDE = 20;
/** How far an arrow key moves the view, as a share of what is in view. */
const KEY_STEP = 0.2;

const clamp = (value: number, min: number, max: number) =>
    min > max ? (min + max) / 2 : Math.max(min, Math.min(max, value));

/** A small overview of the zoomed-in image. The frame is the part in view; drag it to move. */
export default function CanvasMiniMap({ ref, size, onCenter }: Props) {
    const { t } = useTranslation('workspace');
    const viewRef = useRef<MiniMapView | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const frameRef = useRef<HTMLSpanElement>(null);
    const redrawRef = useRef(0);
    /** The image's size while a part of it is out of view, else null. */
    const [image, setImage] = useState<{ width: number; height: number } | null>(null);
    const scale = image ? size / Math.max(image.width, image.height) : 1;
    const box = image && {
        width: Math.max(MIN_SIDE, Math.round(image.width * scale)),
        height: Math.max(MIN_SIDE, Math.round(image.height * scale)),
    };

    const moveFrame = () => {
        const [view, frame] = [viewRef.current, frameRef.current];
        if (!view || !frame) return;
        const percent = (value: number, total: number) => `${(value / total) * 100}%`;
        const { width, height } = view.image;
        const [right, bottom] = [view.left + view.width, view.top + view.height];
        frame.style.left = percent(clamp(view.left, 0, width), width);
        frame.style.top = percent(clamp(view.top, 0, height), height);
        frame.style.right = percent(clamp(width - right, 0, width), width);
        frame.style.bottom = percent(clamp(height - bottom, 0, height), height);
    };
    const redraw = () => {
        const [view, canvas] = [viewRef.current, canvasRef.current];
        const context = canvas?.getContext('2d');
        if (!view || !canvas || !context) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        // Small images keep their crisp pixels.
        context.imageSmoothingEnabled = view.image.width > canvas.width;
        context.drawImage(view.image, 0, 0, canvas.width, canvas.height);
    };

    useImperativeHandle(ref, () => ({
        update: (view) => {
            viewRef.current = view;
            const { width, height } = view.image;
            const partly = view.width < width - 0.5 || view.height < height - 0.5;
            setImage((shown) =>
                !partly
                    ? null
                    : shown?.width === width && shown.height === height
                      ? shown
                      : { width, height }
            );
            moveFrame();
            window.clearTimeout(redrawRef.current);
            if (partly) redrawRef.current = window.setTimeout(redraw, REDRAW_MS);
        },
    }));
    useEffect(() => () => window.clearTimeout(redrawRef.current), []);
    // On first sight, before it is painted.
    useLayoutEffect(() => {
        moveFrame();
        redraw();
    }, [box?.width, box?.height]);

    if (!box) return null;

    /** Centers the view, without going past the image's edges. */
    const center = (x: number, y: number) => {
        const view = viewRef.current;
        if (!view) return;
        const inside = (at: number, shown: number, total: number) =>
            clamp(at, shown / 2, total - shown / 2);
        onCenter(
            inside(x, view.width, view.image.width),
            inside(y, view.height, view.image.height)
        );
    };
    const middle = (view: MiniMapView) => [view.left + view.width / 2, view.top + view.height / 2];
    const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
        const view = viewRef.current;
        if (event.button !== 0 || !view) return;
        const button = event.currentTarget;
        const { pointerId } = event;
        const rect = button.getBoundingClientRect();
        const imagePoint = (at: { clientX: number; clientY: number }) => [
            ((at.clientX - rect.left) / rect.width) * view.image.width,
            ((at.clientY - rect.top) / rect.height) * view.image.height,
        ];
        const [x, y] = imagePoint(event);
        const [middleX, middleY] = middle(view);
        const onFrame =
            Math.abs(x - middleX) <= view.width / 2 && Math.abs(y - middleY) <= view.height / 2;
        // Pressing the frame picks it up where it is; pressing beside it brings it there.
        const grab = onFrame ? [middleX - x, middleY - y] : [0, 0];
        if (!onFrame) center(x, y);
        button.setPointerCapture(pointerId);
        const onMove = (move: PointerEvent) => {
            if (move.pointerId !== pointerId) return;
            const [toX, toY] = imagePoint(move);
            center(toX + grab[0], toY + grab[1]);
        };
        const onUp = (up: PointerEvent) => {
            if (up.pointerId !== pointerId) return;
            button.removeEventListener('pointermove', onMove);
            button.removeEventListener('pointerup', onUp);
            button.removeEventListener('pointercancel', onUp);
        };
        button.addEventListener('pointermove', onMove);
        button.addEventListener('pointerup', onUp);
        button.addEventListener('pointercancel', onUp);
    };
    const onKeyDown = (event: React.KeyboardEvent) => {
        const view = viewRef.current;
        const moves: Record<string, [number, number]> = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
        };
        const move = moves[event.key];
        if (!view || !move) return;
        event.preventDefault();
        const [x, y] = middle(view);
        center(x + move[0] * view.width * KEY_STEP, y + move[1] * view.height * KEY_STEP);
    };

    // The dimming is the frame's shadow, cut off at the edges.
    return (
        <button
            type="button"
            aria-label={t('canvasPreview.miniMap')}
            data-testid="canvas-mini-map"
            onPointerDown={onPointerDown}
            onKeyDown={onKeyDown}
            className="relative box-content block cursor-move touch-none overflow-hidden rounded-lg border border-border bg-card shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={box}
        >
            <canvas
                ref={canvasRef}
                width={box.width * 2}
                height={box.height * 2}
                className="block h-full w-full"
                aria-hidden
            />
            <span
                ref={frameRef}
                className="absolute min-h-2 min-w-2 rounded-[3px] border-2 border-primary shadow-[0_0_0_999px_rgb(0_0_0/0.45)]"
                aria-hidden
            />
        </button>
    );
}
