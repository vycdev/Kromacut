/**
 * A built picture shows what the build prints. Every mode is checked against the real model: its
 * part meshes are looked at from the viewing side and must show the picture's pixels.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { opaqueSwatches } from '../cli/inputs.ts';
import { renderBuiltPicture, summarizeBuiltPicture } from '../src/lib/builtPicture.ts';
import { requestBuiltPicture } from '../src/lib/builtPictureClient.ts';
import {
    DEFAULT_HEADLESS_AUTO_PAINT,
    DEFAULT_HEADLESS_PRINT_SETTINGS,
    manualBuildState,
    manualColorStack,
    modelBuildSettingsFromState,
    planAutoPaintBuild,
    type HeadlessAutoPaintSettings,
} from '../src/lib/headlessBuild.ts';
import {
    buildModelParts,
    opaqueBounds,
    type ModelBuildImage,
    type ModelBuildSettings,
} from '../src/lib/modelBuild.ts';
import type { WorkerPort } from '../src/lib/workerClient.ts';
import { makeFilament } from './helpers/appearanceFixtures.ts';

const print = DEFAULT_HEADLESS_PRINT_SETTINGS;
const filaments = [
    makeFilament('black', '#111111', 0.4),
    makeFilament('blue', '#2040c0', 1.1),
    makeFilament('red', '#c03020', 0.9),
    makeFilament('white', '#f4f4f0', 1.6),
];

/** Off-center blocks of six colors with clear margins and a clear hole; not symmetric. */
function blocks(): ModelBuildImage {
    const width = 26;
    const height = 19;
    const data = new Uint8ClampedArray(width * height * 4);
    const colors = [
        [20, 22, 30],
        [40, 70, 190],
        [180, 60, 40],
        [235, 235, 230],
        [130, 130, 135],
        [220, 180, 90],
    ];
    for (let y = 2; y < height - 1; y++) {
        for (let x = 1; x < width - 3; x++) {
            if (x > 17 && y > 12) continue;
            const color = colors[(Math.floor(x / 6) + (y > 8 ? 2 : 0)) % colors.length];
            data.set([...color, 255], (y * width + x) * 4);
        }
    }
    return { data, width, height };
}

/** The image pixels the model's meshes show from above, or from below for a face-down slab. */
async function viewModel(image: ModelBuildImage, settings: ModelBuildSettings) {
    const bounds = opaqueBounds(image);
    const { minX, minY, boxW, boxH } = bounds;
    const noYield = { onYield: async () => {} };
    const built = await buildModelParts(image, bounds, settings, {
        yieldFrame: async () => {},
        meshYield: noYield,
        exportYield: noYield,
    });
    assert.ok(built);
    const fromBelow = !!settings.flatPaint && !settings.flatPaintFaceUp;
    const parts = built.parts.filter((part) => !part.material.transparent);
    let left = Infinity;
    let bottom = Infinity;
    for (const { positions } of parts) {
        for (let i = 0; i < positions.length; i += 3) {
            left = Math.min(left, positions[i]);
            bottom = Math.min(bottom, positions[i + 1]);
        }
    }
    const picture = new Uint8ClampedArray(image.data.length);
    const depth = new Float64Array(boxW * boxH).fill(-Infinity);
    for (const { positions, indices, material } of parts) {
        const color = Number.parseInt(material.color.replace('#', ''), 16);
        for (let t = 0; t < indices.length; t += 3) {
            const [a, b, c] = [0, 1, 2].map((corner) => {
                const v = indices[t + corner] * 3;
                return [
                    (positions[v] - left) / settings.pixelSize,
                    (positions[v + 1] - bottom) / settings.pixelSize,
                    positions[v + 2],
                ];
            });
            const side = (p: number[], q: number[], x: number, y: number) =>
                (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
            // Only level faces show from above; a cap can hold triangles without area.
            if (a[2] !== b[2] || a[2] !== c[2]) continue;
            if (Math.abs(side(a, b, c[0], c[1])) < 1e-3) continue;
            const near = fromBelow ? -a[2] : a[2];
            for (let y = 0; y < boxH; y++) {
                for (let x = 0; x < boxW; x++) {
                    // Loose edges, so two triangles cover a center on the line they share.
                    const sides = [
                        side(a, b, x + 0.5, y + 0.5),
                        side(b, c, x + 0.5, y + 0.5),
                        side(c, a, x + 0.5, y + 0.5),
                    ];
                    const inside =
                        sides.every((value) => value >= -1e-6) ||
                        sides.every((value) => value <= 1e-6);
                    if (!inside) continue;
                    const column = fromBelow ? boxW - 1 - x : x;
                    const row = boxH - 1 - y;
                    if (near <= depth[row * boxW + column]) continue;
                    depth[row * boxW + column] = near;
                    picture.set(
                        [color >> 16, (color >> 8) & 0xff, color & 0xff, 255],
                        ((minY + row) * image.width + minX + column) * 4
                    );
                }
            }
        }
    }
    return picture;
}

async function assertShowsModel(image: ModelBuildImage, settings: ModelBuildSettings) {
    const picture = await renderBuiltPicture(image, settings);
    assert.deepEqual([picture.width, picture.height], [image.width, image.height]);
    assert.deepEqual([...picture.data], [...(await viewModel(image, settings))]);
    return picture;
}

test('a manual build shows each color, or the one its layer order leaves on top', async () => {
    const image = blocks();
    const filtered = opaqueSwatches(image);
    const state = manualBuildState(filtered, print, manualColorStack(filtered, print));
    const picture = await assertShowsModel(image, modelBuildSettingsFromState(state));
    assert.deepEqual(picture.data, image.data);
});

const separated = { preserveSeparation: true, separationMaxDeltaE: 40 };
const cases: [string, Partial<HeadlessAutoPaintSettings>][] = [
    ['brightness mapping', {}],
    ['enhanced color matching', { enhancedColorMatch: true }],
    ['Keep shading', { enhancedColorMatch: true, keepShading: true }],
    ['separated colors', { ...separated, enhancedColorMatch: true }],
    ['height dithering', { enhancedColorMatch: true, heightDithering: true }],
    ['a base layer and a filler', { baseFilamentId: 'white', fillerFilamentId: 'black' }],
    ['Flat Paint face-down', { enhancedColorMatch: true, flatPaint: true }],
    ['Flat Paint face-up', { flatPaint: true, flatPaintFaceUp: true }],
    ['per-region stacks', { regionStacks: true, regionStacksMaxFilaments: 4 }],
    ['per-region Flat Paint', { regionStacks: true, flatPaint: true }],
    ['Multi-head', { multiHeadMode: true, multiHeadCount: 4, multiHeadColorMode: 'color' }],
];

for (const [name, autoPaint] of cases) {
    test(`the picture matches the model with ${name}`, async () => {
        const image = blocks();
        const plan = planAutoPaintBuild({
            image,
            filtered: opaqueSwatches(image),
            filaments,
            print,
            autoPaint: {
                ...DEFAULT_HEADLESS_AUTO_PAINT,
                enhancedColorMatch: false,
                keepShading: false,
                optimizerSeed: 7,
                ...autoPaint,
            },
        });
        assert.equal(!!plan.regionStackPlan, !!autoPaint.regionStacks);
        assert.equal(!!plan.multiHeadPlan, !!autoPaint.multiHeadMode);
        const settings = modelBuildSettingsFromState(plan.state);
        await assertShowsModel(plan.simulation, settings);
    });
}

const solid = (pixels: number[][], width = pixels.length): ModelBuildImage => ({
    data: Uint8ClampedArray.from(pixels.flat()),
    width,
    height: pixels.length / width,
});
const BLACK = [0, 0, 0, 255];
const WHITE = [255, 255, 255, 255];
const GRAY = [188, 188, 188, 255];
const CLEAR = [0, 0, 0, 0];

test('a summary averages dithered colors as light and counts what does not print', () => {
    // Half black and half white light is about sRGB 188.
    const image = solid([GRAY, GRAY, BLACK, BLACK, BLACK, CLEAR]);
    const picture = solid([BLACK, WHITE, BLACK, BLACK, CLEAR, CLEAR]);
    const summary = summarizeBuiltPicture(image, picture);
    assert.equal(summary.colorCount, 2);
    const [black, gray] = summary.colors;
    assert.deepEqual([black.targetHex, black.builtHex, black.deltaE], ['#000000', '#000000', 0]);
    assert.equal(black.share, 0.6);
    assert.ok(Math.abs(black.unprintedShare - 1 / 3) < 1e-12);
    assert.deepEqual([gray.targetHex, gray.builtHex], ['#bcbcbc', '#bcbcbc']);
    assert.ok(gray.deltaE! < 0.5);
    assert.ok(Math.abs(summary.unprintedShare - 0.2) < 1e-12);
    assert.ok(Math.abs(summary.averageDeltaE! - gray.deltaE! / 2) < 1e-12);
    assert.equal(summary.p95DeltaE, gray.deltaE);
});

test('a summary of a build that prints nothing has no difference to report', () => {
    const image = solid([BLACK, WHITE]);
    const summary = summarizeBuiltPicture(image, solid([CLEAR, CLEAR]), { maxColors: 1 });
    assert.equal(summary.averageDeltaE, null);
    assert.equal(summary.p95DeltaE, null);
    assert.equal(summary.unprintedShare, 1);
    assert.equal(summary.colorCount, 2);
    assert.equal(summary.colors.length, 1);
    assert.equal(summary.colors[0].builtHex, null);
    assert.throws(() => summarizeBuiltPicture(image, solid([CLEAR])), /differ in size/);
});

test('the worker request is plain data, and its failures reject', async () => {
    const image = blocks();
    const filtered = opaqueSwatches(image);
    const plan = planAutoPaintBuild({
        image,
        filtered,
        filaments,
        print,
        autoPaint: { ...DEFAULT_HEADLESS_AUTO_PAINT, optimizerSeed: 7, fillerFilamentId: 'black' },
    });
    const settings = modelBuildSettingsFromState(plan.state);
    settings.filler ??= {
        filamentId: 'black',
        name: 'Black',
        hex: '#111111',
        hiddenLayers: () => 0,
    };
    const answer = (response: object) => (): WorkerPort => {
        const port: WorkerPort = {
            onmessage: null,
            onerror: null,
            onmessageerror: null,
            postMessage(message) {
                const { id } = structuredClone(message) as { id: number };
                port.onmessage?.({ data: { id, ...response } } as MessageEvent);
            },
            terminate() {},
        };
        return port;
    };
    const job = { image, settings, reference: image };
    const result = { picture: image, summary: summarizeBuiltPicture(image, image) };
    assert.deepEqual(await requestBuiltPicture(job, { createWorker: answer({ result }) }), result);
    await assert.rejects(
        requestBuiltPicture(job, { createWorker: answer({ error: 'broken' }) }),
        /broken/
    );
    assert.ok(settings.filler, 'the caller keeps its own settings');
});
