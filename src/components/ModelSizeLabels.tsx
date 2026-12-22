import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type * as THREE from 'three';
import { modelSizeLines, type SizeLine } from '../lib/modelSizeLines';

interface ModelSizeLabelsProps {
    /** The print's width and depth, ready to show. */
    width: string;
    depth: string;
    cameraRef: RefObject<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>;
    boundsRef: RefObject<THREE.Box3 | null>;
    /** Set to this component's update, which the scene calls when the view changes. */
    onViewChangeRef: RefObject<(() => void) | null>;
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
    const update = useCallback(() => {
        const root = rootRef.current;
        const camera = cameraRef.current;
        const bounds = boundsRef.current;
        const { lines, labels } = refs.current;
        if (!root || !camera || !bounds || !labels.width.current || !labels.depth.current) return;
        const pane = root.getBoundingClientRect();
        if (pane.width === 0 || pane.height === 0) return;
        const size = (label: HTMLElement) => ({
            width: label.offsetWidth,
            height: label.offsetHeight,
        });
        const found = modelSizeLines(
            camera,
            bounds,
            pane,
            { width: size(labels.width.current), depth: size(labels.depth.current) },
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
    }, [cameraRef, boundsRef, controls]);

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
