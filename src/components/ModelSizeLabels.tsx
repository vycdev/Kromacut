import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { Ref, RefObject } from 'react';
import type * as THREE from 'three';
import { modelSizeLines, type ScreenRect, type SizeLine } from '../lib/modelSizeLines';

interface ModelSizeLabelsProps {
    /** The print's width and depth, ready to show. */
    width: string;
    depth: string;
    cameraRef: RefObject<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>;
    boundsRef: RefObject<THREE.Box3 | null>;
    /** Set to this component's update, which the scene calls when the view changes. */
    onViewChangeRef: RefObject<(() => void) | null>;
    handleRef?: Ref<ModelSizeLabelsHandle>;
}

export interface ModelSizeLabelsHandle {
    /** Draws the sizes on a picture of the whole pane, where no controls are in their way. */
    draw: (picture: HTMLCanvasElement) => void;
}

const TICK = 7;

function linePath({ x1, y1, x2, y2 }: SizeLine): string {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const tx = (-(y2 - y1) / length) * TICK;
    const ty = ((x2 - x1) / length) * TICK;
    const tick = (x: number, y: number) => `M${x - tx} ${y - ty}L${x + tx} ${y + ty}`;
    return `M${x1} ${y1}L${x2} ${y2}${tick(x1, y1)}${tick(x2, y2)}`;
}

/**
 * The print's size, written along its edges on the bed. An overlay over the 3D canvas, so the
 * text stays sharp and level while the print turns, and never becomes part of an export.
 * Elements marked `data-covers-model` are the controls it keeps clear of.
 */
export default function ModelSizeLabels({
    width,
    depth,
    cameraRef,
    boundsRef,
    onViewChangeRef,
    handleRef,
}: ModelSizeLabelsProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const lineRefs = {
        width: useRef<SVGPathElement>(null),
        depth: useRef<SVGPathElement>(null),
    };
    const labelRefs = {
        width: useRef<HTMLSpanElement>(null),
        depth: useRef<HTMLSpanElement>(null),
    };
    const refs = useRef({ lines: lineRefs, labels: labelRefs });

    const controls = useCallback(
        () => rootRef.current?.closest('main')?.querySelectorAll('[data-covers-model]') ?? [],
        []
    );
    const findLines = useCallback(
        (covered: (pane: DOMRect) => ScreenRect[]) => {
            const pane = rootRef.current?.getBoundingClientRect();
            const camera = cameraRef.current;
            const bounds = boundsRef.current;
            const width = refs.current.labels.width.current;
            const depth = refs.current.labels.depth.current;
            if (!pane?.width || !pane.height || !camera || !bounds || !width || !depth) return null;
            const size = (label: HTMLElement) => ({
                width: label.offsetWidth,
                height: label.offsetHeight,
            });
            const sizes = { width: size(width), depth: size(depth) };
            return modelSizeLines(camera, bounds, pane, sizes, covered(pane));
        },
        [cameraRef, boundsRef]
    );
    const update = useCallback(() => {
        const { lines, labels } = refs.current;
        const found = findLines((pane) =>
            Array.from(controls(), (element) => {
                const rect = element.getBoundingClientRect();
                return {
                    left: rect.left - pane.left,
                    top: rect.top - pane.top,
                    right: rect.right - pane.left,
                    bottom: rect.bottom - pane.top,
                };
            })
        );
        if (!found) return;
        for (const side of ['width', 'depth'] as const) {
            const line = found[side];
            const path = lines[side].current;
            const label = labels[side].current;
            if (!path || !label) continue;
            path.setAttribute('d', line ? linePath(line) : '');
            label.style.visibility = line ? 'visible' : 'hidden';
            if (!line) continue;
            const x = (line.x1 + line.x2) / 2;
            const y = (line.y1 + line.y2) / 2;
            label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${line.angle}deg)`;
        }
    }, [findLines, controls]);

    const draw = (picture: HTMLCanvasElement) => {
        const context = picture.getContext('2d');
        const root = rootRef.current;
        const found = findLines(() => []);
        if (!context || !root || !found) return;
        context.save();
        context.scale(picture.width / root.clientWidth, picture.height / root.clientHeight);
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        for (const side of ['width', 'depth'] as const) {
            const line = found[side];
            const label = labelRefs[side].current;
            if (!line || !label) continue;
            const style = getComputedStyle(label);
            context.strokeStyle = style.color;
            context.lineWidth = 1.5;
            context.lineCap = 'butt';
            context.stroke(new Path2D(linePath(line)));
            context.save();
            context.translate((line.x1 + line.x2) / 2, (line.y1 + line.y2) / 2);
            context.rotate((line.angle * Math.PI) / 180);
            // The pill behind the text is one thick line with round ends.
            const half = (label.offsetWidth - label.offsetHeight) / 2;
            context.strokeStyle = style.backgroundColor;
            context.lineWidth = label.offsetHeight;
            context.lineCap = 'round';
            context.beginPath();
            context.moveTo(-half, 0);
            context.lineTo(half, 0);
            context.stroke();
            context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            context.fillStyle = style.color;
            context.fillText(label.textContent ?? '', 0, 0);
            context.restore();
        }
        context.restore();
    };
    useImperativeHandle(handleRef, () => ({ draw }));

    // On every render: controls such as the outdated chip come and go with the 3D view's renders.
    useLayoutEffect(update);
    useEffect(() => {
        onViewChangeRef.current = update;
        // Controls that open, close or change size can cover or free a label.
        const observer = new ResizeObserver(update);
        controls().forEach((element) => observer.observe(element));
        return () => {
            onViewChangeRef.current = null;
            observer.disconnect();
        };
    }, [onViewChangeRef, controls, update]);

    return (
        <div
            ref={rootRef}
            className="pointer-events-none absolute inset-0 overflow-hidden text-foreground"
            data-testid="model-size-labels"
            aria-hidden
        >
            <svg className="absolute inset-0 h-full w-full" fill="none" stroke="currentColor">
                <path ref={lineRefs.width} strokeWidth={1.5} />
                <path ref={lineRefs.depth} strokeWidth={1.5} />
            </svg>
            {(
                [
                    ['width', width],
                    ['depth', depth],
                ] as const
            ).map(([side, text]) => (
                <span
                    key={side}
                    ref={labelRefs[side]}
                    data-testid={`model-size-${side}`}
                    className="absolute left-0 top-0 whitespace-nowrap rounded-full bg-background/85 px-2 py-0.5 text-[13px] font-bold leading-none tabular-nums"
                    style={{ visibility: 'hidden' }}
                >
                    {text}
                </span>
            ))}
        </div>
    );
}
