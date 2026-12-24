import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
    moveCrop,
    resizeCrop,
    type CropHandle,
    type CropRect,
    type CropShape,
} from '../lib/cropBox';
import { isOverlayOpen, isTyping } from '../hooks/shortcutContext';
import { CropSizeFields } from './CropSizeFields';

const CROP_CORNERS = ['nw', 'ne', 'sw', 'se'] as const;
const CROP_SIDES = ['n', 's', 'w', 'e'] as const;
/** Smallest crop selection on screen, so its handles never overlap. */
const MIN_CROP_SIZE = 24;
const CROP_ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

interface Props {
    /** In whole image pixels. */
    selection: CropRect;
    image: { width: number; height: number };
    shape: CropShape;
    /** Where the image is on screen, and its zoom. */
    view: { x: number; y: number; scale: number };
    canvasSize: { width: number; height: number };
    /** Space is held: a drag moves the view instead of the box. */
    panning: boolean;
    onChange: (selection: CropRect) => void;
}

/** The crop box over the 2D preview: dragged by its handles, moved by the arrow keys, or typed. */
export function CropOverlay({
    selection,
    image,
    shape,
    view,
    canvasSize,
    panning,
    onChange,
}: Props) {
    const latest = useRef({ selection, image, shape, onChange });
    latest.current = { selection, image, shape, onChange };

    // The arrow keys move the crop box by a pixel, with Shift by ten.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const step = CROP_ARROWS[e.key];
            if (!step || e.defaultPrevented) return;
            if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e) || isOverlayOpen()) return;
            e.preventDefault();
            const [dx, dy] = step.map((axis) => axis * (e.shiftKey ? 10 : 1));
            const { selection, image, onChange } = latest.current;
            const next = moveCrop(selection, dx, dy, image);
            // Keys can repeat faster than the view renders.
            latest.current.selection = next;
            onChange(next);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const frameRef = useRef<number | null>(null);
    // Escape can close Crop while a drag's last step waits for its frame.
    useEffect(
        () => () => {
            if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        },
        []
    );

    // Dragging the crop box or one of its handles, in whole image pixels.
    const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || panning) return;
        e.preventDefault();
        const box = e.currentTarget;
        const { pointerId, clientX, clientY } = e;
        const target = e.target instanceof HTMLElement ? e.target : null;
        const handle = target?.dataset.handle as CropHandle | undefined;
        const { scale } = view;
        const start = latest.current.selection;
        const size = { width: image.width, height: image.height };
        const minSize = Math.max(1, Math.round(MIN_CROP_SIZE / scale));
        box.setPointerCapture(pointerId);

        let next = start;
        const show = () => {
            frameRef.current = null;
            latest.current.onChange(next);
        };
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            const dx = (ev.clientX - clientX) / scale;
            const dy = (ev.clientY - clientY) / scale;
            next = handle
                ? resizeCrop(start, handle, dx, dy, size, latest.current.shape, minSize)
                : moveCrop(start, dx, dy, size);
            frameRef.current ??= requestAnimationFrame(show);
        };
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            if (frameRef.current !== null) {
                cancelAnimationFrame(frameRef.current);
                show();
            }
            box.removeEventListener('pointermove', onMove);
            box.removeEventListener('pointerup', onUp);
            box.removeEventListener('pointercancel', onUp);
        };
        box.addEventListener('pointermove', onMove);
        box.addEventListener('pointerup', onUp);
        box.addEventListener('pointercancel', onUp);
    };

    const box = {
        left: view.x + selection.x * view.scale,
        top: view.y + selection.y * view.scale,
        width: selection.width * view.scale,
        height: selection.height * view.scale,
    };
    // The size sits under the box, or inside its lower edge when the canvas ends there.
    const below = box.top + box.height + 12;
    const sizePosition = {
        left: clamp(box.left + box.width / 2, 90, Math.max(90, canvasSize.width - 90)),
        top: below + 32 <= canvasSize.height ? below : Math.min(below - 52, canvasSize.height - 40),
    };

    return (
        <div
            className="crop-overlay"
            onMouseDown={(e) => {
                // The middle button and Space still move the view.
                if (e.button === 1 || panning) return;
                e.preventDefault();
                e.stopPropagation();
            }}
            onDragStart={(e) => e.preventDefault()}
        >
            {/* selection box; its shadow dims everything around it */}
            <div className="crop-box text-primary" style={box} onPointerDown={onPointerDown}>
                {/* grid lines */}
                <div className="crop-grid">
                    <div className="v v1" />
                    <div className="v v2" />
                    <div className="h h1" />
                    <div className="h h2" />
                </div>
                {/* side handles */}
                {CROP_SIDES.map((handle) => (
                    <div key={handle} className={`side ${handle}`} data-handle={handle} />
                ))}
                {/* corners */}
                {CROP_CORNERS.map((handle) => (
                    <div
                        key={handle}
                        className={`corner ${handle} bg-primary`}
                        data-handle={handle}
                    />
                ))}
            </div>
            <CropSizeFields
                selection={selection}
                image={image}
                shape={shape}
                style={sizePosition}
                onChange={onChange}
            />
        </div>
    );
}
