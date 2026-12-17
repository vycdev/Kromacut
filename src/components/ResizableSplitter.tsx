import React, { useState, useRef, useCallback } from 'react';
import { Separator } from '@/components/ui/separator';

interface ResizableSplitterProps {
    children: [React.ReactNode, React.ReactNode];
    defaultSize?: number; // percentage (0-100)
    minSize?: number; // minimum percentage for left panel
    maxSize?: number; // maximum percentage for left panel
    className?: string;
}

export const ResizableSplitter: React.FC<ResizableSplitterProps> = ({
    children,
    defaultSize = 50,
    minSize = 20,
    maxSize = 80,
    className = '',
}) => {
    const [leftWidth, setLeftWidth] = useState(defaultSize);
    const separatorRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const isDraggingRef = useRef(false);
    const dragStartRef = useRef({ startX: 0, startWidth: 0 });

    const handleMouseDown = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();

            isDraggingRef.current = true;
            dragStartRef.current = {
                startX: e.clientX,
                startWidth: leftWidth,
            };

            const container = containerRef.current;
            if (!container) return;

            const handleMouseMove = (e: MouseEvent) => {
                if (!isDraggingRef.current) return;

                const deltaX = e.clientX - dragStartRef.current.startX;
                const containerWidth = container.clientWidth;
                const deltaPercent = (deltaX / containerWidth) * 100;
                const newWidth = dragStartRef.current.startWidth + deltaPercent;

                // Constrain the width within min/max bounds
                const constrainedWidth = Math.max(minSize, Math.min(maxSize, newWidth));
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
            <div className="flex flex-col min-h-0 flex-shrink-0 overflow-hidden basis-(--left-width) max-sm:flex-1 max-sm:shrink max-sm:basis-auto max-sm:min-h-80">
                {children[0]}
            </div>
            <Separator
                ref={separatorRef}
                orientation="vertical"
                // A 1 px line with a small grip; the drag area reaches 4 px past each side.
                className="relative z-10 w-px flex-shrink-0 cursor-col-resize bg-border transition-colors hover:bg-primary max-sm:hidden before:absolute before:inset-y-0 before:-inset-x-1 before:content-[''] after:pointer-events-none after:absolute after:top-1/2 after:left-1/2 after:h-7 after:w-[5px] after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:bg-border after:transition-colors after:content-[''] hover:after:bg-primary"
                onMouseDown={handleMouseDown}
            />
            <div className="overflow-hidden min-w-0 h-full flex-1 max-sm:order-first max-sm:h-[45dvh] max-sm:flex-none max-sm:border-b max-sm:border-border">
                {children[1]}
            </div>
        </div>
    );
};
