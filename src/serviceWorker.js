/**
 * Keeps the files of the web app in this browser, so opening Kromacut again does not download them
 * again. How it works, and how to turn it off for everyone: docs/SERVICE_WORKER.md.
 *
 * The build fills in RELEASE and writes this file to /sw.js (vite.config.ts). Its address must
 * never change: browsers that have this worker look for the next one there.
 *
 * Only files whose name changes with their content are kept, and the one page that loads them.
 * Everything else (version.json, guides, pictures, other sites) goes to the network as before.
 */
/** @type {{ id: string, entry: string, files: string[], languages: Record<string, string[]> } | null} */
const RELEASE = __RELEASE__;

const CACHE_PREFIX = 'kromacut-app-';
const CACHE = CACHE_PREFIX + RELEASE?.id;
const PAGE = '/app/';
/** Kept beside the page once the site has a newer release. */
const OUTDATED = '/outdated';
/** How long a newer release may take to start arriving before the kept one opens instead. */
const WAIT_MS = 1000;
/** Free space to leave for projects and profiles. */
const SPARE_BYTES = 200e6;
/** After this long a download has stalled. A later visit tries again. */
const STALLED_MS = 60_000;
/** Code, styles and fonts are kept once used, also those that are not in the release's list. */
const KEPT_FILE = /^\/(assets|fonts)\/.+\.(js|css|wasm|woff2)$/;

/** Downloads behind everything else, and gives up on a connection that stalled. */
const download = (url, cache) =>
    fetch(url, { cache, priority: 'low', signal: AbortSignal.timeout?.(STALLED_MS) });

/** Puts one file in `cache`, from another release's cache when it is there. */
async function keep(cache, url) {
    if (await cache.match(url)) return;
    const response = (await caches.match(url)) ?? (await download(url, 'force-cache'));
    if (response.status !== 200) throw new Error(`${url}: ${response.status}`);
    // Rejects when the connection drops midway, so half a file is never kept.
    await cache.put(url, response);
}

/**
 * Collects this release while the previous one still runs. The page comes last, and only when the
 * site already serves this release's one, so a release without a page is one that never finished.
 * After a failure the browser tries again on a later visit and finds the files that did arrive.
 */
async function install() {
    if (self.navigator.connection?.saveData) throw new Error('Saving data');
    // Older versions of Safari can't tell.
    const space = await self.navigator.storage?.estimate?.();
    if (space && space.quota - space.usage < SPARE_BYTES) throw new Error('Too little space');
    const cache = await caches.open(CACHE);
    const language = new URL(self.location.href).searchParams.get('language');
    // One at a time and behind everything else, in the order the app itself asks for them.
    for (const url of [...RELEASE.files, ...(RELEASE.languages[language] ?? [])]) {
        await keep(cache, url);
    }
    // Past the browser's own cache, where every tab that opens Kromacut would wait for this answer.
    const page = await download(PAGE, 'no-store');
    if (!page.ok || !(await page.clone().text()).includes(RELEASE.entry)) {
        throw new Error('The site serves another release');
    }
    await cache.put(PAGE, page);
    await cache.delete(OUTDATED);
    await self.skipWaiting();
}

/** The releases before this one stay for tabs that still run them. */
async function activate() {
    const names = await caches.keys();
    const older = names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE);
    await Promise.all(older.slice(0, -2).map((name) => caches.delete(name)));
    await self.clients.claim();
}

async function answerFile(event) {
    const { request } = event;
    // Reload on the crash screen asks past every cache.
    const fresh = request.cache === 'reload';
    const cache = await caches.open(CACHE);
    const own = fresh ? undefined : await cache.match(request.url);
    if (own) return own;
    const other = fresh ? undefined : await caches.match(request.url);
    const response = other ?? (await fetch(request));
    if (response.status === 200) {
        // A full disk only means that the file is asked for again next time.
        event.waitUntil(cache.put(request.url, response.clone()).catch(() => {}));
    }
    return response;
}

/** Waits for one whole file. The browser's own cache then has it for the page that names it. */
async function load(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    await response.arrayBuffer();
}

/**
 * The site's own page whenever it answers. The kept page opens instead when the site can't be
 * reached or is slow. A newer release, which has to be downloaded first, then opens on the next
 * visit: once the site was seen to have one, the kept page only opens without a connection.
 */
async function answerPage(event) {
    const { pathname } = new URL(event.request.url);
    // Other pages have content of their own, so only a lost connection opens the app there.
    const opensApp = pathname === '/' || pathname === '/app' || pathname === PAGE;
    // Navigation preload would start this sooner, but with it Firefox never opens the kept page.
    const site = fetch(event.request);
    const cache = await caches.open(CACHE);
    const kept = await cache.match(PAGE);
    const waitsForSite = !opensApp || !kept || Boolean(await cache.match(OUTDATED));

    const answer = site.then(async (response) => {
        if (response.status >= 500 && kept) return kept;
        if (!opensApp || !response.ok) return response;
        const html = await response.clone().text();
        if (html.includes(RELEASE.entry)) {
            await cache.delete(OUTDATED);
            // Another release's tab may have removed it.
            if (!kept) await cache.put(PAGE, response.clone()).catch(() => {});
            return response;
        }
        // A full disk must not hold the new release back.
        await cache.put(OUTDATED, new Response()).catch(() => {});
        if (!waitsForSite) {
            const files = html.match(/\/assets\/[\w.-]+\.(js|css)\b/g) ?? [];
            await Promise.all(files.map(load));
        }
        return response;
    });
    const safeAnswer = answer.catch((error) => {
        if (kept) return kept;
        throw error;
    });
    if (waitsForSite) return safeAnswer;
    event.waitUntil(safeAnswer);
    const late = new Promise((resolve) => setTimeout(resolve, WAIT_MS, kept));
    return Promise.race([safeAnswer, late]);
}

if (RELEASE) {
    self.addEventListener('install', (event) => event.waitUntil(install()));
    self.addEventListener('activate', (event) => event.waitUntil(activate()));
    self.addEventListener('fetch', (event) => {
        const { request } = event;
        const url = new URL(request.url);
        if (request.method !== 'GET' || url.origin !== self.location.origin) return;
        if (request.mode === 'navigate') {
            event.respondWith(answerPage(event).catch(() => fetch(request)));
        } else if (KEPT_FILE.test(url.pathname) || RELEASE.files.includes(url.pathname)) {
            event.respondWith(answerFile(event).catch(() => fetch(request)));
        }
    });
} else {
    // Turned off: this worker replaces the one a browser has, removes every kept file, and goes.
    self.addEventListener('install', () => self.skipWaiting());
    self.addEventListener('activate', (event) =>
        event.waitUntil(
            (async () => {
                for (const name of await caches.keys()) {
                    if (name.startsWith(CACHE_PREFIX)) await caches.delete(name);
                }
                await self.registration.unregister();
            })()
        )
    );
}
