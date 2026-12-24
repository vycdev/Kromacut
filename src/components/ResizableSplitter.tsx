import React, { useState, useRef, useCallback } from 'react';
import { Separator } from '@/components/ui/separator';

interface ResizableSplitterProps {
    children: [React.ReactNode, React.ReactNode];
    defaultSize?: number; // percentage (0-100)
    minSize?: number; // minimum percentage for left panel
    maxSize?: number; // maximum percentage for left panel
    className?: string;
    /**
     * The second panel takes the whole area, and on phones the first shrinks to its own content.
     * Both stay mounted.
     */
    secondOnly?: boolean;
}

export const ResizableSplitter: React.FC<ResizableSplitterProps> = ({
    children,
    defaultSize = 50,
    minSize = 20,
    maxSize = 80,
    className = '',
    secondOnly = false,
}) => {
    const [leftWidth, setLeftWidth] = useState(defaultSize);
    const separatorRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const leftRef = useRef<HTMLDivElement>(null);
    const isDraggingRef = useRef(false);
    const dragStartRef = useRef({ startX: 0, startWidth: 0 });

    const handleMouseDown = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();

            const container = containerRef.current;
            if (!container) return;

            // Start from the width on screen, which the 22rem floor can make wider than leftWidth.
            const shown = leftRef.current
                ? (leftRef.current.offsetWidth / container.clientWidth) * 100
                : leftWidth;
            isDraggingRef.current = true;
            dragStartRef.current = {
                startX: e.clientX,
                startWidth: Math.max(leftWidth, shown),
            };
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

            const handleMouseMove = (e: MouseEvent) => {
                if (!isDraggingRef.current) return;

                const deltaX = e.clientX - dragStartRef.current.startX;
                const containerWidth = container.clientWidth;
                const deltaPercent = (deltaX / containerWidth) * 100;
                const newWidth = dragStartRef.current.startWidth + deltaPercent;

                // Constrain the width within min/max bounds, and not below the 22rem floor.
                const floor = Math.max(minSize, ((22 * rem) / containerWidth) * 100);
                // When the CSS minimum already fills the allowed width, keep the desktop split.
                if (floor >= maxSize) return;
                const constrainedWidth = Math.max(floor, Math.min(maxSize, newWidth));
                setLeftWidth(constrainedWidth);
            };

            const handleMouseUp = () => {
                isDraggingRef.current = false;
                document.removeEventListener('mousemove', handleMouseMove);
                document.removeEventListener('mouseup', handleMouseUp);
                document.body.style.cursor = '';
                document.body.style.userSelect = '';
            };

            document.addEventListener('mousemove', handleMouseMove);
            document.addEventListener('mouseup', handleMouseUp);
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
        },
        [leftWidth, minSize, maxSize]
    );

    return (
        <div
            ref={containerRef}
            // On phones the panes stack: the second (the canvas) on top, the first scrolling below.
            // On a short screen the first pane keeps a usable height and the whole stack scrolls.
            className={`flex h-full w-full overflow-hidden max-sm:flex-col max-sm:overflow-y-auto ${className}`}
            style={
                {
                    height: '100%',
                    '--left-width': `${leftWidth}%`,
                } as React.CSSProperties
            }
        >
            {/* Never narrower than 22rem, so the sidebar stays usable on tablets. */}
            <div
                ref={leftRef}
                className={`flex flex-col min-h-0 flex-shrink-0 overflow-hidden ${
                    secondOnly
                        ? 'sm:hidden'
                        : 'basis-[max(var(--left-width),22rem)] max-sm:flex-1 max-sm:shrink max-sm:basis-auto max-sm:min-h-80'
                }`}
            >
                {children[0]}
            </div>
            <Separator
                ref={separatorRef}
                orientation="vertical"
                // A 1 px line with a small grip; the drag area reaches 4 px past each side.
                className={`${secondOnly ? 'hidden ' : ''}relative z-10 w-px flex-shrink-0 cursor-col-resize bg-border transition-colors hover:bg-primary max-sm:hidden before:absolute before:inset-y-0 before:-inset-x-1 before:content-[''] after:pointer-events-none after:absolute after:top-1/2 after:left-1/2 after:h-7 after:w-[5px] after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:bg-border after:transition-colors after:content-[''] hover:after:bg-primary`}
                onMouseDown={handleMouseDown}
            />
            <div
                className={`overflow-hidden min-w-0 h-full flex-1 max-sm:order-first max-sm:h-auto max-sm:border-b max-sm:border-border ${
                    secondOnly ? 'max-sm:min-h-0' : 'max-sm:flex-none'
                }`}
            >
                {children[1]}
            </div>
        </div>
    );
};
