/**
 * Quantize benchmark: wall time of each color reduction step the Apply button runs, in JavaScript
 * and with the experimental WebAssembly kernels, split into stages by the step's progress marks.
 *
 *     npm run benchmark:quantize [-- --runs 5 --only kmeans --image photo]
 *
 * The WebAssembly column includes instantiating the module (reported once, separately) and every
 * copy into and out of WebAssembly memory. Each case asserts that both backends give the same
 * pixels, so a timing is only reported for identical output.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

import jpeg from 'jpeg-js';

import {
    enforcePaletteSizeAsync,
    kmeansImageData,
    mapImageToPalette,
    medianCutImageData,
    octreeImageData,
    wuImageData,
    type AlgoOptions,
} from '../../src/lib/algorithms.ts';
import { WasmColorPasses, type ColorPassWasm } from '../../src/lib/colorPassesWasm.ts';
import { rgbaDigest } from '../helpers/deditherFixtures.ts';
import { QUANTIZE_PALETTES } from '../helpers/quantizeFixtures.ts';
import {
    largeIssueFixturePath,
    logoFixturePath,
    readPngFixture,
    testAssetsRoot,
} from '../imageFixtures.ts';

const args = process.argv.slice(2);
const flag = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
};
const RUNS = Number(flag('runs') ?? 3);
const ONLY = flag('only');
const IMAGE = flag('image');

const pkg = resolve(fileURLToPath(new URL('../..', import.meta.url)), 'src/wasm/pkg');
const gluePath = resolve(pkg, 'kromacut_wasm.js');
const binaryPath = resolve(pkg, 'kromacut_wasm_bg.wasm');
if (!existsSync(gluePath) || !existsSync(binaryPath)) {
    console.error('src/wasm/pkg is not built; run npm run build:wasm first.');
    process.exit(1);
}

interface Fixture {
    name: string;
    width: number;
    height: number;
    rgba: Uint8ClampedArray;
}

/** A smooth, noisy, photo-like image: many distinct colors, like a camera photo. */
function photoFixture(width: number, height: number, noise: number): Fixture {
    let state = 0x9e3779b9;
    const random = () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const u = x / width;
            const v = y / height;
            const i = (y * width + x) * 4;
            rgba[i] = 128 + 100 * Math.sin(u * 7 + v * 3) + (random() - 0.5) * noise;
            rgba[i + 1] = 128 + 90 * Math.sin(v * 5 - u * 2 + 1) + (random() - 0.5) * noise;
            rgba[i + 2] = 128 + 110 * Math.cos(u * 4 * v + 2) + (random() - 0.5) * noise;
            rgba[i + 3] = 255;
        }
    }
    const colors = new Set<number>();
    for (let i = 0; i < rgba.length; i += 4)
        colors.add((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
    const name = `photo ${width}×${height} (${Math.round(colors.size / 1000)}k colors)`;
    return { name, width, height, rgba };
}

function png(name: string, path: string): Fixture {
    const image = readPngFixture(path);
    return {
        name,
        width: image.width,
        height: image.height,
        rgba: new Uint8ClampedArray(image.rgba),
    };
}

/**
 * A flat top (a plain backdrop) over a bottom with a different color in every pixel: the colors
 * show up only after a third of the image, and there are more than any WebAssembly step takes.
 */
function flatThenDistinct(width: number, height: number): Fixture {
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    const flat = Math.floor(height / 3) * width;
    for (let p = flat; p < width * height; p++) {
        const key = Math.imul(p - flat, 0x9e3779b1) & 0xffffff;
        rgba[p * 4] = key >> 16;
        rgba[p * 4 + 1] = (key >> 8) & 0xff;
        rgba[p * 4 + 2] = key & 0xff;
    }
    return { name: `flat top, distinct bottom ${width}×${height}`, width, height, rgba };
}

/** `photoFixture` under a flat top third, like a product photo on a plain backdrop. */
function flatThenPhoto(width: number, height: number): Fixture {
    const fixture = photoFixture(width, height, 24);
    fixture.rgba.fill(255, 0, Math.floor(height / 3) * width * 4);
    fixture.name = `flat top, photo bottom ${width}×${height}`;
    return fixture;
}

/**
 * Colors between long transparent runs: a quarter of transparency, then a million colors, then
 * transparency to the end, so the colors seen so far say little about the rest.
 */
function colorsBetweenTransparency(): Fixture {
    const width = 4096;
    const height = 4096;
    const chunk = 1 << 18;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const put = (p: number, key: number) => {
        rgba[p * 4] = key >> 16;
        rgba[p * 4 + 1] = (key >> 8) & 0xff;
        rgba[p * 4 + 2] = key & 0xff;
        rgba[p * 4 + 3] = 255;
    };
    let p = 15 * chunk;
    let next = 0;
    for (const end = p + 2 * chunk; p < end; p++) put(p, next++);
    for (let i = 0, end = p + 12 * chunk; p < end; p++, i++) put(p, next + (i % 30_000));
    next += 30_000;
    for (const end = p + 2 * chunk; p < end; p++) put(p, next++);
    return { name: `colors between transparency ${width}×${height}`, width, height, rgba };
}

/**
 * `head` distinct colors, then `colors` others in a scrambled order over the rest of the image,
 * with `margin` transparent pixels starting each row: past the WebAssembly histogram's limit, the
 * kernel holds none of the colors that fill most of the image.
 */
function colorsAfterDistinct(head: number, colors: number, margin: number): Fixture {
    const width = 4096;
    const height = 4096;
    const rgba = new Uint8ClampedArray(width * height * 4);
    let state = 12345;
    let opaque = 0;
    for (let p = 0; p < width * height; p++) {
        if (p % width < margin) continue;
        let key = opaque++;
        if (key >= head) {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            key = 0x800000 + (state % colors);
        }
        rgba[p * 4] = key >> 16;
        rgba[p * 4 + 1] = (key >> 8) & 0xff;
        rgba[p * 4 + 2] = key & 0xff;
        rgba[p * 4 + 3] = 255;
    }
    const name = `${head} colors then ${colors} others${margin ? ', margins' : ''} ${width}×${height}`;
    return { name, width, height, rgba };
}

/** A real 11-megapixel camera photo (JPEG). */
function cameraPhoto(): Fixture {
    const image = jpeg.decode(readFileSync(largeIssueFixturePath), { useTArray: true });
    const rgba = new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.length);
    const colors = new Set<number>();
    for (let i = 0; i < rgba.length; i += 4)
        colors.add((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
    const name = `camera ${image.width}×${image.height} (${Math.round(colors.size / 1000)}k colors)`;
    return { name, width: image.width, height: image.height, rgba };
}

/**
 * Each image with the label `--image` matches, built only when it runs. The 16-megapixel noisy
 * photo, with more colors than any WebAssembly step takes, runs only when asked for by name.
 */
const images: { label: string; build: () => Fixture; onRequest?: boolean }[] = [
    { label: 'logo', build: () => png('logo 1024×1024', logoFixturePath) },
    {
        label: 'rocco',
        build: () => png('rocco 1000×835', resolve(testAssetsRoot, 'rocco__source.png')),
    },
    { label: 'photo 465k', build: () => photoFixture(1024, 768, 6) },
    { label: 'photo 642k', build: () => photoFixture(1024, 768, 24) },
    { label: 'photo 1719k', build: () => photoFixture(2048, 1536, 24) },
    { label: 'camera', build: cameraPhoto },
    { label: 'huge', build: () => photoFixture(4096, 4096, 24), onRequest: true },
    { label: 'split distinct', build: () => flatThenDistinct(2048, 1600), onRequest: true },
    { label: 'split photo', build: () => flatThenPhoto(4096, 4096), onRequest: true },
    { label: 'split transparent', build: colorsBetweenTransparency, onRequest: true },
    { label: 'repeat 1k', build: () => colorsAfterDistinct(1 << 19, 1024, 0), onRequest: true },
    {
        label: 'repeat 100k margins',
        build: () => colorsAfterDistinct(1 << 19, 100_000, 640),
        onRequest: true,
    },
    { label: 'repeat late', build: () => colorsAfterDistinct(3 << 19, 1024, 0), onRequest: true },
];
const fixtures: Fixture[] = images
    .filter(({ label, onRequest }) => (IMAGE ? label.includes(IMAGE) : !onRequest))
    .map(({ build }) => build());

type Run = (data: ImageData, opts: AlgoOptions) => Promise<unknown>;

/**
 * Each step with the progress marks that end its stages. `prepare` runs once per image, untimed,
 * to give the step the input it gets in the app.
 */
const steps: {
    name: string;
    marks: [string, number][];
    run: Run;
    prepare?: (data: ImageData) => Promise<unknown>;
}[] = [
    {
        name: 'kmeans w64',
        marks: [
            ['count', 0.2],
            ['choose', 0.5],
            ['recolor', 0.7],
            ['merge', 1],
        ],
        run: (d, o) => kmeansImageData(d, 64, o),
    },
    {
        name: 'kmeans w256',
        marks: [
            ['count', 0.2],
            ['choose', 0.5],
            ['recolor', 0.7],
            ['merge', 1],
        ],
        run: (d, o) => kmeansImageData(d, 256, o),
    },
    {
        name: 'wu w64',
        marks: [
            ['count', 0.2],
            ['choose', 0.5],
            ['recolor', 0.7],
            ['merge', 1],
        ],
        run: (d, o) => wuImageData(d, 64, o),
    },
    {
        name: 'median-cut w128',
        marks: [
            ['count', 0.2],
            ['choose', 0.4],
            ['recolor', 0.7],
            ['merge', 1],
        ],
        run: (d, o) => medianCutImageData(d, 128, o),
    },
    {
        name: 'octree w64',
        marks: [
            ['count', 0.2],
            ['choose', 0.5],
            ['recolor', 0.7],
            ['merge', 1],
        ],
        run: (d, o) => octreeImageData(d, 64, o),
    },
    {
        name: 'auto 8 (after kmeans w64)',
        marks: [
            ['count', 0.3],
            ['merge', 0.6],
            ['recolor', 1],
        ],
        prepare: (d) => kmeansImageData(d, 64),
        run: (d, o) => enforcePaletteSizeAsync(d, 8, o.onProgress, o),
    },
    {
        name: 'map p30',
        marks: [
            ['count', 0.4],
            ['choose', 0.6],
            ['recolor', 1],
        ],
        run: (d, o) => mapImageToPalette(d, QUANTIZE_PALETTES.p30, o),
    },
];

const initStart = performance.now();
const glue = await import(pathToFileURL(gluePath).href);
const { memory } = glue.initSync({ module: readFileSync(binaryPath) });
const initMs = performance.now() - initStart;
// An earlier build has no KMeans or MedianCut; its quantizers never ask for them.
const kernels: ColorPassWasm = {
    memory,
    ColorHistogram: glue.ColorHistogram,
    ColorLookup: glue.ColorLookup,
    KMeans: glue.KMeans,
    MedianCut: glue.MedianCut,
};

const prepared = new Map<string, Uint8ClampedArray>();

async function inputOf(fixture: Fixture, step: (typeof steps)[number]) {
    if (!step.prepare) return fixture.rgba;
    const key = `${fixture.name} ${step.name}`;
    let rgba = prepared.get(key);
    if (!rgba) {
        rgba = new Uint8ClampedArray(fixture.rgba);
        const { width, height } = fixture;
        await step.prepare({ data: rgba, width, height } as ImageData);
        prepared.set(key, rgba);
    }
    return rgba;
}

async function timeOnce(fixture: Fixture, step: (typeof steps)[number], wasm: boolean) {
    const data = {
        data: new Uint8ClampedArray(await inputOf(fixture, step)),
        width: fixture.width,
        height: fixture.height,
    } as ImageData;
    const marks = step.marks.map(() => NaN);
    let markIndex = 0;
    const started = performance.now();
    const onProgress = (f: number) => {
        while (markIndex < marks.length && f >= step.marks[markIndex][1] - 1e-9) {
            marks[markIndex++] = performance.now() - started;
        }
    };
    const passes = wasm ? new WasmColorPasses(kernels, (r) => assert.fail(r)) : undefined;
    await step.run(data, { onProgress, wasm: passes });
    const total = performance.now() - started;
    // Stages that report no final mark end with the step.
    for (let i = 0; i < marks.length; i++) if (Number.isNaN(marks[i])) marks[i] = total;
    const stages = marks.map((m, i) => m - (i ? marks[i - 1] : 0));
    return { total, stages, digest: rgbaDigest(data.data) };
}

const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};
const ms = (v: number) => (v < 10 ? v.toFixed(1) : v.toFixed(0));

console.log(`node ${process.version}; median of ${RUNS} runs after a warm-up; times in ms`);
console.log(
    `WebAssembly: ${(statSync(binaryPath).size / 1024).toFixed(1)} KiB binary, instantiated in ${ms(initMs)} ms`
);
console.log('');
console.log('| image | step | JS total | WASM total | speedup | JS stages | WASM stages |');
console.log('| --- | --- | ---: | ---: | ---: | --- | --- |');
for (const fixture of fixtures) {
    for (const step of steps) {
        if (ONLY && !step.name.includes(ONLY)) continue;
        const results = {
            js: [] as Awaited<ReturnType<typeof timeOnce>>[],
            wasm: [] as Awaited<ReturnType<typeof timeOnce>>[],
        };
        // Warm up both paths, then alternate so drift hits both equally.
        await timeOnce(fixture, step, false);
        await timeOnce(fixture, step, true);
        for (let r = 0; r < RUNS; r++) {
            results.js.push(await timeOnce(fixture, step, false));
            results.wasm.push(await timeOnce(fixture, step, true));
        }
        assert.equal(results.wasm[0].digest, results.js[0].digest, `${fixture.name} ${step.name}`);
        const summarize = (rs: typeof results.js) => ({
            total: median(rs.map((r) => r.total)),
            stages: step.marks
                .map(([name], i) => `${name} ${ms(median(rs.map((r) => r.stages[i])))}`)
                .join(' · '),
        });
        const js = summarize(results.js);
        const wasm = summarize(results.wasm);
        console.log(
            `| ${fixture.name} | ${step.name} | ${ms(js.total)} | ${ms(wasm.total)} | ${(js.total / wasm.total).toFixed(2)}× | ${js.stages} | ${wasm.stages} |`
        );
    }
}
