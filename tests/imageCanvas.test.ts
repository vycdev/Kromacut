import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createImageCanvas,
    loadImageCanvas,
    validateCanvasImageFile,
} from '../src/lib/imageCanvas.ts';
import { createHistoryImageUrl, revokeHistoryImageUrl } from '../src/lib/historyImageBlobs.ts';
import { validateImageFile } from '../src/lib/imageFile.ts';

async function withBrowser(
    failure: 'context' | 'draw' | null,
    run: (counts: {
        bitmaps: number;
        images: number;
        closes: number;
        draws: number;
    }) => Promise<void>
) {
    const counts = { bitmaps: 0, images: 0, closes: 0, draws: 0 };
    const names = ['Image', 'document', 'createImageBitmap'] as const;
    const saved = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    const globals = globalThis as Record<string, unknown>;
    globals.Image = class {
        naturalWidth = 4;
        naturalHeight = 3;
        onload?: () => void;
        set src(_value: string) {
            counts.images++;
            queueMicrotask(() => this.onload?.());
        }
    };
    globals.createImageBitmap = async () => {
        counts.bitmaps++;
        return {
            width: 4,
            height: 3,
            closed: false,
            close() {
                this.closed = true;
                counts.closes++;
            },
        };
    };
    globals.document = {
        createElement: () => ({
            width: 0,
            height: 0,
            getContext: () =>
                failure === 'context'
                    ? null
                    : {
                          drawImage: (
                              _source: unknown,
                              x: number,
                              y: number,
                              w: number,
                              h: number
                          ) => {
                              assert.notEqual(
                                  (_source as { closed?: boolean }).closed,
                                  true,
                                  'draw must finish before the bitmap is closed'
                              );
                              assert.deepEqual([x, y, w, h], [0, 0, 4, 3]);
                              counts.draws++;
                              if (failure === 'draw') throw new Error('draw failed');
                          },
                      },
        }),
    };
    try {
        await run(counts);
    } finally {
        names.forEach((name, i) => {
            if (saved[i]) Object.defineProperty(globalThis, name, saved[i]!);
            else delete globals[name];
        });
    }
}

test('validated raster pixels reach the shared canvas with one decode and one close', async () => {
    await withBrowser(null, async (counts) => {
        const result = await validateImageFile(
            new File(['pixels'], 'photo.bmp', { type: 'image/bmp' })
        );
        assert.ok(result.ok);
        try {
            const canvas = createImageCanvas(result.image);
            assert.deepEqual([canvas.width, canvas.height], [4, 3]);
            assert.deepEqual(counts, { bitmaps: 1, images: 0, closes: 1, draws: 1 });
        } finally {
            URL.revokeObjectURL(result.url);
        }
    });
});

for (const failure of ['context', 'draw'] as const) {
    test(`the shared canvas closes its decode when ${failure} fails`, async () => {
        await withBrowser(failure, async (counts) => {
            const result = await validateImageFile(
                new File(['pixels'], 'photo.bmp', { type: 'image/bmp' })
            );
            assert.ok(result.ok);
            try {
                assert.throws(() => createImageCanvas(result.image));
                assert.equal(counts.bitmaps, 1);
                assert.equal(counts.images, 0);
                assert.equal(counts.closes, 1);
            } finally {
                URL.revokeObjectURL(result.url);
            }
        });
    });
}

test('URLs without a known Blob load into the shared canvas with a single image decode', async () => {
    await withBrowser(null, async (counts) => {
        const canvas = await loadImageCanvas('blob:edited-image');
        assert.ok(canvas);
        assert.deepEqual([canvas.width, canvas.height], [4, 3]);
        assert.deepEqual(counts, { bitmaps: 0, images: 1, closes: 0, draws: 1 });
    });
});

test('an obsolete URL decode does not allocate or draw another full-size canvas', async () => {
    await withBrowser(null, async (counts) => {
        let current = true;
        const pending = loadImageCanvas('blob:obsolete-edit', () => current);
        current = false;
        assert.equal(await pending, null);
        assert.deepEqual(counts, { bitmaps: 0, images: 1, closes: 0, draws: 0 });
    });
});

/** The start of a PNG: a header and the chunks named, without their contents. */
function pngBlob(chunks: string[], bitDepth = 8, colorType = 6): Blob {
    const chunk = (type: string, data: number[] = []) => [
        ...[0, 0, 0, data.length],
        ...[...type].map((letter) => letter.charCodeAt(0)),
        ...data,
        ...[0, 0, 0, 0],
    ];
    const header = chunk('IHDR', [0, 0, 0, 4, 0, 0, 0, 3, bitDepth, colorType, 0, 0, 0]);
    const bytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...header];
    for (const type of chunks) bytes.push(...chunk(type));
    return new Blob([new Uint8Array(bytes)], { type: 'image/png' });
}

test('an edited image decodes off the page, and its pixels are released once drawn', async () => {
    await withBrowser(null, async (counts) => {
        for (const colorType of [2, 6]) {
            const url = createHistoryImageUrl(pngBlob(['IDAT'], 8, colorType));
            const canvas = await loadImageCanvas(url);
            assert.deepEqual([canvas?.width, canvas?.height], [4, 3]);
            revokeHistoryImageUrl(url);
        }
        // An <img> would decode on the page, and Chromium would keep a copy of the pixels.
        assert.deepEqual(counts, { bitmaps: 2, images: 0, closes: 2, draws: 2 });
    });
});

test('an edited image that is not a plain PNG keeps its <img> pixels', async () => {
    const chunks = 'iCCP gAMA cHRM sRGB cICP eXIf tRNS PLTE sBIT bKGD pHYs tEXt acTL IEND'.split(
        ' '
    );
    const others = [
        ...chunks.map((chunk) => pngBlob([chunk, 'IDAT'])),
        ...[0, 3, 4].map((colorType) => pngBlob(['IDAT'], 8, colorType)),
        pngBlob(['IDAT'], 16),
        pngBlob([]),
        new Blob(['not a PNG, but long enough to have a header and data']),
        new Blob([]),
    ];
    await withBrowser(null, async (counts) => {
        for (const blob of others) {
            const url = createHistoryImageUrl(blob);
            assert.ok(await loadImageCanvas(url));
            revokeHistoryImageUrl(url);
        }
        assert.equal(counts.bitmaps, 0);
        assert.equal(counts.images, others.length);
    });
});

test('an edited image that createImageBitmap refuses still loads in an <img>', async () => {
    await withBrowser(null, async (counts) => {
        globalThis.createImageBitmap = () => Promise.reject(new Error('decode failed'));
        const url = createHistoryImageUrl(pngBlob(['IDAT']));
        assert.ok(await loadImageCanvas(url));
        revokeHistoryImageUrl(url);
        assert.deepEqual(counts, { bitmaps: 0, images: 1, closes: 0, draws: 1 });
    });
});

test('a run of quick undos holds at most two decodes and skips the images it passed', async () => {
    await withBrowser(null, async (counts) => {
        const decode = globalThis.createImageBitmap;
        let running = 0;
        let started!: () => void;
        const decodesStarted = new Promise<void>((resolve) => (started = resolve));
        let finish!: () => void;
        const held = new Promise<void>((resolve) => (finish = resolve));
        globalThis.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
            assert.ok(++running <= 2, `${running} images are decoded at once`);
            if (running === 2) started();
            await held;
            running--;
            return decode(...args);
        }) as typeof createImageBitmap;
        const urls = Array.from({ length: 12 }, () => createHistoryImageUrl(pngBlob(['IDAT'])));
        let shown = 0;
        const loads = [loadImageCanvas(urls[0], () => shown < 2)];
        loads.push(loadImageCanvas(urls[1], () => shown < 2));
        await decodesStarted;
        for (let i = 2; i < urls.length; i++) {
            shown = i;
            loads.push(loadImageCanvas(urls[i], () => shown === i));
        }
        finish();
        const canvases = await Promise.all(loads);
        assert.deepEqual(
            canvases.map((canvas) => canvas !== null),
            urls.map((_, i) => i === urls.length - 1)
        );
        assert.deepEqual(counts, { bitmaps: 3, images: 0, closes: 3, draws: 1 });
        urls.forEach(revokeHistoryImageUrl);
    });
});

test('imports and their history reloads decode the same encoded file with the same options', async () => {
    await withBrowser(null, async (counts) => {
        const file = new File(['pixels'], 'photo.bmp', { type: 'image/bmp' });
        const arrayBuffer = file.arrayBuffer.bind(file);
        let reads = 0;
        file.arrayBuffer = () => {
            reads++;
            return arrayBuffer();
        };
        const calls: unknown[][] = [];
        const bitmap = globalThis.createImageBitmap;
        globalThis.createImageBitmap = ((...args: Parameters<typeof createImageBitmap>) => {
            calls.push(args);
            return bitmap(...args);
        }) as typeof createImageBitmap;
        const result = await validateCanvasImageFile(file);
        assert.ok(result.ok);
        // A copy, because a picked file is read from the disk each time and can be moved.
        const { sourceFile } = result;
        assert.notEqual(sourceFile, file);
        assert.deepEqual(
            [sourceFile.name, sourceFile.type, sourceFile.lastModified, await sourceFile.text()],
            [file.name, file.type, file.lastModified, 'pixels']
        );
        try {
            createImageCanvas(result.image);
            const restored = await loadImageCanvas(result.url, () => true, result.sourceFile);
            assert.ok(restored);
            assert.deepEqual(
                calls.map(([, options]) => options),
                [{ premultiplyAlpha: 'none' }, { premultiplyAlpha: 'none' }]
            );
            assert.ok(calls.every(([source]) => source === sourceFile));
            assert.equal(reads, 1, 'the picked file is read once');
            assert.deepEqual(counts, { bitmaps: 2, images: 0, closes: 2, draws: 2 });
        } finally {
            URL.revokeObjectURL(result.url);
        }
    });
});

test('an obsolete imported-file decode closes its bitmap without allocating a canvas', async () => {
    await withBrowser(null, async (counts) => {
        let current = true;
        const bitmap = globalThis.createImageBitmap;
        globalThis.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
            const decoded = await bitmap(...args);
            current = false;
            return decoded;
        }) as typeof createImageBitmap;
        const file = new File(['pixels'], 'photo.bmp', { type: 'image/bmp' });
        assert.equal(await loadImageCanvas('blob:obsolete-import', () => current, file), null);
        assert.deepEqual(counts, { bitmaps: 1, images: 0, closes: 1, draws: 0 });
    });
});

for (const failure of ['context', 'draw'] as const) {
    test(`an imported-file history reload closes its bitmap when ${failure} fails`, async () => {
        await withBrowser(failure, async (counts) => {
            const file = new File(['pixels'], 'photo.bmp', { type: 'image/bmp' });
            await assert.rejects(loadImageCanvas('blob:failed-import', () => true, file));
            assert.equal(counts.bitmaps, 1);
            assert.equal(counts.closes, 1);
        });
    });
}

test('imported-file history reloads keep the image fallback without bitmap support', async () => {
    await withBrowser(null, async (counts) => {
        Object.defineProperty(globalThis, 'createImageBitmap', {
            value: undefined,
            configurable: true,
        });
        const file = new File(['pixels'], 'photo.png', { type: 'image/png' });
        assert.ok(await loadImageCanvas('blob:fallback-import', () => true, file));
        assert.deepEqual(counts, { bitmaps: 0, images: 1, closes: 0, draws: 1 });
    });
});

test('an imported-file decode failure returns null without allocating a canvas', async () => {
    await withBrowser(null, async (counts) => {
        globalThis.createImageBitmap = (async () => {
            counts.bitmaps++;
            throw new Error('decode failed');
        }) as typeof createImageBitmap;
        const file = new File(['pixels'], 'photo.bmp', { type: 'image/bmp' });
        assert.equal(await loadImageCanvas('blob:failed-decode', () => true, file), null);
        assert.deepEqual(counts, { bitmaps: 1, images: 0, closes: 0, draws: 0 });
    });
});

test('an import whose bytes cannot be copied is refused, not tied to the picked file', async () => {
    await withBrowser(null, async () => {
        const file = new File(['pixels'], 'photo.bmp', { type: 'image/bmp' });
        const read = file.arrayBuffer.bind(file);
        let failed = false;
        file.arrayBuffer = () => {
            if (failed) return read();
            failed = true;
            return Promise.reject(new DOMException('', 'NotReadableError'));
        };
        assert.deepEqual(await validateCanvasImageFile(file), {
            ok: false,
            reason: 'undecodable',
        });
    });
});
