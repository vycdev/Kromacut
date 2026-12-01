import assert from 'node:assert/strict';
import test from 'node:test';

import {
    addShapeBorder,
    DEFAULT_BORDER_PREFS,
    parseBorderPrefs,
    type BorderCorners,
    type BorderPosition,
    type ShapeBorderOptions,
} from '../src/lib/shapeBorder.ts';
import { runShapeEdgesJob, type ShapeEdgesJobResponse } from '../src/lib/shapeEdgesJob.ts';

const FILL = [61, 111, 176] as const;
const INK = [24, 18, 25] as const;

/** An RGBA image from rows of '#' (opaque FILL), '+' (FILL at alpha 128) and '.' (transparent). */
function image(rows: string[]) {
    const height = rows.length;
    const width = rows[0]?.length ?? 0;
    const data = new Uint8ClampedArray(width * height * 4);
    rows.forEach((row, y) =>
        [...row].forEach((c, x) => {
            if (c === '.') return;
            data.set([...FILL, c === '+' ? 128 : 255], (y * width + x) * 4);
        })
    );
    return { data, width, height };
}

/** Rows back from pixels: 'o' border color, '#'/'+' FILL, '.' transparent, '?' anything else. */
function render(pixels: Uint8ClampedArray, width: number, height: number): string[] {
    const rows: string[] = [];
    for (let y = 0; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
            const o = (y * width + x) * 4;
            const px = [...pixels.subarray(o, o + 4)].join();
            row +=
                pixels[o + 3] === 0
                    ? '.'
                    : px === [...INK, 255].join()
                      ? 'o'
                      : px === [...FILL, 255].join()
                        ? '#'
                        : px === [...FILL, 128].join()
                          ? '+'
                          : '?';
        }
        rows.push(row);
    }
    return rows;
}

const opts = (patch: Partial<ShapeBorderOptions> = {}): ShapeBorderOptions => ({
    width: 1,
    position: 'outside',
    corners: 'round',
    holes: true,
    color: INK,
    ...patch,
});

function border(rows: string[], patch: Partial<ShapeBorderOptions> = {}) {
    const { data, width, height } = image(rows);
    const result = addShapeBorder(data, width, height, opts(patch));
    return { ...result, rows: render(result.pixels, result.width, result.height) };
}

/**
 * Brute-force reference, written independently of the code under test: every pixel against
 * every source on a wide transparent margin, a flood fill for the outside, the Centered split
 * spelled out, and the expected canvas taken from wherever paint lands.
 */
function reference(rows: string[], o: ShapeBorderOptions): string[] {
    const w = Math.max(0, Math.floor(o.width));
    const inner = o.position === 'inside' ? w : o.position === 'center' ? Math.floor(w / 2) : 0;
    const outer = w - inner;
    const h0 = rows.length;
    const w0 = rows[0]?.length ?? 0;
    const M = w + 3;
    const GW = w0 + 2 * M;
    const GH = h0 + 2 * M;
    const at = (x: number, y: number) => {
        const sx = x - M;
        const sy = y - M;
        return sx >= 0 && sy >= 0 && sx < w0 && sy < h0 ? rows[sy][sx] : '.';
    };
    const shape = (x: number, y: number) => at(x, y) !== '.';
    const outside = new Set<number>([0]);
    const queue = [0];
    while (queue.length) {
        const i = queue.pop()!;
        const x = i % GW;
        const y = Math.floor(i / GW);
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ]) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
            const j = ny * GW + nx;
            if (!outside.has(j) && !shape(nx, ny)) {
                outside.add(j);
                queue.push(j);
            }
        }
    }
    const isEdge = (x: number, y: number) => !shape(x, y) && (o.holes || outside.has(y * GW + x));
    const within = (dx: number, dy: number, k: number) =>
        o.corners === 'square'
            ? Math.max(Math.abs(dx), Math.abs(dy)) <= k
            : Math.hypot(dx, dy) < k + 0.5;
    const near = (x: number, y: number, k: number, want: (x: number, y: number) => boolean) => {
        for (let yy = y - k; yy <= y + k; yy++)
            for (let xx = x - k; xx <= x + k; xx++)
                if (within(xx - x, yy - y, k) && want(xx, yy)) return true;
        return false;
    };
    const cells: string[][] = [];
    let minX = M;
    let minY = M;
    let maxX = M + w0 - 1;
    let maxY = M + h0 - 1;
    for (let y = 0; y < GH; y++) {
        const row: string[] = [];
        for (let x = 0; x < GW; x++) {
            const s = shape(x, y);
            const paint = s
                ? inner > 0 && near(x, y, inner, isEdge)
                : outer > 0 && isEdge(x, y) && near(x, y, outer, shape);
            row.push(paint ? 'o' : at(x, y));
            if (paint) {
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
            }
        }
        cells.push(row);
    }
    if (w0 === 0 || h0 === 0) return rows;
    return cells.slice(minY, maxY + 1).map((row) => row.slice(minX, maxX + 1).join(''));
}

test('a rectangle gets a 1 px frame outside, with filled corners', () => {
    const r = border(['......', '.####.', '.####.', '......']);
    assert.deepEqual(r.rows, ['oooooo', 'o####o', 'o####o', 'oooooo']);
    assert.equal(r.changedPixels, 16);
    assert.deepEqual(r.padding, { left: 0, top: 0, right: 0, bottom: 0 });
});

test('a rectangle gets an inside border over its own edge pixels', () => {
    const r = border(['......', '.####.', '.####.', '.####.', '......'], { position: 'inside' });
    assert.deepEqual(r.rows, ['......', '.oooo.', '.o##o.', '.oooo.', '......']);
    assert.equal(r.width, 6);
    assert.equal(r.height, 5);
});

test('round corners cut the far corner of a wide border; square corners keep it', () => {
    const rows = ['.......', '.......', '..###..', '..###..', '..###..', '.......', '.......'];
    const round = border(rows, { width: 2 });
    const square = border(rows, { width: 2, corners: 'square' });
    assert.equal(round.rows[0][0], '.');
    assert.equal(square.rows[0][0], 'o');
    assert.deepEqual(square.rows, [
        'ooooooo',
        'ooooooo',
        'oo###oo',
        'oo###oo',
        'oo###oo',
        'ooooooo',
        'ooooooo',
    ]);
});

test('an irregular shape matches the brute-force reference in every mode', () => {
    // A seeded blob with an arm, a notch, a diagonal-only touch, and a hole.
    const rows = [
        '..............',
        '....####......',
        '...######.....',
        '..###..###....',
        '..##....####..',
        '..###..####...',
        '...######..#..',
        '.....##....#..',
        '.....#.....#..',
        '....#.........',
        '..............',
    ];
    const positions: BorderPosition[] = ['outside', 'inside', 'center'];
    const corners: BorderCorners[] = ['round', 'square'];
    for (const position of positions)
        for (const corner of corners)
            for (const holes of [true, false])
                for (const width of [1, 2, 3, 5]) {
                    const o = opts({ position, corners: corner, holes, width });
                    const r = border(rows, o);
                    assert.deepEqual(
                        r.rows,
                        reference(rows, o),
                        `${position} ${corner} holes=${holes} width=${width}`
                    );
                }
});

test('random shapes match the brute-force reference', () => {
    let seed = 7;
    const rand = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
    };
    const positions = ['outside', 'inside', 'center'] as const;
    for (let round = 0; round < 400; round++) {
        const w = 1 + Math.floor(rand() * 9);
        const h = 1 + Math.floor(rand() * 9);
        const fill = 0.2 + rand() * 0.6;
        const rows = Array.from({ length: h }, () =>
            Array.from({ length: w }, () =>
                rand() < fill ? (rand() < 0.15 ? '+' : '#') : '.'
            ).join('')
        );
        const o = opts({
            width: Math.floor(rand() * 9),
            position: positions[Math.floor(rand() * 3)],
            corners: rand() < 0.5 ? 'square' : 'round',
            holes: rand() < 0.5,
        });
        assert.deepEqual(border(rows, o).rows, reference(rows, o), JSON.stringify({ rows, o }));
    }
});

test('the widest round border is a disk of radius 64.5 around one pixel', () => {
    const r = border(['#'], { width: 64 });
    assert.equal(r.width, 129);
    assert.equal(r.height, 129);
    let expected = 0;
    for (let dy = -64; dy <= 64; dy++)
        for (let dx = -64; dx <= 64; dx++) {
            const inside = Math.hypot(dx, dy) < 64.5;
            if (inside && (dx || dy)) expected++;
            const cell = r.rows[dy + 64][dx + 64];
            assert.equal(cell, dx || dy ? (inside ? 'o' : '.') : '#', `${dx},${dy}`);
        }
    assert.equal(r.changedPixels, expected);
});

test('zero-sized images change nothing', () => {
    for (const [w, h] of [
        [0, 0],
        [0, 3],
        [3, 0],
    ]) {
        const r = addShapeBorder(new Uint8ClampedArray(0), w, h, opts({ width: 3 }));
        assert.deepEqual([r.width, r.height, r.changedPixels], [w, h, 0]);
    }
});

test('a non-finite width changes nothing', () => {
    assert.equal(border(['.#.'], { width: Number.NaN }).changedPixels, 0);
});

test('hole outlines get a border only while holes are on', () => {
    const rows = [
        '.........',
        '.#######.',
        '.#######.',
        '.##...##.',
        '.##...##.',
        '.##...##.',
        '.#######.',
        '.#######.',
        '.........',
    ];
    const on = border(rows, { holes: true });
    assert.deepEqual(on.rows.slice(3, 6), ['o##ooo##o', 'o##o.o##o', 'o##ooo##o']);
    const off = border(rows, { holes: false });
    assert.deepEqual(off.rows.slice(3, 6), ['o##...##o', 'o##...##o', 'o##...##o']);

    const insideOff = border(rows, { holes: false, position: 'inside' });
    assert.deepEqual(insideOff.rows.slice(2, 7), [
        '.o#####o.',
        '.o#...#o.',
        '.o#...#o.',
        '.o#...#o.',
        '.o#####o.',
    ]);
    const insideOn = border(rows, { holes: true, position: 'inside' });
    assert.deepEqual(insideOn.rows.slice(2, 7), [
        '.ooooooo.',
        '.oo...oo.',
        '.oo...oo.',
        '.oo...oo.',
        '.ooooooo.',
    ]);
});

test('a shape touching the bounds grows the canvas only on those sides', () => {
    const rows = ['###...', '###...', '......', '......'];
    const r = border(rows, { width: 2 });
    assert.deepEqual(r.padding, { left: 2, top: 2, right: 0, bottom: 0 });
    assert.equal(r.width, 8);
    assert.equal(r.height, 6);
    // The source sits at the offset, untouched.
    assert.deepEqual(
        r.rows.slice(2, 4).map((row) => row.slice(2, 5)),
        ['###', '###']
    );
    assert.deepEqual(r.rows, reference(rows, opts({ width: 2 })));
});

test('an image with no transparency gets a frame: outside grows, inside keeps the size', () => {
    const rows = ['###', '###', '###'];
    const out = border(rows);
    assert.deepEqual(out.rows, ['ooooo', 'o###o', 'o###o', 'o###o', 'ooooo']);
    const inside = border(rows, { position: 'inside' });
    assert.deepEqual(inside.rows, ['ooo', 'o#o', 'ooo']);
    const center = border(rows, { position: 'center', width: 2 });
    assert.deepEqual(center.rows, ['ooooo', 'ooooo', 'oo#oo', 'ooooo', 'ooooo']);
});

test('width 0 changes nothing; width 1 is the thinnest border', () => {
    const rows = ['.....', '.##..', '.##..', '.....'];
    const { data } = image(rows);
    const copy = data.slice();
    const zero = border(rows, { width: 0 });
    assert.equal(zero.changedPixels, 0);
    assert.deepEqual(zero.rows, rows);
    assert.deepEqual(zero.padding, { left: 0, top: 0, right: 0, bottom: 0 });
    assert.deepEqual(border(rows, { width: 1 }).rows, ['oooo.', 'o##o.', 'o##o.', 'oooo.']);
    // Centered at width 1 puts the single pixel outside.
    assert.deepEqual(border(rows, { width: 1, position: 'center' }).rows, [
        'oooo.',
        'o##o.',
        'o##o.',
        'oooo.',
    ]);
    // The source buffer is never modified.
    addShapeBorder(data, 5, 4, opts({ width: 3 }));
    assert.deepEqual(data, copy);
});

test('an empty image and a border already in place change nothing', () => {
    const empty = border(['....', '....']);
    assert.equal(empty.changedPixels, 0);
    assert.deepEqual(empty.rows, ['....', '....']);
    const once = border(['.....', '.###.', '.....'], { position: 'inside' });
    const { width, height, pixels } = once;
    const again = addShapeBorder(pixels, width, height, opts({ position: 'inside' }));
    assert.equal(again.changedPixels, 0);
});

test('semi-transparent pixels are part of the shape and inside borders make them opaque', () => {
    const data = new Uint8ClampedArray(3 * 3 * 4);
    data.set([200, 10, 10, 128], 4 * 4);
    const r = addShapeBorder(data, 3, 3, opts({ position: 'inside' }));
    assert.deepEqual([...r.pixels.subarray(16, 20)], [...INK, 255]);
    const out = addShapeBorder(data, 3, 3, opts());
    assert.deepEqual([...out.pixels.subarray(16, 20)], [200, 10, 10, 128]);
    assert.equal(out.changedPixels, 8);
});

test('the worker job returns the bordered image and reports progress', () => {
    const { data, width, height } = image(['##.', '##.', '...']);
    const responses: ShapeEdgesJobResponse[] = [];
    runShapeEdgesJob(
        { id: 3, kind: 'border', width, height, pixels: data.buffer, options: opts() },
        (response) => responses.push(response)
    );
    const result = responses.at(-1)!;
    assert.equal(result.type, 'border');
    if (result.type !== 'border') return;
    assert.equal(result.id, 3);
    assert.deepEqual([result.width, result.height], [4, 4]);
    assert.deepEqual(render(new Uint8ClampedArray(result.pixels), 4, 4), [
        'oooo',
        'o##o',
        'o##o',
        'oooo',
    ]);
    assert.ok(responses.some((r) => r.type === 'progress'));

    const failed: ShapeEdgesJobResponse[] = [];
    runShapeEdgesJob(
        { id: 4, kind: 'border', width: 5, height, pixels: new ArrayBuffer(8), options: opts() },
        (response) => failed.push(response)
    );
    assert.equal(failed.at(-1)!.type, 'error');
});

test('saved border settings fall back to defaults when missing or invalid', () => {
    assert.deepEqual(parseBorderPrefs(null), DEFAULT_BORDER_PREFS);
    assert.deepEqual(parseBorderPrefs('not json'), DEFAULT_BORDER_PREFS);
    assert.deepEqual(
        parseBorderPrefs('{"width":7,"position":"center","corners":"square","holes":false}'),
        { width: 7, position: 'center', corners: 'square', holes: false }
    );
    assert.deepEqual(
        parseBorderPrefs('{"width":500,"position":"left","corners":1,"holes":"yes"}'),
        { ...DEFAULT_BORDER_PREFS, width: 64 }
    );
    assert.equal(parseBorderPrefs('{"width":0}').width, 1);
});
