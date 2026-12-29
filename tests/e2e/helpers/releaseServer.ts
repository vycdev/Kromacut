import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.wasm': 'application/wasm',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
};

export type Release = 1 | 2 | 3;

/**
 * Serves the build in `dist` the way GitHub Pages does, and lets a test deploy a new release: the
 * same build with another hash in the name of every script and stylesheet, where the old names are
 * gone. Browsers keep each answer for `maxAge` seconds; 0 stands for coming back later.
 */
export async function startReleaseServer(dist = path.resolve('dist'), maxAge = 0) {
    const hashed = new Set(
        readdirSync(path.join(dist, 'assets')).filter((name) => /\.(js|css)$/.test(name))
    );
    const suffix = (release: Release) => (release === 1 ? '' : `r${release}`);
    const translate = (text: string, release: Release) =>
        release === 1
            ? text
            : text
                  .replace(/[\w.-]+\.(?:js|css)\b/g, (name) =>
                      hashed.has(name) ? name.replace(/(\.\w+)$/, `${suffix(release)}$1`) : name
                  )
                  .replace(/"id":"(\w+)"/, `"id":"$1${suffix(release)}"`);
    const built = new Map<string, Buffer>();

    const site = {
        origin: '',
        release: 1 as Release,
        /** Paths asked for, in order. */
        requests: [] as string[],
        /** Drops the connection for these paths. */
        drops: (() => false) as (path: string) => boolean,
        /** Never answers these paths. `opens` is true when a tab opens them. */
        stalls: (() => false) as (path: string, opens: boolean) => boolean,
        /** Milliseconds before an answer starts. */
        delay: (() => 0) as (path: string) => number,
        /** Replaces what a path serves. */
        serves: new Map<string, string>(),
        write: (response: ServerResponse, body: Buffer): void => void response.end(body),
        file(pathname: string): Buffer | undefined {
            const replaced = site.serves.get(pathname);
            if (replaced !== undefined) return Buffer.from(replaced);
            const release = site.release;
            const key = `${release} ${pathname}`;
            const known = built.get(key);
            if (known) return known;
            let name = path.join(dist, pathname);
            const base = path.basename(pathname);
            if (pathname.startsWith('/assets/') && /\.(js|css)$/.test(base)) {
                const original = base.replace(new RegExp(`${suffix(release)}(\\.\\w+)$`), '$1');
                const current = translate(original, release);
                if (!hashed.has(original) || base !== current) return undefined;
                name = path.join(dist, 'assets', original);
            }
            try {
                if (statSync(name).isDirectory()) name = path.join(name, 'index.html');
                let body = readFileSync(name);
                if (/\.(html|js|css)$/.test(name)) {
                    body = Buffer.from(translate(body.toString('utf8'), release));
                }
                built.set(key, body);
                return body;
            } catch {
                return undefined;
            }
        },
        close: () =>
            new Promise<void>((resolve) => {
                server.close(() => resolve());
                server.closeAllConnections();
            }),
    };

    async function answer(request: IncomingMessage, response: ServerResponse) {
        const pathname = decodeURIComponent(new URL(request.url!, 'http://site').pathname);
        site.requests.push(pathname);
        const opens = Boolean(request.headers.accept?.includes('text/html'));
        if (site.stalls(pathname, opens)) return;
        const delay = site.delay(pathname);
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        if (site.drops(pathname)) return void request.socket.destroy();
        const body = site.file(pathname);
        const type = TYPES[path.extname(pathname)] ?? TYPES['.html'];
        const headers = {
            'Content-Type': body ? type : TYPES['.html'],
            'Cache-Control': `max-age=${maxAge}`,
        };
        if (!body) {
            response.writeHead(404, headers).end(site.file('/404.html'));
            return;
        }
        // Pages changes every ETag with every deploy, also of files that stayed the same.
        const etag = `"${site.release}-${body.length}"`;
        if (request.headers['if-none-match'] === etag) {
            response.writeHead(304, { ...headers, ETag: etag }).end();
            return;
        }
        response.writeHead(200, { ...headers, ETag: etag });
        site.write(response, body);
    }

    const server = createServer((request, response) => void answer(request, response));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    site.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return site;
}
