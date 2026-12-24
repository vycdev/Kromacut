import { useEffect, useRef, useState } from 'react';
import { isImageFile } from '../lib/imageFile';

interface FileIntakeOptions {
    /** False while an edit, build or export holds the workspace; files are refused then. */
    enabled: boolean;
    onFile: (file: File) => void;
}

const DRAG_LEAVE_MS = 100;

const carriesFiles = (transfer: DataTransfer | null) =>
    !!transfer && Array.from(transfer.types).includes('Files');

/** A dialog holds the workspace. Menus and help tips also use role="dialog", but do not. */
function isDialogOpen(): boolean {
    return Array.from(
        document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"]')
    ).some((dialog) => !dialog.closest('[data-radix-popper-content-wrapper]'));
}

/** Accepts one file dropped anywhere in the window; true while such a file is dragged over it. */
export function useWindowFileDrop({ enabled, onFile }: FileIntakeOptions): boolean {
    const [dragOver, setDragOver] = useState(false);
    const latest = useRef({ enabled, onFile });
    useEffect(() => {
        latest.current = { enabled, onFile };
    });

    useEffect(() => {
        let leaveTimer = 0;
        const accepts = (event: DragEvent) =>
            latest.current.enabled && carriesFiles(event.dataTransfer) && !isDialogOpen();
        const onDragOver = (event: DragEvent) => {
            window.clearTimeout(leaveTimer);
            setDragOver(accepts(event));
        };
        // Moving between elements also fires dragleave, and some browsers never name the next
        // one. The next dragover follows at once unless the file really left the window.
        const onDragLeave = (event: DragEvent) => {
            if (event.relatedTarget) return;
            window.clearTimeout(leaveTimer);
            leaveTimer = window.setTimeout(() => setDragOver(false), DRAG_LEAVE_MS);
        };
        const onDrop = (event: DragEvent) => {
            window.clearTimeout(leaveTimer);
            setDragOver(false);
            if (!accepts(event)) return;
            event.preventDefault();
            const file = event.dataTransfer?.files[0];
            if (file) latest.current.onFile(file);
        };
        window.addEventListener('dragover', onDragOver);
        window.addEventListener('dragleave', onDragLeave);
        window.addEventListener('drop', onDrop);
        return () => {
            window.clearTimeout(leaveTimer);
            window.removeEventListener('dragover', onDragOver);
            window.removeEventListener('dragleave', onDragLeave);
            window.removeEventListener('drop', onDrop);
        };
    }, []);

    return dragOver && enabled;
}

const TEXT_FIELD =
    'textarea, [contenteditable]:not([contenteditable="false"]), input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="file"], [type="color"])';

/** Accepts an image pasted anywhere except into a text field or while a dialog is open. */
export function useImagePaste({ enabled, onFile }: FileIntakeOptions) {
    const latest = useRef({ enabled, onFile });
    useEffect(() => {
        latest.current = { enabled, onFile };
    });

    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            if (!latest.current.enabled || event.defaultPrevented) return;
            if (event.target instanceof Element && event.target.closest(TEXT_FIELD)) return;
            const file = Array.from(event.clipboardData?.files ?? []).find(isImageFile);
            if (!file || isDialogOpen()) return;
            event.preventDefault();
            latest.current.onFile(file);
        };
        window.addEventListener('paste', onPaste);
        return () => window.removeEventListener('paste', onPaste);
    }, []);
}

/**
 * A file dropped where nothing accepts it would make the browser open it in place of the app,
 * losing the session. Cancel file drags everywhere; drop zones still get their events first.
 */
export function usePreventFileNavigation() {
    useEffect(() => {
        const cancelFileDrag = (event: DragEvent) => {
            if (carriesFiles(event.dataTransfer)) event.preventDefault();
        };
        window.addEventListener('dragover', cancelFileDrag);
        window.addEventListener('drop', cancelFileDrag);
        return () => {
            window.removeEventListener('dragover', cancelFileDrag);
            window.removeEventListener('drop', cancelFileDrag);
        };
    }, []);
}
