/** Apple platforms use Command; the others use Ctrl. */
export const isApplePlatform = () =>
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);

/** The event goes to a field that keeps its own typing and editing keys. */
export function isTyping(event: KeyboardEvent): boolean {
    const target = event.target instanceof Element ? event.target : document.activeElement;
    return !!target?.closest(
        'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]'
    );
}

/** A dialog, popover, menu or open select list is up and keeps its own keys. */
export function isOverlayOpen(): boolean {
    return !!document.querySelector(
        'dialog[open], [role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]'
    );
}
