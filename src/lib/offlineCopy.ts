/**
 * The copy of the web app's own files that `src/serviceWorker.js` keeps in this browser, so opening
 * Kromacut again does not download it again. See docs/SERVICE_WORKER.md.
 */
import { OFFLINE_COPY_ENABLED } from './offlineCopyEnabled.ts';

const CACHE_PREFIX = 'kromacut-app-';
const PAGE = '/app/';
const START_DELAY_MS = 5000;

const cacheNames = async () =>
    typeof caches === 'undefined'
        ? []
        : (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX));

/** Removes the worker and every file it kept. */
export async function removeOfflineCopy(): Promise<void> {
    const container = globalThis.navigator?.serviceWorker;
    for (const registration of (await container?.getRegistrations()) ?? []) {
        await registration.unregister();
    }
    for (const name of await cacheNames()) await caches.delete(name);
}

/**
 * Forgets the kept page of any other release. This one is about to write its data, which an older
 * release might not read, so a slow connection must not bring that one back.
 */
export async function forgetOtherReleases(): Promise<void> {
    const entry = document.querySelector('script[type="module"][src]')?.getAttribute('src');
    if (!entry) return;
    for (const name of await cacheNames()) {
        const cache = await caches.open(name);
        const page = await cache.match(PAGE);
        if (page && !(await page.text()).includes(entry)) await cache.delete(PAGE);
    }
}

/**
 * Starts keeping the app's files, a while after the app is on screen: a first visit downloads
 * nothing more until then, and what the user opens first comes first. The language is part of the
 * address, so choosing another one adds its files on the next visit. Returns a function that stops
 * the wait.
 */
export function keepOfflineCopy(): (() => void) | undefined {
    const container = globalThis.navigator?.serviceWorker;
    if (!OFFLINE_COPY_ENABLED || !container) return undefined;
    const timer = globalThis.setTimeout(() => {
        const language = encodeURIComponent(document.documentElement.lang);
        container.register(`/sw.js?language=${language}`).catch((error) => {
            console.warn('Kromacut could not keep its files in this browser', error);
        });
    }, START_DELAY_MS);
    return () => globalThis.clearTimeout(timer);
}
