import type { MeasurePoint } from '../lib/measure';

interface Props {
    start: MeasurePoint;
    end: MeasurePoint;
    /** Where the image is in the canvas, and screen pixels per image pixel. */
    view: { x: number; y: number; scale: number };
    canvasSize: { width: number; height: number };
    label: string;
}

const TICK = 6;
/** Half the label's size with some room around it; its real width depends on the numbers. */
const LABEL = { x: 78, y: 24 };

const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(Math.max(min, max), value));

/** The measured line over the 2D image, with its length beside the middle. */
export default function CanvasMeasure({ start, end, view, canvasSize, label }: Props) {
    const place = ({ x, y }: MeasurePoint) => ({
        x: view.x + x * view.scale,
        y: view.y + y * view.scale,
    });
    const from = place(start);
    const to = place(end);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (!length) return null;
    // Across the line, pointing up, or to the right of an upright line.
    let across = { x: (to.y - from.y) / length, y: (from.x - to.x) / length };
    if (across.y > 1e-6 || (Math.abs(across.y) <= 1e-6 && across.x < 0))
        across = { x: -across.x, y: -across.y };
    const away = LABEL.x * Math.abs(across.x) + LABEL.y * Math.abs(across.y);
    const tick = ({ x, y }: MeasurePoint) =>
        `M${x - across.x * TICK} ${y - across.y * TICK}L${x + across.x * TICK} ${y + across.y * TICK}`;
    const path = `M${from.x} ${from.y}L${to.x} ${to.y}${tick(from)}${tick(to)}`;
    return (
        <div className="pointer-events-none absolute inset-0 z-20" data-testid="canvas-measure">
            {/* White on black shows on any color. */}
            <svg className="absolute inset-0 h-full w-full" strokeLinecap="round" aria-hidden>
                <path d={path} stroke="#000" strokeWidth={4} opacity={0.6} />
                <path d={path} stroke="#fff" strokeWidth={2} />
            </svg>
            <div
                className="crop-size -translate-y-1/2 bg-foreground text-background"
                style={{
                    left: clamp(
                        (from.x + to.x) / 2 + across.x * away,
                        LABEL.x,
                        canvasSize.width - LABEL.x
                    ),
                    top: clamp(
                        (from.y + to.y) / 2 + across.y * away,
                        LABEL.y,
                        canvasSize.height - LABEL.y
                    ),
                }}
                role="status"
                data-testid="canvas-measure-length"
            >
                {label}
            </div>
        </div>
    );
}
