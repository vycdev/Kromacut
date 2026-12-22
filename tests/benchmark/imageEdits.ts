/**
 * Image edit benchmark: wall time of the 2D edits and checks that read every pixel, on a reduced
 * 11-megapixel photo, a cutout of it, and images that are hard on one step or another. Edits with
 * a WebAssembly kernel run both ways, copies included, and must give the same pixels.
 *
 *     npm run benchmark:image-edits [-- --runs 5 --only clean --image noise]
 *
 * It also runs in a worktree of an earlier revision, to compare with it.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import jpeg from 'jpeg-js';

import { applyAdjustments } from '../../src/lib/applyAdjustments.ts';
import { kmeansImageData } from '../../src/lib/algorithms.ts';
import { createDeditherRun } from '../../src/lib/dedither.ts';
import { createWasmDeditherRun } from '../../src/lib/deditherWasm.ts';
import { cleanEdges } from '../../src/lib/edgeClean.ts';
import { mergeColorStats } from '../../src/lib/mergeSmallColors.ts';
import { mergeNarrowRegionsForPrint } from '../../src/lib/narrowRegionMerge.ts';
import { simulatePrintableFeatures } from '../../src/lib/printableFeatures.ts';
import { resampleImage } from '../../src/lib/resample.ts';
import { roundEdges } from '../../src/lib/roundEdges.ts';
import { addShapeBorder } from '../../src/lib/shapeBorder.ts';
import { largeIssueFixturePath } from '../imageFixtures.ts';

const args = process.argv.slice(2);
const flag = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
};
const RUNS = Number(flag('runs') ?? 3);
const ONLY = flag('only') ?? '';
const IMAGE = flag('image') ?? '';

// Node has no ImageData; `applyAdjustments` returns one.
globalThis.ImageData ??= class {
    data: Uint8ClampedArray;
    width: number;
    height: number;
    constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data;
        this.width = width;
        this.height = height;
    }
} as unknown as typeof ImageData;

const root = fileURLToPath(new URL('../..', import.meta.url));
const binaryPath = resolve(root, 'src/wasm/pkg/kromacut_wasm_bg.wasm');
const glueUrl = pathToFileURL(resolve(root, 'src/wasm/pkg/kromacut_wasm.js')).href;
const kernels = existsSync(binaryPath) ? await import(glueUrl) : null;
if (!kernels) console.log('src/wasm/pkg is not built; run npm run build:wasm for WebAssembly.\n');
const wasm = kernels && {
    ...kernels,
    memory: kernels.initSync({ module: readFileSync(binaryPath) }).memory,
};
const edgeCleanPath = resolve(root, 'src/lib/edgeCleanWasm.ts');
const edgeClean: typeof import('../../src/lib/edgeCleanWasm.ts') | null =
    wasm?.EdgeClean && existsSync(edgeCleanPath)
        ? await import(pathToFileURL(edgeCleanPath).href)
        : null;

const {
    width,
    height,
    data: photo,
} = jpeg.decode(readFileSync(largeIssueFixturePath), {
    useTArray: true,
    formatAsRGBA: true,
});

let state = 68;
const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
};

async function reduced(colors: number) {
    const data = new Uint8ClampedArray(photo);
    await kmeansImageData({ data, width, height } as ImageData, colors, {});
    return data;
}

function paint(rgba: (x: number, y: number) => readonly [number, number, number, number]) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.set(rgba(x, y), (y * width + x) * 4);
    }
    return data;
}

const RED = [210, 40, 40, 255] as const;
const CLEAR = [0, 0, 0, 0] as const;
const grey = (v: number) => [v, v, v, 255] as const;

const images: { name: string; build: () => Uint8ClampedArray | Promise<Uint8ClampedArray> }[] = [
    { name: 'photo, 16 colors', build: () => reduced(16) },
    { name: 'photo, 64 colors', build: () => reduced(64) },
    {
        name: 'cutout',
        build: async () => {
            const data = await reduced(16);
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const wave = Math.sin(x / 170) * Math.cos(y / 130);
                    if (wave + 0.3 * Math.sin((x + y) / 31) < 0)
                        data.fill(0, (y * width + x) * 4, (y * width + x + 1) * 4);
                }
            }
            return data;
        },
    },
    { name: 'flat', build: () => paint(() => RED) },
    { name: 'checkerboard', build: () => paint((x, y) => ((x + y) % 2 ? RED : CLEAR)) },
    { name: 'noise, 256 greys', build: () => paint(() => grey(Math.floor(random() * 256))) },
    { name: 'noise, half clear', build: () => paint(() => (random() < 0.5 ? RED : CLEAR)) },
    {
        // Tiny hollow shapes: at 10 px, Round edges fills pixels here with no shape color nearby.
        name: 'rings',
        build: () =>
            paint((x, y) => {
                const [u, v] = [x % 9, y % 23];
                const ring = v < 6 && u < 3 && (u === 1) === (v === 0 || v === 5);
                return ring ? RED : CLEAR;
            }),
    },
    { name: 'stripes', build: () => paint((x) => (x % 14 < 7 ? RED : CLEAR)) },
    {
        // Colors one apart in a simple multiplicative hash, which would share a table's slots.
        name: 'colliding colors',
        build: () =>
            paint((x, y) => {
                const p = y * width + x;
                const key = 10946 * (p < 256 ? p : p % 2 ? 186 : 252);
                return [key >> 16, (key >> 8) & 255, key & 255, 255];
            }),
    },
    {
        // Blocks of every color with a noisy pixel between them: many different cross-sections.
        name: 'blocks, 256 colors',
        build: () =>
            paint((x, y) =>
                x % 5 === 4 || y % 5 === 4
                    ? grey(Math.floor(random() * 256))
                    : grey((Math.floor(x / 5) * 7 + Math.floor(y / 5) * 31) % 256)
            ),
    },
];

type Edit = (data: Uint8ClampedArray) => unknown;
const image = (data: Uint8ClampedArray) => ({ data, width, height }) as ImageData;
const narrow = { printWidthMm: 200, lineWidthMm: 0.42, rule: 'nearest' as const };
const dedither =
    (create: () => typeof createDeditherRun): Edit =>
    (data) => {
        const run = create()(data, width, height, { weight: 4, passes: 1 });
        while (!run.step(64));
    };

const edits: { name: string; js: Edit; wasm?: Edit }[] = [
    {
        name: 'clean edges',
        js: (d) => cleanEdges(d, width, height),
        wasm: edgeClean ? (d) => edgeClean.wasmCleanEdges(wasm, d, width, height) : undefined,
    },
    {
        name: 'merge small colors, statistics',
        js: (d) => mergeColorStats(d, width, height, true),
        wasm: edgeClean
            ? (d) => edgeClean.wasmMergeColorStats(wasm, d, width, height, true)
            : undefined,
    },
    {
        name: 'dedither, 1 pass',
        js: dedither(() => createDeditherRun),
        wasm: wasm
            ? dedither(
                  () => (data, w, h, settings) => createWasmDeditherRun(wasm, data, w, h, settings)
              )
            : undefined,
    },
    {
        name: 'merge narrow regions',
        js: (d) => mergeNarrowRegionsForPrint(width, height, d, narrow),
    },
    {
        name: 'printable detail',
        js: (data) =>
            simulatePrintableFeatures({
                width,
                height,
                data,
                pixelSizeMm: 0.05,
                lineWidthMm: 0.42,
                omitAtRiskPixels: true,
            }),
    },
    { name: 'round edges, 10 px', js: (d) => roundEdges(d, width, height, { radius: 10 }) },
    { name: 'round edges, 32 px', js: (d) => roundEdges(d, width, height, { radius: 32 }) },
    {
        name: 'border, 8 px',
        js: (d) =>
            addShapeBorder(d, width, height, {
                width: 8,
                position: 'outside',
                corners: 'round',
                holes: true,
                color: [0, 0, 0],
            }),
    },
    { name: 'saturation', js: (d) => applyAdjustments(image(d), { saturation: 20 }) },
    {
        name: 'resize 50%, smooth',
        js: (d) => resampleImage(image(d), width >> 1, height >> 1, 'smooth'),
    },
    {
        name: 'resize 50%, sharp',
        js: (d) => resampleImage(image(d), width >> 1, height >> 1, 'sharp'),
    },
];

async function time(edit: Edit, source: Uint8ClampedArray) {
    const data = source.slice();
    const started = performance.now();
    const result = await edit(data);
    return { ms: performance.now() - started, data, result };
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];
console.log(
    `node ${process.version}; ${width}×${height}; median of ${RUNS} after a warm-up, in ms\n`
);
console.log('| image | edit | JavaScript | WebAssembly |');
console.log('| --- | --- | ---: | ---: |');
for (const { name, build } of images.filter((i) => i.name.includes(IMAGE))) {
    const source = await build();
    for (const edit of edits.filter((e) => e.name.includes(ONLY))) {
        const js: number[] = [];
        const accelerated: number[] = [];
        for (let run = 0; run <= RUNS; run++) {
            const reference = await time(edit.js, source);
            if (run > 0) js.push(reference.ms);
            if (!edit.wasm) continue;
            const other = await time(edit.wasm, source);
            if (run > 0) accelerated.push(other.ms);
            assert.ok(Buffer.from(other.data).equals(Buffer.from(reference.data)), edit.name);
            assert.deepEqual(other.result, reference.result, edit.name);
        }
        const cell = accelerated.length ? median(accelerated).toFixed(0) : '';
        console.log(`| ${name} | ${edit.name} | ${median(js).toFixed(0)} | ${cell} |`);
    }
}
if (wasm) console.log(`\nWebAssembly memory: ${wasm.memory.buffer.byteLength / 2 ** 20} MiB`);
