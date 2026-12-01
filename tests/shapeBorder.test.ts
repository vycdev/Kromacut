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
import { GOLDEN_WIDTHS, goldenHash, goldenShapes } from './helpers/shapeBorderGoldenCases.ts';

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
 * Brute-force reference: every pixel against every source on a wide transparent margin, a flood
 * fill for the outside, the Centered split spelled out, and the expected canvas taken from
 * wherever paint lands. Square is written independently of the code under test. Round follows
 * the same rules as the code (see roundPaint) with plain loops, so it checks the distance
 * transforms, margins, connectivity and buffer reuse; the spec itself is checked by the tests
 * below that assert shapes directly.
 */
function reference(rows: string[], o: ShapeBorderOptions): string[] {
    const w = Math.max(0, Math.floor(o.width));
    const inner = o.position === 'inside' ? w : o.position === 'center' ? Math.floor(w / 2) : 0;
    const outer = w - inner;
    const h0 = rows.length;
    const w0 = rows[0]?.length ?? 0;
    const M = 2 * w + 3;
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
    const paintAt =
        o.corners === 'square'
            ? squarePaint(shape, isEdge, inner, outer)
            : roundPaint(GW, GH, shape, isEdge, inner, outer);
    const cells: string[][] = [];
    let minX = M;
    let minY = M;
    let maxX = M + w0 - 1;
    let maxY = M + h0 - 1;
    for (let y = 0; y < GH; y++) {
        const row: string[] = [];
        for (let x = 0; x < GW; x++) {
            const paint = paintAt(x, y);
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

type Cell = (x: number, y: number) => boolean;

/** Square corners: a Chebyshev-distance band on each side of the edge. */
function squarePaint(shape: Cell, isEdge: Cell, inner: number, outer: number): Cell {
    const near = (x: number, y: number, k: number, want: Cell) => {
        for (let yy = y - k; yy <= y + k; yy++)
            for (let xx = x - k; xx <= x + k; xx++) if (want(xx, yy)) return true;
        return false;
    };
    return (x, y) =>
        shape(x, y)
            ? inner > 0 && near(x, y, inner, isEdge)
            : outer > 0 && isEdge(x, y) && near(x, y, outer, shape);
}

/**
 * Round corners, spelled out with plain loops over a disk (a cell is within k when its distance
 * is below k + 0.5):
 * - round(set, core, r): the opening at radius r keeps the cells within r of core(r); each
 *   8-connected part it removes goes only if it looks like a corner cut-off (see below); other
 *   parts are tried again at half the radius, down to 2.
 * - interior: the shape (unbordered holes filled) eroded by the inside part, rounded with cores
 *   eroded by inside part + r. Outer region: the shape rounded with cores eroded by r, grown by
 *   the outside part, then the open space around it rounded the same way.
 * - paint: in the outer region, not in the interior, never in an unbordered hole.
 */
function roundPaint(
    GW: number,
    GH: number,
    shape: Cell,
    isEdge: Cell,
    inner: number,
    outer: number
): Cell {
    const width = inner + outer;
    const grid = (f: Cell) => {
        const out: boolean[] = [];
        for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) out.push(f(x, y));
        return out;
    };
    // Beyond the grid is open space, never shape.
    const get = (set: boolean[], x: number, y: number, beyond: boolean) =>
        x < 0 || y < 0 || x >= GW || y >= GH ? beyond : set[y * GW + x];
    const within = (dx: number, dy: number, k: number) => Math.hypot(dx, dy) < k + 0.5;
    const near = (set: boolean[], k: number, beyond: boolean) =>
        grid((x, y) => {
            for (let dy = -k; dy <= k; dy++)
                for (let dx = -k; dx <= k; dx++)
                    if (within(dx, dy, k) && get(set, x + dx, y + dy, beyond)) return true;
            return false;
        });
    const edge = grid(isEdge);
    const filled = edge.map((e) => !e);
    const eroded = (k: number) => {
        const close = near(edge, k, true);
        return filled.map((f, i) => f && !close[i]);
    };
    const neighbors = (i: number) => {
        const x = i % GW;
        const y = (i - x) / GW;
        const out: number[] = [];
        for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
                if ((dx || dy) && x + dx >= 0 && y + dy >= 0 && x + dx < GW && y + dy < GH)
                    out.push((y + dy) * GW + x + dx);
        return out;
    };
    // The 8-connected parts of a cell list.
    const partsOf = (cells: Set<number>) => {
        const parts: number[][] = [];
        const seen = new Set<number>();
        for (const start of cells) {
            if (seen.has(start)) continue;
            const part = [start];
            seen.add(start);
            for (let k = 0; k < part.length; k++)
                for (const j of neighbors(part[k]))
                    if (cells.has(j) && !seen.has(j)) {
                        seen.add(j);
                        part.push(j);
                    }
            parts.push(part);
        }
        return parts;
    };
    // Squared distance from cell i to the nearest cell of `outside` (beyond the grid:
    // `beyond`), searched up to `reach`.
    const distanceSq = (i: number, outside: boolean[], beyond: boolean, reach: number) => {
        const x = i % GW;
        const y = (i - x) / GW;
        let best = Infinity;
        for (let dy = -reach; dy <= reach; dy++)
            for (let dx = -reach; dx <= reach; dx++)
                if (get(outside, x + dx, y + dy, beyond)) best = Math.min(best, dx * dx + dy * dy);
        return best;
    };
    /**
     * A removed part goes (a corner cut-off) only if it touches the opened cells in exactly one
     * place (one 8-connected group of touching cells) and is not thin: thin means some cell is
     * more than r / 2 + 1 steps from them through the part, and the part is wide (half-width,
     * its largest distance to `outside` less `offset`, at least 0.45·r + 1, or from r = 8 at
     * least 0.6·r² + r
     * cells) or long (cells over
     * twice the half-width more than 1.7 half-widths plus one).
     */
    const round = (
        set: boolean[],
        core: (r: number) => boolean[],
        radius: number,
        outside: boolean[],
        beyond: boolean,
        offset: number
    ) => {
        const keep = set.slice();
        let pending: boolean[] | null = null;
        for (let r = radius; r >= 2; r = Math.floor(r / 2)) {
            const opened = near(core(r), r, false).map((o, i) => o && set[i]);
            const removed = new Set<number>();
            set.forEach((s, i) => {
                if (s && !opened[i] && (pending ? pending[i] : true)) removed.add(i);
            });
            const far = set.map(() => false);
            for (const part of partsOf(removed)) {
                const inPart = new Set(part);
                const touching = new Set(part.filter((i) => neighbors(i).some((j) => opened[j])));
                const steps = new Map<number, number>();
                let frontier = [...touching];
                for (let step = 1; step <= Math.floor(r / 2) + 1 && frontier.length; step++) {
                    for (const i of frontier) steps.set(i, step);
                    frontier = [
                        ...new Set(
                            frontier.flatMap((i) =>
                                neighbors(i).filter((j) => inPart.has(j) && !steps.has(j))
                            )
                        ),
                    ];
                }
                const reaching = part.some((i) => !steps.has(i));
                const widest = Math.max(
                    ...part.map((i) => distanceSq(i, outside, beyond, offset + radius + 1))
                );
                const halfWidth = Math.max(0.5, Math.sqrt(widest) - offset);
                const wide =
                    halfWidth >= 0.45 * r + 1 || (r >= 8 && part.length >= 0.6 * r * r + r);
                const long = part.length / (2 * halfWidth) > 1.7 * halfWidth + 1;
                const corner = partsOf(touching).length === 1 && !(reaching && (wide || long));
                for (const i of part) {
                    if (corner) keep[i] = false;
                    else far[i] = true;
                }
            }
            if (!far.some(Boolean)) break;
            pending = far;
        }
        return keep;
    };
    const rounded = round(filled, eroded, width, edge, true, 0);
    const interior =
        inner > 0
            ? round(eroded(inner), (r) => eroded(inner + r), width, edge, true, inner)
            : rounded;
    let region = filled;
    if (outer > 0) {
        const grownNear = near(rounded, outer, false);
        const grown = grownNear.map((g, i) => g || filled[i]);
        const space = grown.map((g) => !g);
        const spaceCore = (r: number) => {
            const close = near(grown, r, false);
            return space.map((s, i) => s && !close[i]);
        };
        region = round(space, spaceCore, width, grown, false, 0).map((s) => !s);
    }
    return (x, y) => {
        const i = y * GW + x;
        return region[i] && !interior[i] && (shape(x, y) || isEdge(x, y));
    };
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
        const w = Math.floor(rand() * 10);
        const h = Math.floor(rand() * 10);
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

test('larger random blobs with strokes and holes match the round reference', () => {
    // Overlapping rectangles leave corners, notches, strokes, gaps and holes of many sizes,
    // so the rounding falls back to smaller radii here and there.
    let seed = 11;
    const rand = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
    };
    const positions = ['outside', 'inside', 'center'] as const;
    for (let round = 0; round < 46; round++) {
        const w = 12 + Math.floor(rand() * 10);
        const h = 12 + Math.floor(rand() * 10);
        const cells = Array.from({ length: h }, () => Array.from({ length: w }, () => '.'));
        const boxes = 2 + Math.floor(rand() * 5);
        for (let b = 0; b < boxes; b++) {
            const x0 = Math.floor(rand() * w);
            const y0 = Math.floor(rand() * h);
            const bw = 1 + Math.floor(rand() * (w - x0));
            const bh = 1 + Math.floor(rand() * (h - y0));
            const c = rand() < 0.25 ? '.' : '#';
            for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) cells[y][x] = c;
        }
        const rows = cells.map((row) => row.join(''));
        // The last few use wider borders, so the rounding runs through three or four radii.
        const o = opts({
            width: round < 40 ? 2 + Math.floor(rand() * 7) : 9 + Math.floor(rand() * 8),
            position: positions[Math.floor(rand() * 3)],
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

const lim = (k: number) => k * k + k;

/**
 * Painted pixels for an opaque n×n square, from closed forms: the interior is the square shrunk
 * by inside part + width, grown back by width (a rounded rectangle); the outer region is the
 * square shrunk and grown back by width, then grown by the outside part.
 */
function roundSquareBand(n: number, width: number, position: BorderPosition): number {
    const inner = position === 'inside' ? width : position === 'center' ? Math.floor(width / 2) : 0;
    const outer = width - inner;
    const roundedRect = (x: number, y: number, k: number) => {
        const dx = Math.max(0, k - x, x - (n - 1 - k));
        const dy = Math.max(0, k - y, y - (n - 1 - k));
        return dx * dx + dy * dy <= lim(width);
    };
    const disk: [number, number][] = [];
    for (let dy = -outer; dy <= outer; dy++)
        for (let dx = -outer; dx <= outer; dx++)
            if (dx * dx + dy * dy <= lim(outer)) disk.push([dx, dy]);
    let count = 0;
    for (let y = -outer; y < n + outer; y++)
        for (let x = -outer; x < n + outer; x++) {
            const inSquare = x >= 0 && y >= 0 && x < n && y < n;
            const region = inSquare || disk.some(([dx, dy]) => roundedRect(x + dx, y + dy, width));
            if (region && !(inSquare && roundedRect(x, y, inner + width))) count++;
        }
    return count;
}

test('round corners round the inner corners of an opaque square in every position', () => {
    const n = 100;
    const rows = Array.from({ length: n }, () => '#'.repeat(n));
    // Painted pixels for widths 2, 4, 8 and 16.
    const expected: Record<BorderPosition, number[]> = {
        outside: [808, 1636, 3296, 6800],
        inside: [788, 1548, 3008, 5604],
        center: [800, 1588, 3156, 6144],
    };
    for (const position of ['outside', 'inside', 'center'] as const) {
        [2, 4, 8, 16].forEach((width, k) => {
            const r = border(rows, { width, position });
            const painted = r.rows.join('').split('o').length - 1;
            const label = `${position} ${width}`;
            assert.equal(painted, expected[position][k], label);
            assert.equal(painted, roundSquareBand(n, width, position), label);
            assert.equal(r.changedPixels, painted, label);
            const { inner, outer } =
                position === 'inside'
                    ? { inner: width, outer: 0 }
                    : position === 'center'
                      ? { inner: Math.floor(width / 2), outer: width - Math.floor(width / 2) }
                      : { inner: 0, outer: width };
            const at = (x: number, y: number) => r.rows[y + outer][x + outer];
            // The inner contour is a quarter circle of radius `width`, centered `inner + width`
            // in from both sides: the image's corner pixel is covered, the edge midpoint isn't.
            const c = inner + width;
            assert.equal(at(c - 1, c - 1), '#', label);
            const cut = Math.ceil(c - (width + 0.5) / Math.SQRT2);
            assert.equal(at(cut - 1, cut - 1), 'o', label);
            // Along the edge row of the interior, the arc reaches sqrt(width) cells in.
            const reach = c - Math.floor(Math.sqrt(width));
            assert.equal(at(reach - 1, inner), 'o', label);
            assert.equal(at(reach, inner), '#', label);
            assert.equal(at(n / 2, inner), '#', label);
            assert.equal(at(inner, n / 2), '#', label);
            if (inner > 0) assert.equal(at(n / 2, inner - 1), 'o', label);
            // The outer contour, rounded to width + outer, leaves the canvas corner empty.
            if (outer > 0) assert.equal(r.rows[0][0], '.', label);
            assert.equal(r.width, n + 2 * outer, label);
        });
    }
});

test('round corners round the notch at a concave corner and leave the shape edge there', () => {
    // An L: the top-right quarter is missing; its concave corner is at (12, 12).
    const n = 24;
    const rows = Array.from({ length: n }, (_, y) =>
        Array.from({ length: n }, (_, x) => (x >= 12 && y < 12 ? '.' : '#')).join('')
    );
    for (const width of [2, 4, 6]) {
        const round = border(rows, { width });
        const square = border(rows, { width, corners: 'square' });
        const at = (x: number, y: number) => round.rows[y + width][x + width];
        // A plain offset leaves a sharp notch at (12 + width, 11 - width); round fills the
        // cell diagonally inside it, beyond the plain offset's reach.
        const x = 12 + width;
        const y = 11 - width;
        assert.equal(at(x, y), 'o', `width ${width}`);
        assert.ok(Math.hypot(x - 11, y - 12) >= width + 0.5, `width ${width}`);
        // Outside paints no shape pixel near the concave corner: the band hugs its edge.
        for (let dy = 0; dy < 6; dy++)
            for (let dx = 0; dx < 6; dx++)
                assert.equal(at(11 - dx, 12 + dy), '#', `width ${width} ${dx},${dy}`);
        // The open space keeps a round corner of radius `width` there.
        assert.equal(at(x + width, y - width), '.', `width ${width}`);
        assert.equal(square.rows[y + width][x + width], '.');
    }
    for (const position of ['inside', 'center'] as const) {
        const r = border(rows, { width: 4, position });
        const square = border(rows, { width: 4, position, corners: 'square' });
        const o = position === 'center' ? 2 : 0;
        const inner = 4 - o;
        const at = (x: number, y: number) => r.rows[y + o][x + o];
        // The inner contour bends around the concave corner on a circle of radius `inner`
        // around the first transparent cell, (12, 11); a square border makes a box there.
        const k = Math.floor(Math.sqrt(lim(inner) / 2));
        assert.equal(at(12 - k, 11 + k), 'o', position);
        assert.equal(at(11 - k, 12 + k), '#', position);
        assert.equal(at(12 - inner, 11 + inner), '#', position);
        assert.equal(square.rows[11 + inner + o][12 - inner + o], 'o', position);
    }
});

test('round corners round hole outlines without closing small holes', () => {
    // A 40 px square with a 20 px hole, and a 26 px square with an 8 px hole.
    const frame = (n: number, a: number, b: number) =>
        Array.from({ length: n }, (_, y) =>
            Array.from({ length: n }, (_, x) =>
                x >= a && x < b && y >= a && y < b ? '.' : '#'
            ).join('')
        );
    const big = frame(40, 10, 30);
    const r = border(big, { width: 4 });
    const at = (x: number, y: number) => r.rows[y + 4][x + 4];
    // The hole's remaining open space has round corners: its corner cell is painted, its
    // middle isn't. The hole edge itself (the shape's concave corners) stays as it was.
    assert.equal(at(14, 14), 'o');
    assert.equal(at(15, 15), '.');
    assert.equal(at(20, 14), '.');
    assert.equal(at(9, 9), '#');
    assert.equal(at(10, 10), 'o');
    // Holes off: the hole is left alone entirely.
    const off = border(big, { width: 4, holes: false });
    for (let y = 10; y < 30; y++)
        assert.equal(off.rows[y + 4].slice(14, 34), '.'.repeat(20), `row ${y}`);
    // A hole too small to round keeps its open middle instead of being closed.
    const small = border(frame(26, 9, 17), { width: 3 });
    assert.deepEqual(
        small.rows.slice(12 + 3, 14 + 3).map((row) => row.slice(12 + 3, 14 + 3)),
        ['..', '..']
    );
    // Inside: the band around the hole bends around its corners, nothing turns transparent.
    const inside = border(big, { width: 4, position: 'inside' });
    assert.equal(inside.rows.join('').split('.').length - 1, 400);
});

test('round corners keep strokes too thin for the radius', () => {
    // A 2 px vertical stroke crossing a 3 px horizontal one.
    const rows = Array.from({ length: 30 }, (_, y) =>
        Array.from({ length: 40 }, (_, x) =>
            (y >= 14 && y < 17 && x >= 5 && x < 35) || (x >= 19 && x < 21 && y >= 3 && y < 27)
                ? '#'
                : '.'
        ).join('')
    );
    for (const position of ['outside', 'center'] as const) {
        const r = border(rows, { width: 6, position });
        // Outside, every stroke pixel keeps its color; centered, the inside part covers them.
        const fill = r.rows.join('').split('#').length - 1;
        assert.equal(fill, position === 'outside' ? 30 * 3 + 24 * 2 - 6 : 0, position);
        // The strokes' ends still get the full outside part beyond them: the vertical stroke
        // spans rows 3 to 26, so the canvas grows by o - 3 at the top and bottom.
        const o = position === 'outside' ? 6 : 3;
        assert.equal(r.height, 30 + 2 * (o - 3), position);
        assert.equal(r.padding.top, o - 3, position);
        const tip = 3 - o + r.padding.top;
        assert.equal(r.rows[tip][19 + r.padding.left], 'o', position);
        assert.equal(r.rows[tip][20 + r.padding.left], 'o', position);
    }
});

test('square corners are unchanged (golden)', () => {
    const expected: Record<string, string> = {
        'opaque square': '5a5f450dc38f8b90',
        'square in margin': 'fb57283ec4344e02',
        'L shape': 'c7ff23fa02b0c186',
        'ring with hole': '26dda6013a624aba',
        'thin strokes': '55c29b9cda61e69d',
        'diagonal edge': '8d7c9aff680ef11b',
        'random 0': '71527b22c8a4c099',
        'random 1': '6b2906a79be265a2',
        'random 2': '4a880548a555925e',
        'random 3': '9635ac39eac8d9d8',
        'random 4': '4dcad52f4312f230',
        'random 5': '75c10ee0634648db',
    };
    for (const shape of goldenShapes())
        assert.equal(goldenHash(shape, 'square'), expected[shape.name], shape.name);
});

test('round corners are pinned (golden), so refactors cannot change them unnoticed', () => {
    const expected: Record<string, string> = {
        'opaque square': 'c21ec77c428251e7',
        'square in margin': 'e4a54aca3b62d1df',
        'L shape': 'de571135a8d3221f',
        'ring with hole': 'f0973a2195f37a48',
        'thin strokes': '6a250c85312b9761',
        'diagonal edge': 'e1f6e30b2ff745d4',
        'random 0': '34bf568c7675f6c6',
        'random 1': '6c9d832d7d534308',
        'random 2': '39b0969d81652eef',
        'random 3': '60f48c197e774454',
        'random 4': '45062e417fe38df7',
        'random 5': 'b143f4d13f449a3d',
    };
    for (const shape of goldenShapes())
        assert.equal(goldenHash(shape, 'round'), expected[shape.name], shape.name);
});

test('round borders add no color but the border color and never clear a shape pixel', () => {
    for (const shape of goldenShapes())
        for (const position of ['outside', 'inside', 'center'] as const)
            for (const holes of [true, false])
                for (const width of GOLDEN_WIDTHS) {
                    const r = addShapeBorder(
                        shape.data,
                        shape.width,
                        shape.height,
                        opts({ width, position, holes })
                    );
                    const { left, top } = r.padding;
                    for (let y = 0; y < r.height; y++)
                        for (let x = 0; x < r.width; x++) {
                            const o = (y * r.width + x) * 4;
                            const px = [...r.pixels.subarray(o, o + 4)];
                            const sx = x - left;
                            const sy = y - top;
                            const inside =
                                sx >= 0 && sy >= 0 && sx < shape.width && sy < shape.height;
                            const i = (sy * shape.width + sx) * 4;
                            const before = inside
                                ? [...shape.data.subarray(i, i + 4)]
                                : [0, 0, 0, 0];
                            const label = `${shape.name} ${position} ${holes} ${width} ${x},${y}`;
                            if (px.join() === [...INK, 255].join()) continue;
                            assert.deepEqual(px, before, label);
                        }
                }
});

test('width 1 round matches square; width 2 round stays a closed, even band', () => {
    for (const shape of goldenShapes())
        for (const position of ['outside', 'inside', 'center'] as const)
            for (const holes of [true, false]) {
                const o = { width: 1, position, holes };
                const a = addShapeBorder(shape.data, shape.width, shape.height, opts(o));
                const b = addShapeBorder(
                    shape.data,
                    shape.width,
                    shape.height,
                    opts({ ...o, corners: 'square' })
                );
                assert.deepEqual(a, b, `${shape.name} ${position} ${holes}`);
            }
    const rows = ['######', '######', '######', '######', '######'];
    // Corners round to radius 4 outside and 2 inside; the shape is too small for the inside
    // and centered interiors to round.
    assert.deepEqual(border(rows, { width: 2 }).rows, [
        '..oooooo..',
        '.oooooooo.',
        'ooo####ooo',
        'oo######oo',
        'oo######oo',
        'oo######oo',
        'ooo####ooo',
        '.oooooooo.',
        '..oooooo..',
    ]);
    assert.deepEqual(border(rows, { width: 2, position: 'inside' }).rows, [
        'oooooo',
        'oooooo',
        'oo##oo',
        'oooooo',
        'oooooo',
    ]);
    assert.deepEqual(border(rows, { width: 2, position: 'center' }).rows, [
        '.oooooo.',
        'oooooooo',
        'oo####oo',
        'oo####oo',
        'oo####oo',
        'oooooooo',
        '.oooooo.',
    ]);
    // At width 2 the band has no gaps: no shape pixel keeps its color next to a transparent one,
    // even along a diagonal edge with a sharp tip, in any position.
    const diagonal = Array.from({ length: 12 }, (_, y) =>
        Array.from({ length: 12 }, (_, x) => (x + y < 12 && x > 0 && y > 0 ? '#' : '.')).join('')
    );
    for (const position of ['outside', 'inside', 'center'] as const) {
        const d = border(diagonal, { width: 2, position });
        d.rows.forEach((row, y) =>
            [...row].forEach((c, x) => {
                if (c !== '#') return;
                for (const [dx, dy] of [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1],
                ])
                    assert.notEqual(d.rows[y + dy]?.[x + dx] ?? '.', '.', `${position} ${x},${y}`);
            })
        );
    }
});

test('round corners leave short tabs, bridges and narrow slots alone', () => {
    const mask = (w: number, h: number, f: (x: number, y: number) => boolean) =>
        Array.from({ length: h }, (_, y) =>
            Array.from({ length: w }, (_, x) => (f(x, y) ? '#' : '.')).join('')
        );
    const fill = (rows: string[]) => rows.join('').split('#').length - 1;
    // An H: 6 px stems and an 8 px crossbar. Outside keeps every crossbar pixel.
    const h = mask(
        30,
        34,
        (x, y) =>
            y >= 2 && y < 32 && ((x >= 2 && x < 8) || (x >= 18 && x < 24) || (y >= 13 && y < 21))
    );
    const hr = border(h, { width: 4 });
    for (let y = 13; y < 21; y++)
        assert.equal(
            hr.rows[y + hr.padding.top].slice(8 + hr.padding.left, 18 + hr.padding.left),
            '#'.repeat(10),
            `H row ${y}`
        );
    // Two short 6×8 prongs 10 px apart on a body: each keeps a band beyond its tip, and the
    // 2 px slot left between their bands stays open.
    const prongs = mask(
        36,
        30,
        (x, y) =>
            (y >= 12 && y < 28 && x >= 2 && x < 34) ||
            (y >= 4 && y < 12 && ((x >= 8 && x < 14) || (x >= 24 && x < 30)))
    );
    const pr = border(prongs, { width: 4 });
    assert.equal(pr.padding.top, 0);
    const at = (x: number, y: number) => pr.rows[y + pr.padding.top][x + pr.padding.left];
    for (const x of [10, 11, 26, 27]) assert.equal(at(x, 0), 'o', `prong tip band at ${x}`);
    for (let y = 0; y < 8; y++) assert.equal(at(18, y) + at(19, y), '..', `slot row ${y}`);
    for (let y = 5; y < 12; y++) {
        assert.equal(at(9, y) + at(12, y), '##', `prong row ${y}`);
        assert.equal(at(25, y) + at(28, y), '##', `prong row ${y}`);
    }
    // An 8×6 tab on a body reaches too far beyond the rounded body to be a corner cut-off: its
    // middle keeps its color, and only its own corners round, with half the radius.
    const tab = mask(
        30,
        24,
        (x, y) => (y >= 6 && y < 22 && x >= 2 && x < 28) || (y >= 0 && y < 6 && x >= 11 && x < 19)
    );
    const tr = border(tab, { width: 4 });
    for (let y = 0; y < 6; y++)
        assert.equal(
            tr.rows[y + tr.padding.top].slice(13 + tr.padding.left, 17 + tr.padding.left),
            '####',
            `tab row ${y}`
        );
    // Deep tabs 0.8 to 1.1 of the width across and a full width deep keep their color, apart
    // from their own small corners.
    for (const [width, share] of [8, 12, 16, 32].flatMap((w) =>
        [0.8, 0.9, 1, 1.1].map((f) => [w, f])
    )) {
        const tw = Math.round(share * width);
        const x0 = 3 * width - Math.floor(tw / 2);
        const body = mask(
            6 * width,
            6 * width,
            (x, y) =>
                (y >= 2 * width && y < 6 * width - 2 && x >= 2 && x < 6 * width - 2) ||
                (y >= width && y < 2 * width && x >= x0 && x < x0 + tw)
        );
        const r = border(body, { width });
        let kept = 0;
        for (let y = width; y < 2 * width; y++)
            for (let x = x0; x < x0 + tw; x++)
                if (r.rows[y + r.padding.top][x + r.padding.left] === '#') kept++;
        assert.ok(
            kept >= 0.85 * tw * width,
            `tab ${share} at width ${width}: ${kept} of ${tw * width}`
        );
    }
    // A dumbbell: a 16×12 bar between two blocks keeps every pixel at width 8.
    const bell = mask(
        64,
        32,
        (x, y) =>
            (y >= 2 && y < 30 && ((x >= 2 && x < 24) || (x >= 40 && x < 62))) ||
            (x >= 24 && x < 40 && y >= 10 && y < 22)
    );
    const br = border(bell, { width: 8 });
    for (let y = 10; y < 22; y++)
        assert.equal(
            br.rows[y + br.padding.top].slice(24 + br.padding.left, 40 + br.padding.left),
            '#'.repeat(16),
            `bar row ${y}`
        );
    // Outside only recolors the 8 block corners' cut-offs: the cells of the corner's 8×8 box
    // outside a radius-8 arc, 16 each.
    let cut = 0;
    for (let a = 1; a <= 8; a++) for (let b = 1; b <= 8; b++) if (a * a + b * b > lim(8)) cut++;
    assert.equal(cut, 16);
    assert.equal(fill(br.rows), fill(bell) - 8 * cut);
});

test('round progress only goes up and ends at 1', () => {
    const rows = Array.from({ length: 40 }, (_, y) =>
        Array.from({ length: 40 }, (_, x) =>
            (x + y) % 11 < 6 && x > 2 && y > 2 && x < 37 && y < 37 ? '#' : '.'
        ).join('')
    );
    const { data, width, height } = image(rows);
    for (const position of ['outside', 'inside', 'center'] as const) {
        const seen: number[] = [];
        addShapeBorder(data, width, height, opts({ width: 8, position }), (f) => seen.push(f));
        assert.ok(seen.length > 3, position);
        seen.forEach((f, k) => {
            assert.ok(f >= 0 && f <= 1, `${position} ${f}`);
            if (k > 0) assert.ok(f >= seen[k - 1], `${position} ${seen[k - 1]} -> ${f}`);
        });
        assert.equal(seen.at(-1), 1, position);
    }
});

test('round corners round sharp corners from about 70° up from width 8', () => {
    for (const angle of [70, 75, 80]) {
        const s = Math.sin((angle * Math.PI) / 360);
        const t = Math.tan((angle * Math.PI) / 360);
        // A house: a triangle with its apex at (cx, 2) on a wide base.
        const size = 220;
        const cx = 110;
        const rows = Array.from({ length: size }, (_, y) =>
            Array.from({ length: size }, (_, x) =>
                y >= 2 && y < size - 2 && Math.abs(x - cx) <= (y + 0.5 - 2) * t ? '#' : '.'
            ).join('')
        );
        for (const width of [8, 16, 32])
            for (const position of ['outside', 'inside', 'center'] as const) {
                const label = `${angle}° ${position} ${width}`;
                const r = border(rows, { width, position });
                const inner =
                    position === 'inside'
                        ? width
                        : position === 'center'
                          ? Math.floor(width / 2)
                          : 0;
                const at = (y: number) => r.rows[y + r.padding.top][cx + r.padding.left];
                // Along the axis, a sharp inner contour would start inner / sin(α/2) below the
                // apex; the rounded one starts (inner + width) / sin(α/2) − width below it.
                const sharp = inner / s;
                const rounded = (inner + width) / s - width;
                assert.equal(at(2 + Math.round((sharp + rounded) / 2)), 'o', label);
                assert.equal(at(2 + Math.ceil(rounded) + 2), '#', label);
                // With an outside part the outer contour rounds too: it stays closer to the
                // apex than the outside part.
                if (position !== 'inside') assert.ok(r.padding.top < width - inner, label);
            }
    }
});
