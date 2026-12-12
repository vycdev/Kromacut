import { useCallback, useState } from 'react';

export interface UseDropzone {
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
