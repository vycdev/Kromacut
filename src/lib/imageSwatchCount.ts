/**
 * Counts an image's colors for the Swatches panel without holding up the page: in a worker, or in
 * short turns on this thread while there is none. Both feed the same tiles in the same order to
 * the same scanner, because the center and edge weights are sums that depend on it.
 */
import {
    createImageSwatchScanner,
    type ImageSwatchScan,
    type ImageSwatchScanner,
} from './imageSwatches.ts';
import { createWorkerClient, transferablePixels, type WorkerPort } from './workerClient.ts';
import { createYielder, nextTask } from './yield.ts';

/** Side of the tiles read from the canvas. */
const TILE = 1024;
/** Smaller images are counted here: that takes a few turns and needs no copy to the worker. */
const WORKER_MIN_PIXELS = 512 * 512;
/**
 * Tiles on their way at once: enough to keep the worker busy while the page draws the edit, and
 * few enough that large images don't pile up.
 */
const TILES_IN_FLIGHT = 4;
/** Rows counted between looks at the clock, and the milliseconds a turn on this thread takes. */
const TURN_ROWS = 32;
const TURN_MS = 8;

export interface SwatchTileRequest {
    id: number;
    /** The count this belongs to; the worker works on one at a time. */
    count: number;
    /** Without one, the worker drops the count if it is still at it, and only answers. */
    tile?: {
        width: number;
        height: number;
        x: number;
        y: number;
        tileWidth: number;
        /** RGBA bytes, transferred. */
        pixels: ArrayBuffer;
        last: boolean;
    };
}

export interface SwatchTileResponse {
    id: number;
    /** With the last tile. */
    scan?: ImageSwatchScan;
    error?: string;
}

/** The worker's side. The first tile of a new count drops the old one. */
export function createSwatchTileHandler(): (request: SwatchTileRequest) => SwatchTileResponse {
    let scanner: ImageSwatchScanner | null = null;
    let scanning = 0;
    return ({ id, count, tile }) => {
        if (!tile) {
            if (count === scanning) scanner = null;
            return { id };
        }
        try {
            if (count !== scanning) {
                scanning = count;
                scanner = createImageSwatchScanner(tile.width, tile.height);
            }
            // A tile already on its way when its count failed or was dropped.
            if (!scanner) return { id };
            scanner.addTile(new Uint8ClampedArray(tile.pixels), tile.x, tile.y, tile.tileWidth);
            if (!tile.last) return { id };
            const scan = scanner.finish();
            scanner = null;
            return { id, scan };
        } catch (error) {
            scanner = null;
            return { id, error: error instanceof Error ? error.message : String(error) };
        }
    };
}

export interface SwatchSource {
    width: number;
    height: number;
    /** The RGBA bytes of a part of the image, in an array of their own. */
    read: (x: number, y: number, width: number, height: number) => Uint8ClampedArray;
}

function* tilesOf({ width, height }: SwatchSource) {
    for (let y = 0; y < height; y += TILE) {
        for (let x = 0; x < width; x += TILE) {
            yield { x, y, w: Math.min(TILE, width - x), h: Math.min(TILE, height - y) };
        }
    }
}

/** Counts on this thread, giving it up every few milliseconds. Null once no longer wanted. */
async function countHere(
    source: SwatchSource,
    isCurrent: () => boolean
): Promise<ImageSwatchScan | null> {
    const scanner = createImageSwatchScanner(source.width, source.height);
    const takeTurns = createYielder(TURN_MS, nextTask);
    for (const { x, y, w, h } of tilesOf(source)) {
        const pixels = source.read(x, y, w, h);
        for (let row = 0; row < h; row += TURN_ROWS) {
            const rows = pixels.subarray(row * w * 4, (row + TURN_ROWS) * w * 4);
            scanner.addTile(rows, x, y + row, w);
            await takeTurns();
            if (!isCurrent()) return null;
        }
    }
    return scanner.finish();
}

/** The count itself failed, as it would on this thread; the worker is fine. */
class SwatchCountError extends Error {}

export interface SwatchCounter {
    /** Resolves null once `isCurrent` says the count is no longer wanted. */
    count(source: SwatchSource, isCurrent: () => boolean): Promise<ImageSwatchScan | null>;
    dispose(): void;
}

/**
 * `createWorker` is null where there are no workers. The first large image starts the worker, but
 * nothing waits for it: until it answers, and after it crashed, images are counted here.
 */
export function createSwatchCounter(createWorker: (() => WorkerPort) | null): SwatchCounter {
    const client =
        createWorker &&
        createWorkerClient<SwatchTileRequest, SwatchTileResponse>({
            create: createWorker,
            label: 'Swatch worker',
            lifetime: 'shared',
        });
    let counts = 0;
    let worker: 'none' | 'starting' | 'ready' | 'crashed' = 'none';

    function startWorker() {
        if (!client || worker !== 'none') return;
        worker = 'starting';
        client
            .request((id) => ({ id, count: 0 }), { handle: () => true })
            .then(
                () => (worker = 'ready'),
                // Its script may load the next time, once the connection is back.
                () => (worker = 'none')
            );
    }

    async function countInWorker(
        source: SwatchSource,
        isCurrent: () => boolean
    ): Promise<ImageSwatchScan | null> {
        const { width, height } = source;
        const count = ++counts;
        const sent: Promise<SwatchTileResponse>[] = [];
        let failure: { error: unknown } | undefined;
        for (const { x, y, w, h } of tilesOf(source)) {
            await (sent.at(-TILES_IN_FLIGHT) ?? nextTask());
            // The rest would go to a new worker, which has not seen the tiles before it.
            if (failure) throw failure.error;
            if (!isCurrent()) {
                client!.notify({ id: 0, count });
                return null;
            }
            const pixels = transferablePixels(source.read(x, y, w, h));
            const tile = {
                ...{ width, height, x, y, tileWidth: w, pixels },
                last: x + w === width && y + h === height,
            };
            const reply = client!.request((id) => ({ id, count, tile }), {
                transfer: [pixels],
                handle: (response) => {
                    if (response.error !== undefined) throw new SwatchCountError(response.error);
                    return response;
                },
            });
            reply.catch((error: unknown) => (failure ??= { error }));
            sent.push(reply);
        }
        const last = await sent.at(-1);
        return isCurrent() ? (last?.scan ?? null) : null;
    }

    return {
        async count(source, isCurrent) {
            if (source.width * source.height > WORKER_MIN_PIXELS) {
                if (worker === 'ready') {
                    try {
                        return await countInWorker(source, isCurrent);
                    } catch (error) {
                        if (error instanceof SwatchCountError) throw error;
                        if (worker === 'ready') worker = 'crashed';
                        if (!isCurrent()) return null;
                        console.warn('swatches: counting without the worker', error);
                    }
                } else startWorker();
            }
            return countHere(source, isCurrent);
        },
        dispose() {
            client?.dispose();
            worker = 'none';
        },
    };
}
