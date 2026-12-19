import { useCallback, useEffect, useState } from 'react';

interface UseDropzone {
    dragOver: boolean;
    onDragOver: (e: React.DragEvent) => void;
    onDragLeave: (e: React.DragEvent) => void;
    onDrop: (e: React.DragEvent) => void;
}

// Generic dropzone hook: blocks drops when disabled, extracts first File and passes to handler
export function useDropzone(options: {
    enabled: boolean;
    onFile: (file: File) => void;
}): UseDropzone {
    const { enabled, onFile } = options;
    const [dragOver, setDragOver] = useState(false);

    const onDragOver = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            // Only files can be dropped; dragged text or links do not light up the zone.
            if (!enabled || !Array.from(e.dataTransfer.types).includes('Files')) return;
            setDragOver(true);
        },
        [enabled]
    );

    const onDragLeave = useCallback((e: React.DragEvent) => {
        // Moving onto a child also fires dragleave on the zone; only leaving it counts.
        const next = e.relatedTarget;
        if (next instanceof Node && e.currentTarget.contains(next)) return;
        setDragOver(false);
    }, []);

    const onDrop = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            setDragOver(false);
            if (!enabled) return;
            const file = e.dataTransfer.files && e.dataTransfer.files[0];
            if (file) onFile(file);
        },
        [enabled, onFile]
    );

    return { dragOver, onDragOver, onDragLeave, onDrop };
}

/**
 * A file dropped outside a drop zone would make the browser open it in place of the app, losing
 * the session. Cancel file drags everywhere; drop zones still get their events first.
 */
export function usePreventFileNavigation() {
    useEffect(() => {
        const cancelFileDrag = (event: DragEvent) => {
            if (event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files')) {
                event.preventDefault();
            }
        };
        window.addEventListener('dragover', cancelFileDrag);
        window.addEventListener('drop', cancelFileDrag);
        return () => {
            window.removeEventListener('dragover', cancelFileDrag);
            window.removeEventListener('drop', cancelFileDrag);
        };
    }, []);
}
