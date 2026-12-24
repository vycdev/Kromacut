/** Puts text on the clipboard, or throws. Browsers have no clipboard API over plain http. */
export async function copyText(text: string): Promise<void> {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    const focused = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    // Beside the button: an open dialog would take the focus back from anywhere else.
    (focused?.parentElement ?? document.body).append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    if (focused instanceof HTMLElement) focused.focus();
    if (!copied) throw new Error('The browser refused to copy');
}
