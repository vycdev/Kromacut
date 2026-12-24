import { invoke } from '@tauri-apps/api/core';

/**
 * The desktop webview cannot open new tabs, so a click on a link to a website did nothing on macOS.
 * This opens it in the browser, unless the link's own handler already did.
 */
export function openWebsiteLinksInBrowser(): void {
    const open = (event: MouseEvent) => {
        if (event.defaultPrevented || event.button > 1 || !(event.target instanceof Element))
            return;
        const link = event.target.closest<HTMLAnchorElement>('a[target="_blank"]');
        if (!link?.href.startsWith('https://')) return;
        event.preventDefault();
        invoke('open_announcement_link', { url: link.href }).catch((error: unknown) =>
            console.error('Failed to open a link in the browser:', error)
        );
    };
    window.addEventListener('click', open);
    window.addEventListener('auxclick', open);
}
