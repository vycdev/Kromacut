import assert from 'node:assert/strict';
import test from 'node:test';

import { assertValidXml10Members } from './helpers/xml.ts';
import { load3mfZip } from './helpers/archive3mf.ts';
import * as matrix from '../src/lib/stackMatrixCalibration.ts';
import * as exporter from '../src/lib/stackMatrixExport.ts';
import * as profile from '../src/lib/appearanceProfile.ts';
import * as model from '../src/lib/appearanceModel.ts';
import * as alignment from '../src/lib/stackMatrixPhotoAlignment.ts';
import { CURRENT_PROFILE_VERSION } from '../src/lib/profileManager.ts';
import { keepProfilesAddedElsewhere } from '../src/lib/profileStorage.ts';
import { deltaE2000Lab } from '../src/lib/colorDifference.ts';
import { fingerprintJson } from '../src/lib/fingerprint.ts';
import { adaptiveStackMatrixFixture } from './helpers/adaptiveStackMatrixFixture.ts';

const CREATED_AT = '2026-08-07T10:00:00.000Z';
const COMPLETED_AT = '2026-08-07T11:00:00.000Z';

const filaments = [
    { id: 'black', color: '#101010', td: 0.45, name: 'Black' },
    { id: 'red', color: '#ef3038', td: 0.8, name: 'Red' },
    { id: 'white', color: '#f4f2ea', td: 1.2, name: 'White' },
];

const labObj = (lab: readonly [number, number, number]) => ({ L: lab[0], a: lab[1], b: lab[2] });

type StackMatrixRecord = ReturnType<typeof matrix.buildStackMatrixCalibration>;

function planMatrix(
    maximumSamples = 8,
    overrides: Partial<Parameters<typeof matrix.buildStackMatrixCalibration>[1]> = {},
    targetFilaments = filaments,
    createdAt = CREATED_AT
) {
    return matrix.buildStackMatrixCalibration(
        targetFilaments,
        { ...options(maximumSamples), ...overrides },
        createdAt
    );
}

function completeMatrix(
    planned: StackMatrixRecord,
    colors:
        | Array<[number, number, number]>
        | ((sample: StackMatrixRecord['samples'][number], index: number) => [number, number, number]) = (
        sample
    ) => [...sample.predictedColor.rgb],
    extra: {
        photoName?: string;
        completedAt?: string;
        alignment?: Parameters<typeof matrix.completeStackMatrixCalibration>[5];
    } = {}
) {
    const resolved =
        typeof colors === 'function' ? planned.samples.map((sample, i) => colors(sample, i)) : colors;
    return matrix.completeStackMatrixCalibration(
        planned,
        resolved,
        extra.photoName ?? 'matrix.jpg',
        false,
        extra.completedAt ?? COMPLETED_AT,
        extra.alignment
    );
}

function appearanceWithMatrices(records: readonly StackMatrixRecord[]) {
    let appearance = profile.createEmptyAppearanceProfile();
    for (const record of records) {
        appearance = profile.upsertStackMatrixCalibration(appearance, record);
    }
    return appearance;
}

function fitMatrices(
    records: readonly StackMatrixRecord[],
    targetFilaments = filaments,
    contextOverrides: Partial<Parameters<typeof model.fitAppearanceRankModel>[1]> = {}
) {
    return model.fitAppearanceRankModel(appearanceWithMatrices(records), {
        filamentProfileFingerprint: profile.fingerprintAppearanceFilaments(targetFilaments),
        layerHeight: 0.08,
        firstLayerHeight: 0.2,
        transitionOpacity: 0.9,
        filaments: targetFilaments,
        ...contextOverrides,
    });
}

async function exportMatrix3mfZip(record: StackMatrixRecord) {
    return load3mfZip(await exporter.generateStackMatrix3mf(record));
}

test('Stack Matrix backing defaults to the lightest selected filament', () => {
    assert.equal(
        matrix.lightestStackMatrixFilamentId([
            { id: 'dark', color: '#101010' },
            { id: 'light', color: '#F0F0F0' },
            { id: 'middle', color: '#808080' },
        ]),
        'light'
    );
    assert.equal(matrix.lightestStackMatrixFilamentId([]), '');
});

function options(maximumSamples: number) {
    return {
        layerHeight: 0.08,
        firstLayerHeight: 0.2,
        stackLayerCount: 3,
        maximumSamples,
        backingFilamentId: 'black',
    };
}

function matrixPrefix(
    record: {
        backingFilamentIndex: number;
        filaments: readonly { id: string; color: string }[];
        foundationLayerThicknesses: readonly number[];
        process: { layerHeight: number };
    },
    recipeFilamentIds: readonly string[]
) {
    const backing = record.filaments[record.backingFilamentIndex];
    return [
        ...record.foundationLayerThicknesses.map((thickness) => ({
            filamentId: backing.id,
            filamentColor: backing.color,
            thickness,
        })),
        ...recipeFilamentIds.map((filamentId) => ({
            filamentId,
            filamentColor: record.filaments.find((filament) => filament.id === filamentId)!.color,
            thickness: record.process.layerHeight,
        })),
    ];
}

test('Stack Matrix enumerates every recipe when it fits and builds a printable foundation', () => {
    const record = matrix.buildStackMatrixCalibration(
        filaments,
        options(64),
        '2026-08-07T10:00:00.000Z'
    );

    assert.equal(record.totalCombinationCount, 27);
    assert.equal(record.samples.length, 27);
    assert.equal(record.selection, 'exhaustive');
    assert.equal(new Set(record.samples.map((sample) => sample.stack.join(','))).size, 27);
    assert.deepEqual(record.samples[0].stack, [0, 0, 0]);
    assert.deepEqual(record.samples.at(-1)?.stack, [2, 2, 2]);
    assert.deepEqual(record.foundationLayerThicknesses, [0.2]);
    assert.equal(record.grid.patchSize, 5);
    assert.equal(record.grid.gap, 0);
});

test('HD-gamut selection is deterministic and retains every pure-filament recipe', () => {
    const first = matrix.buildStackMatrixCalibration(
        filaments,
        options(8),
        '2026-08-07T10:00:00.000Z'
    );
    const second = matrix.buildStackMatrixCalibration(
        filaments,
        options(8),
        '2026-08-07T10:00:00.000Z'
    );

    assert.equal(first.selection, 'hd-gamut');
    assert.equal(first.samples.length, 8);
    assert.deepEqual(
        first.samples.map((sample) => sample.stack),
        second.samples.map((sample) => sample.stack)
    );
    for (const filamentIndex of [0, 1, 2]) {
        assert.ok(
            first.samples.some((sample) => sample.stack.every((value) => value === filamentIndex))
        );
    }
});

test('Stack Matrix supports a 45 by 45 board capacity', () => {
    const expandedFilaments = [
        ...filaments,
        { id: 'blue', color: '#2050df', td: 0.65, name: 'Blue' },
        { id: 'yellow', color: '#f2cf24', td: 0.7, name: 'Yellow' },
    ];
    const record = matrix.buildStackMatrixCalibration(
        expandedFilaments,
        {
            ...options(2_025),
            stackLayerCount: 5,
        },
        '2026-08-07T10:00:00.000Z'
    );

    assert.equal(record.samples.length, 2_025);
    assert.equal(record.grid.rows, 45);
    assert.equal(record.grid.columns, 45);
    assert.deepEqual(matrix.stackMatrixPhysicalSize(record), { width: 235, height: 235 });
});

test('maximum Stack Matrix planning stays bounded for eight filaments and six layers', () => {
    const expandedFilaments = [
        ...filaments,
        { id: 'blue', color: '#2050df', td: 0.65, name: 'Blue' },
        { id: 'yellow', color: '#f2cf24', td: 0.7, name: 'Yellow' },
        { id: 'green', color: '#20b050', td: 0.75, name: 'Green' },
        { id: 'cyan', color: '#20cfe0', td: 0.9, name: 'Cyan' },
        { id: 'magenta', color: '#d020b0', td: 0.85, name: 'Magenta' },
    ];
    const startedAt = performance.now();
    const record = matrix.buildStackMatrixCalibration(
        expandedFilaments,
        { ...options(2_025), stackLayerCount: 6 },
        '2026-08-07T10:00:00.000Z'
    );

    assert.equal(record.totalCombinationCount, 262_144);
    assert.equal(record.samples.length, 2_025);
    assert.ok(performance.now() - startedAt < 15_000);
    for (let filamentIndex = 0; filamentIndex < expandedFilaments.length; filamentIndex++) {
        assert.ok(
            record.samples.some((sample) => sample.stack.every((value) => value === filamentIndex))
        );
    }
});

test('Stack Matrix normalizes a zero or undersized first layer before geometry and metadata', () => {
    for (const firstLayerHeight of [0, 0.04]) {
        const record = matrix.buildStackMatrixCalibration(
            filaments,
            { ...options(8), firstLayerHeight },
            '2026-08-07T10:00:00.000Z'
        );
        assert.equal(record.process.firstLayerHeight, 0.08);
        assert.equal(record.foundationLayerThicknesses[0], 0.08);
        const appearance = profile.upsertStackMatrixCalibration(
            profile.createEmptyAppearanceProfile(),
            record
        );
        assert.equal(
            profile.sanitizeAppearanceProfile(structuredClone(appearance))?.stackMatrices?.[0]
                .process.firstLayerHeight,
            0.08
        );
    }

    const legacy = matrix.buildStackMatrixCalibration(
        filaments,
        options(8),
        '2026-08-07T10:00:00.000Z'
    );
    legacy.process.firstLayerHeight = 0;
    const legacyAppearance = profile.upsertStackMatrixCalibration(
        profile.createEmptyAppearanceProfile(),
        legacy
    );
    assert.equal(
        profile.sanitizeAppearanceProfile(structuredClone(legacyAppearance))?.stackMatrices?.[0]
            .process.firstLayerHeight,
        0.08
    );
});

test('photo sampling reads perspective-addressed cells and completes the persisted LUT', () => {
    const record = matrix.buildStackMatrixCalibration(
        filaments.slice(0, 2),
        options(64),
        '2026-08-07T10:00:00.000Z'
    );
    const width = 500;
    const height = 500;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255;
    const corners = [
        { x: 50, y: 50 },
        { x: 450, y: 50 },
        { x: 450, y: 450 },
        { x: 50, y: 450 },
    ];
    const expected = record.samples.map(
        (_, index) => [40 + index * 5, 80 + index * 4, 120 + index * 3] as [number, number, number]
    );
    for (const [index, sample] of record.samples.entries()) {
        const x = Math.round(50 + 400 * ((sample.column + 1) / (record.grid.columns + 1)));
        const y = Math.round(50 + 400 * ((sample.row + 1) / (record.grid.rows + 1)));
        for (let py = y - 24; py <= y + 24; py++) {
            for (let px = x - 24; px <= x + 24; px++) {
                const offset = (py * width + px) * 4;
                pixels[offset] = expected[index][0];
                pixels[offset + 1] = expected[index][1];
                pixels[offset + 2] = expected[index][2];
            }
        }
    }

    const sampled = matrix.sampleStackMatrixPhoto(pixels, width, height, corners, record, false);
    assert.deepEqual(sampled, expected);
    const completed = matrix.completeStackMatrixCalibration(
        record,
        sampled,
        'matrix.jpg',
        false,
        '2026-08-07T11:00:00.000Z'
    );
    assert.equal(completed.status, 'complete');
    assert.equal(
        completed.samples.every((sample) => Boolean(sample.measuredColor)),
        true
    );
});

test('photo sampling keeps every inset inside its own cell under strong perspective', () => {
    const record = matrix.buildStackMatrixCalibration(
        filaments.slice(0, 2),
        options(8),
        '2026-08-07T10:00:00.000Z'
    );
    const width = 640;
    const height = 520;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let offset = 0; offset < pixels.length; offset += 4) {
        pixels[offset] = 251;
        pixels[offset + 1] = 19;
        pixels[offset + 2] = 233;
        pixels[offset + 3] = 255;
    }
    const corners = [
        { x: 80, y: 55 },
        { x: 570, y: 150 },
        { x: 440, y: 465 },
        { x: 145, y: 390 },
    ];
    const project = alignment.createProjectiveMapper(corners);
    const pitchU = 1 / (record.grid.columns + 1);
    const pitchV = 1 / (record.grid.rows + 1);
    const expected = record.samples.map(
        (_, index) => [30 + index * 17, 45 + index * 11, 60 + index * 7] as [number, number, number]
    );
    for (const [index, sample] of record.samples.entries()) {
        for (let sampleY = 0; sampleY < 9; sampleY++) {
            for (let sampleX = 0; sampleX < 9; sampleX++) {
                const offsetU = (sampleX / 8 - 0.5) * 2 * 0.16 * pitchU;
                const offsetV = (sampleY / 8 - 0.5) * 2 * 0.16 * pitchV;
                const point = project(
                    (sample.column + 1) * pitchU + offsetU,
                    (sample.row + 1) * pitchV + offsetV
                );
                const x = Math.round(point.x);
                const y = Math.round(point.y);
                const pixelOffset = (y * width + x) * 4;
                pixels[pixelOffset] = expected[index][0];
                pixels[pixelOffset + 1] = expected[index][1];
                pixels[pixelOffset + 2] = expected[index][2];
            }
        }
    }

    assert.deepEqual(
        matrix.sampleStackMatrixPhoto(pixels, width, height, corners, record, false),
        expected
    );
});

test('Stack Matrix photo rotation preserves pixels and swaps image dimensions', () => {
    const pixels = new Uint8ClampedArray([
        1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255,
    ]);
    const channelValues = (rotated: Uint8ClampedArray) => {
        const values: number[] = [];
        for (let offset = 0; offset < rotated.length; offset += 4) {
            values.push(rotated[offset]);
        }
        return values;
    };

    const clockwise = alignment.rotateStackMatrixPhotoPixels(pixels, 2, 3, 'clockwise');
    assert.equal(clockwise.width, 3);
    assert.equal(clockwise.height, 2);
    assert.deepEqual(channelValues(clockwise.pixels), [5, 3, 1, 6, 4, 2]);

    const counterclockwise = alignment.rotateStackMatrixPhotoPixels(
        pixels,
        2,
        3,
        'counterclockwise'
    );
    assert.equal(counterclockwise.width, 3);
    assert.equal(counterclockwise.height, 2);
    assert.deepEqual(channelValues(counterclockwise.pixels), [2, 4, 6, 1, 3, 5]);
});

test('photo alignment expands marker centers into the exact board template', () => {
    const corners = [
        { x: 50, y: 40 },
        { x: 350, y: 60 },
        { x: 330, y: 260 },
        { x: 70, y: 280 },
    ];
    const project = alignment.createProjectiveMapper(corners);
    assert.deepEqual(project(0, 0), corners[0]);
    assert.deepEqual(project(1, 0), corners[1]);
    assert.deepEqual(project(1, 1), corners[2]);
    assert.deepEqual(project(0, 1), corners[3]);

    const rows = 6;
    const columns = 8;
    const lines = alignment.stackMatrixTemplateLines(corners, rows, columns);
    assert.equal(lines.length, columns + 3 + rows + 3);
    assert.equal(lines.filter((line) => line.outer).length, 4);
    const outer = alignment.stackMatrixOuterCorners(corners, rows, columns);
    assert.ok(outer[0].x < corners[0].x);
    assert.ok(outer[0].y < corners[0].y);
    assert.ok(outer[2].x > corners[2].x);
    assert.ok(outer[2].y > corners[2].y);
});

test('photo alignment constrains dragged corners before the projected grid can diverge', () => {
    const corners = [
        { x: 50, y: 50 },
        { x: 450, y: 50 },
        { x: 450, y: 450 },
        { x: 50, y: 450 },
    ];
    assert.equal(alignment.isStackMatrixCornerLayoutValid(corners, 8, 8), true);

    const safeTarget = { x: 410, y: 85 };
    assert.deepEqual(
        alignment.constrainStackMatrixCornerMove(corners, 1, safeTarget, 8, 8),
        safeTarget
    );

    const crossingTarget = { x: 150, y: 300 };
    const constrained = alignment.constrainStackMatrixCornerMove(corners, 1, crossingTarget, 8, 8);
    assert.notDeepEqual(constrained, crossingTarget);
    const constrainedCorners = corners.map((corner, index) => (index === 1 ? constrained : corner));
    assert.equal(alignment.isStackMatrixCornerLayoutValid(constrainedCorners, 8, 8), true);
    assert.ok(
        Number.isFinite(alignment.stackMatrixTemplateLines(constrainedCorners, 8, 8)[0].start.x)
    );
});

test('constrained corner dragging smoothly catches up without path-dependent validity', () => {
    let corners = [
        { x: 50, y: 50 },
        { x: 450, y: 50 },
        { x: 450, y: 450 },
        { x: 50, y: 450 },
    ];
    const invalidTarget = { x: 150, y: 300 };
    const constrained = alignment.constrainStackMatrixCornerMove(corners, 1, invalidTarget, 8, 8);
    corners = corners.map((corner, index) => (index === 1 ? constrained : corner));

    const validTarget = { x: 410, y: 85 };
    const validCandidate = corners.map((corner, index) => (index === 1 ? validTarget : corner));
    assert.equal(alignment.isStackMatrixCornerLayoutValid(validCandidate, 8, 8), true);

    let reachedTarget = false;
    for (let frame = 0; frame < 100; frame++) {
        const before = corners[1];
        const nextCorner = alignment.approachStackMatrixCornerMove(
            corners,
            1,
            validTarget,
            8,
            8,
            12
        );
        const handleDistance = Math.hypot(nextCorner.x - before.x, nextCorner.y - before.y);
        assert.ok(handleDistance <= 12 + 1e-6);
        corners = corners.map((corner, index) => (index === 1 ? nextCorner : corner));
        assert.equal(alignment.isStackMatrixCornerLayoutValid(corners, 8, 8), true);
        if (nextCorner.x === validTarget.x && nextCorner.y === validTarget.y) {
            reachedTarget = true;
            break;
        }
    }

    assert.equal(reachedTarget, true);
    assert.deepEqual(corners[1], validTarget);
});

test('photo alignment auto-detects a contrasting matrix board and falls back safely', () => {
    const width = 320;
    const height = 260;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < pixels.length; index += 4) {
        pixels[index] = 232;
        pixels[index + 1] = 230;
        pixels[index + 2] = 226;
        pixels[index + 3] = 255;
    }
    for (let y = 35; y < 225; y++) {
        for (let x = 50; x < 270; x++) {
            const offset = (y * width + x) * 4;
            pixels[offset] = 36;
            pixels[offset + 1] = 43;
            pixels[offset + 2] = 52;
        }
    }

    const estimate = alignment.estimateStackMatrixMarkerCenters(pixels, width, height, 8, 8);
    assert.equal(estimate.method, 'detected');
    assert.ok(estimate.confidence > 0.5);
    assert.ok(Math.abs(estimate.outerCorners[0].x - 50) < 6);
    assert.ok(Math.abs(estimate.outerCorners[0].y - 35) < 6);
    assert.ok(Math.abs(estimate.outerCorners[2].x - 270) < 6);
    assert.ok(Math.abs(estimate.outerCorners[2].y - 225) < 6);
    assert.ok(estimate.corners[0].x > estimate.outerCorners[0].x);
    assert.ok(estimate.corners[0].y > estimate.outerCorners[0].y);

    const uniform = new Uint8ClampedArray(width * height * 4).fill(255);
    const fallback = alignment.estimateStackMatrixMarkerCenters(uniform, width, height, 8, 8);
    assert.equal(fallback.method, 'fallback');
    assert.equal(fallback.corners.length, 4);
});

test('photo alignment rectifies the full board around its marker centers', () => {
    const width = 240;
    const height = 180;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4;
            pixels[offset] = x;
            pixels[offset + 1] = y;
            pixels[offset + 2] = 80;
            pixels[offset + 3] = 255;
        }
    }
    const rows = 6;
    const columns = 8;
    const corners = [
        { x: 30, y: 30 },
        { x: 210, y: 30 },
        { x: 210, y: 150 },
        { x: 30, y: 150 },
    ];
    const rectified = alignment.rectifyStackMatrixPhoto(
        pixels,
        width,
        height,
        corners,
        rows,
        columns,
        200
    );
    assert.equal(rectified.width, 200);
    assert.equal(rectified.height, 160);
    const center = (Math.floor(rectified.height / 2) * rectified.width + 100) * 4;
    assert.ok(Math.abs(rectified.pixels[center] - 120) <= 2);
    assert.ok(Math.abs(rectified.pixels[center + 1] - 90) <= 2);
    assert.equal(rectified.pixels[center + 2], 80);
    assert.equal(rectified.pixels[center + 3], 255);
});

test('Stack Matrix 3MF keeps every mesh object manifold and embeds its immutable plan', async () => {
    const record = planMatrix(8);
    const zip = await exportMatrix3mfZip(record);
    const model = await zip.file('3D/3dmodel.model')?.async('string');
    const metadata = await zip.file('Metadata/kromacut-stack-matrix.json')?.async('string');

    assert.ok(model);
    assert.ok(metadata);
    assert.equal((model!.match(/<base /g) ?? []).length, filaments.length);
    const components = model!.match(/<component /g) ?? [];
    assert.ok(components.length > filaments.length);
    assert.ok(components.length <= 1 + filaments.length * 8);
    assert.equal((model!.match(/<item /g) ?? []).length, 1);
    assert.deepEqual(JSON.parse(metadata!).samples, record.samples);
    // The board keeps its layer height when the user picks a printer.
    const settings = await zip.file('Metadata/model_settings.config')?.async('string');
    assert.ok(settings!.includes(`key="layer_height" value="${record.process.layerHeight}"`));

    const meshObjects = [
        ...model!.matchAll(/<object\b[^>]*>([\s\S]*?<mesh>[\s\S]*?<\/mesh>)[\s\S]*?<\/object>/g),
    ];
    assert.equal(meshObjects.length, components.length);
    for (const object of meshObjects) {
        const vertices = [
            ...object[1].matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g),
        ].map(
            (match) =>
                `${Number(match[1]).toFixed(6)},${Number(match[2]).toFixed(6)},${Number(match[3]).toFixed(6)}`
        );
        const triangles = [
            ...object[1].matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g),
        ].map((match) => [Number(match[1]), Number(match[2]), Number(match[3])]);
        const coordinateTriangles = new Set<string>();
        const edgeUses = new Map<string, number>();
        for (const triangle of triangles) {
            const coordinates = triangle.map((index) => vertices[index]);
            const triangleKey = [...coordinates].sort().join('|');
            assert.equal(coordinateTriangles.has(triangleKey), false);
            coordinateTriangles.add(triangleKey);
            for (const [left, right] of [
                [coordinates[0], coordinates[1]],
                [coordinates[1], coordinates[2]],
                [coordinates[2], coordinates[0]],
            ]) {
                const edgeKey = left < right ? `${left}|${right}` : `${right}|${left}`;
                edgeUses.set(edgeKey, (edgeUses.get(edgeKey) ?? 0) + 1);
            }
        }
        assert.ok(triangles.length > 0);
        assert.ok([...edgeUses.values()].every((count) => count === 2));
    }
});

test('Stack Matrix 3MF sanitizes arbitrary names in every XML member', async () => {
    const unsafeName = `Black\u0001 & < > " ' \ud800 \u{1f308}`;
    const safeName = `Black\uFFFD &amp; &lt; &gt; &quot; &apos; \uFFFD \u{1f308}`;
    const record = matrix.buildStackMatrixCalibration(
        [{ ...filaments[0], name: unsafeName }, ...filaments.slice(1)],
        options(8),
        '2026-08-07T10:00:00.000Z'
    );

    const members = await assertValidXml10Members(await exportMatrix3mfZip(record));

    assert.ok(members['3D/3dmodel.model'].includes(safeName));
    assert.ok(members['Metadata/model_settings.config'].includes(safeName));
});

function matrixMeshObjects(model: string) {
    return [...model.matchAll(/<object\b([^>]*)><mesh>([\s\S]*?)<\/mesh><\/object>/g)].map(
        (object) => ({
            material: Number(object[1].match(/pindex="(\d+)"/)?.[1]),
            vertices: [
                ...object[2].matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g),
            ].map((match) => [Number(match[1]), Number(match[2]), Number(match[3])]),
            triangles: [
                ...object[2].matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g),
            ].map((match) => [Number(match[1]), Number(match[2]), Number(match[3])]),
        })
    );
}

function assertClosedOutwardMatrixMeshes(meshes: ReturnType<typeof matrixMeshObjects>) {
    for (const mesh of meshes) {
        const coordinateTriangles = new Set<string>();
        const edges = new Map<string, { count: number; direction: number }>();
        for (const triangle of mesh.triangles) {
            const coordinates = triangle.map((index) => mesh.vertices[index].join(','));
            const key = [...coordinates].sort().join('|');
            assert.equal(coordinateTriangles.has(key), false, 'no duplicate triangles per object');
            coordinateTriangles.add(key);
            for (const [left, right] of [
                [coordinates[0], coordinates[1]],
                [coordinates[1], coordinates[2]],
                [coordinates[2], coordinates[0]],
            ]) {
                const forward = left < right;
                const edgeKey = forward ? `${left}|${right}` : `${right}|${left}`;
                const edge = edges.get(edgeKey) ?? { count: 0, direction: 0 };
                edge.count++;
                edge.direction += forward ? 1 : -1;
                edges.set(edgeKey, edge);
            }
            // Exported shells are cuboids. Check every face's winding against
            // its own center, not just the combined signed volume of an object.
            const boxStart = Math.floor(triangle[0] / 8) * 8;
            assert.ok(triangle.every((index) => index >= boxStart && index < boxStart + 8));
            const box = mesh.vertices.slice(boxStart, boxStart + 8);
            const center = [0, 1, 2].map(
                (axis) => box.reduce((sum, vertex) => sum + vertex[axis], 0) / 8
            );
            const [a, b, c] = triangle.map((index) => mesh.vertices[index]);
            const ab = b.map((value, axis) => value - a[axis]);
            const ac = c.map((value, axis) => value - a[axis]);
            const normal = [
                ab[1] * ac[2] - ab[2] * ac[1],
                ab[2] * ac[0] - ab[0] * ac[2],
                ab[0] * ac[1] - ab[1] * ac[0],
            ];
            assert.ok(
                normal.reduce((sum, value, axis) => sum + value * (a[axis] - center[axis]), 0) > 0,
                'each triangle has nonzero area and faces out of its cuboid'
            );
        }
        assert.ok(mesh.triangles.length > 0);
        assert.ok([...edges.values()].every((edge) => edge.count === 2 && edge.direction === 0));
    }
}

async function paddedMatrixExportFixture(depth: number) {
    const record = matrix.buildStackMatrixCalibration(
        filaments,
        { ...options(8), layerHeight: 0.04 },
        '2026-08-07T10:00:00.000Z'
    );
    const recipes = [
        [1],
        [1, 2, 1, 1, 2],
        Array.from({ length: depth }, (_, index) => 1 + (index % 2)),
        [2, 1, 2, 2],
    ];
    record.schemaVersion = 2;
    record.stackLayerCount = depth;
    record.selection = 'adaptive-gamut';
    record.grid = { ...record.grid, rows: 2, columns: 2 };
    record.planning = {
        maximumRecipeThickness: depth * 0.04,
        candidateCount: 4,
        compatibleHistoryCount: 0,
        measuredRecipeCount: 0,
        referenceSampleCount: 0,
        estimatedSwapCycles: depth * (filaments.length - 1),
        totalCombinationCountCapped: true,
    };
    record.totalCombinationCount = Number.MAX_SAFE_INTEGER;
    const template = record.samples[0];
    record.samples = recipes.map((recipe, index) => {
        const backingPaddingLayerCount = depth - recipe.length;
        const stack = [...Array<number>(backingPaddingLayerCount).fill(0), ...recipe];
        return {
            ...template,
            index,
            row: Math.floor(index / 2),
            column: index % 2,
            stack,
            backingPaddingLayerCount,
            recipeLayerCount: recipe.length,
            selectionReason: 'coverage' as const,
            canonicalStackKey: fingerprintJson(
                'stack-v1',
                matrixPrefix(
                    record,
                    stack.map((filamentIndex) => filaments[filamentIndex].id)
                )
            ),
        };
    });
    record.cornerStacks = record.cornerStacks.map((stack) => Array<number>(depth).fill(stack[0]));
    return record;
}

test('adaptive Stack Matrix 3MF keeps padded recipes flat, correctly colored, and manifold at 64 layers', async () => {
    for (const depth of [12, 64]) {
        const record = await paddedMatrixExportFixture(depth);
        const zip = await exportMatrix3mfZip(record);
        const model = await zip.file('3D/3dmodel.model')!.async('string');
        const metadata = JSON.parse(
            await zip.file('Metadata/kromacut-stack-matrix.json')!.async('string')
        );
        assert.deepEqual(
            metadata,
            record,
            'immutable plan retains physical padding and recipe depth'
        );
        const meshes = matrixMeshObjects(model);
        assertClosedOutwardMatrixMeshes(meshes);
        assert.ok(meshes.length <= 1 + filaments.length * 8);
        const foundationHeight = record.foundationLayerThicknesses.reduce(
            (sum, value) => sum + value,
            0
        );
        const expectedTop = Number((foundationHeight + depth * 0.04).toFixed(6));
        const size = matrix.stackMatrixPhysicalSize(record);
        const positions = [
            ...record.samples.map((sample) => ({
                row: sample.row + 1,
                column: sample.column + 1,
                stack: sample.stack,
            })),
            ...record.cornerStacks.map((stack, index) => ({
                row: index >= 2 ? record.grid.rows + 1 : 0,
                column: index === 1 || index === 2 ? record.grid.columns + 1 : 0,
                stack,
            })),
        ];
        for (const position of positions) {
            const x = position.column * record.grid.patchSize - size.width / 2;
            const y =
                (record.grid.rows + 1 - position.row) * record.grid.patchSize - size.height / 2;
            const runs: { bottom: number; top: number; material: number }[] = [];
            for (const mesh of meshes) {
                for (let index = 0; index < mesh.vertices.length; index += 8) {
                    const box = mesh.vertices.slice(index, index + 8);
                    if (
                        Math.min(...box.map((vertex) => vertex[0])) !== x ||
                        Math.min(...box.map((vertex) => vertex[1])) !== y ||
                        Math.max(...box.map((vertex) => vertex[0])) !== x + record.grid.patchSize ||
                        Math.max(...box.map((vertex) => vertex[1])) !== y + record.grid.patchSize
                    )
                        continue;
                    runs.push({
                        bottom: Math.min(...box.map((vertex) => vertex[2])),
                        top: Math.max(...box.map((vertex) => vertex[2])),
                        material: mesh.material,
                    });
                }
            }
            runs.sort((left, right) => left.bottom - right.bottom);
            assert.equal(runs[0].bottom, Number(foundationHeight.toFixed(6)));
            assert.equal(
                runs.at(-1)!.top,
                expectedTop,
                'samples and corner markers share one top plane'
            );
            for (let index = 1; index < runs.length; index++) {
                assert.equal(
                    runs[index].bottom,
                    runs[index - 1].top,
                    'no gaps or overlapping runs'
                );
            }
            position.stack.forEach((material, layer) => {
                const z = foundationHeight + (layer + 0.5) * 0.04;
                const covering = runs.filter((run) => z > run.bottom && z < run.top);
                assert.equal(covering.length, 1);
                assert.equal(
                    covering[0].material,
                    material,
                    'backing stays below the intended recipe'
                );
            });
        }
    }
});

test('a 0.40 mm Matrix with a 0.10 mm first layer exports exactly 0.50 mm of closed geometry', async () => {
    const record = matrix.buildStackMatrixCalibration(filaments, {
        layerHeight: 0.04,
        firstLayerHeight: 0.1,
        maximumRecipeThickness: 0.4,
        maximumSamples: 32,
        backingFilamentId: 'black',
    });
    assert.deepEqual(record.foundationLayerThicknesses, [0.1]);
    assert.equal(record.stackLayerCount, 10);
    const zip = await exportMatrix3mfZip(record);
    const meshes = matrixMeshObjects(await zip.file('3D/3dmodel.model')!.async('string'));
    assertClosedOutwardMatrixMeshes(meshes);
    assert.equal(
        Math.max(...meshes.flatMap((mesh) => mesh.vertices.map((vertex) => vertex[2]))),
        0.5
    );
    assert.equal(Math.max(...meshes[0].vertices.map((vertex) => vertex[2])), 0.1);
    const exported = JSON.parse(
        await zip.file('Metadata/kromacut-stack-matrix.json')!.async('string')
    );
    assert.deepEqual(exported.foundationLayerThicknesses, [0.1]);
    assert.deepEqual(exported.samples, record.samples);
});

test('saved thick Matrix foundations and ungrouped cell positions survive import and re-export unchanged', async () => {
    const original = adaptiveStackMatrixFixture();
    const appearance = { ...profile.createEmptyAppearanceProfile(), stackMatrices: [original] };
    const restored = profile.sanitizeAppearanceProfile(structuredClone(appearance))!
        .stackMatrices![0];
    assert.deepEqual(restored, original);
    assert.ok(restored.foundationLayerThicknesses.length > 1);
    assert.deepEqual(
        restored.samples.map((sample) => sample.recipeLayerCount),
        [2, 20, 1]
    );
    const modelXml = async (record: typeof original) =>
        (await (await exportMatrix3mfZip(record)).file('3D/3dmodel.model')!.async('string')).replace(
            / p:UUID="[^"]*"/g,
            ''
        );
    assert.equal(await modelXml(restored), await modelXml(original));
    assert.deepEqual(appearance.stackMatrices[0], original);
});

test('adaptive Stack Matrix 3MF coalesces padding and pure references without changing legacy cubes', async () => {
    const adaptive = await paddedMatrixExportFixture(64);
    const expectedRuns = adaptive.samples.reduce(
        (sum, sample) =>
            sum +
            sample.stack.filter((value, index) => index === 0 || value !== sample.stack[index - 1])
                .length,
        0
    );
    const zip = await exportMatrix3mfZip(adaptive);
    const adaptiveMeshes = matrixMeshObjects(await zip.file('3D/3dmodel.model')!.async('string'));
    assert.equal(
        adaptiveMeshes.reduce((sum, mesh) => sum + mesh.vertices.length / 8, 0),
        1 + expectedRuns + adaptive.cornerStacks.length,
        'one foundation plus one cuboid per contiguous vertical material run'
    );

    const legacy = matrix.buildStackMatrixCalibration(filaments, options(8));
    assert.equal(legacy.schemaVersion, 1);
    const legacyZip = await exportMatrix3mfZip(legacy);
    const legacyMeshes = matrixMeshObjects(
        await legacyZip.file('3D/3dmodel.model')!.async('string')
    );
    assert.equal(
        legacyMeshes.reduce((sum, mesh) => sum + mesh.vertices.length / 8, 0),
        1 + (legacy.samples.length + legacy.cornerStacks.length) * legacy.stackLayerCount,
        'legacy export retains one cuboid per physical recipe layer'
    );
});

test('completed Stack Matrix samples become measured anchors without global fit observations', () => {
    const completed = completeMatrix(planMatrix(8), (sample, index) => [
        sample.predictedColor.rgb[0],
        Math.min(255, sample.predictedColor.rgb[1] + index + 1),
        sample.predictedColor.rgb[2],
    ]);
    const fitted = fitMatrices([completed]);

    assert.equal(fitted.observationCount, 0);
    assert.equal(fitted.applied, false);
    assert.equal(fitted.exactAnchors.length, completed.samples.length);
    assert.equal(fitted.empiricalLuts.length, 1);
    assert.equal(fitted.empiricalLuts[0].samples.length, completed.samples.length);
    assert.equal(fitted.empiricalLuts[0].crossValidationSampleCount, completed.samples.length);
    assert.ok(Number.isFinite(fitted.empiricalLuts[0].crossValidationMeanDeltaE));
    assert.ok(
        fitted.empiricalLuts[0].samples.every((sample) =>
            Number.isFinite(sample.crossValidationDeltaE)
        )
    );
    assert.ok(fitted.exactAnchors.every((anchor) => anchor.source === 'stack-matrix'));
    const anchor = fitted.exactAnchors[0];
    const empiricalSample = fitted.empiricalLuts[0].samples.find(
        (sample) => sample.exactAnchorId === anchor.id
    )!;
    const resolved = model.resolveAppearanceRankModel(
        { L: 50, a: 0, b: 0 },
        fitted,
        matrixPrefix(completed, empiricalSample.recipeFilamentIds)
    );
    assert.equal(resolved.exactAnchor?.id, anchor.id);
    assert.deepEqual([resolved.lab.L, resolved.lab.a, resolved.lab.b], [...anchor.targetLab]);
    assert.equal(resolved.predictionConfidence.method, 'exact');
    assert.equal(resolved.predictionConfidence.nearestMeasuredDeltaE, 0);
});

test('conditional Matrix validation uses the deployed neighbor selection and support fade', () => {
    const completed = completeMatrix(planMatrix(64), (sample, index) => [
        sample.predictedColor.rgb[0],
        Math.min(255, sample.predictedColor.rgb[1] + index + 1),
        sample.predictedColor.rgb[2],
    ]);
    const fitted = fitMatrices([completed]);
    const lut = fitted.empiricalLuts[0];
    for (const heldOut of lut.samples) {
        const withheld = {
            ...model.createIdentityAppearanceRankModel(),
            effectiveOptics: fitted.effectiveOptics,
            empiricalLuts: [
                { ...lut, samples: lut.samples.filter((sample) => sample.id !== heldOut.id) },
            ],
            exactAnchors: fitted.exactAnchors.filter(
                (anchor) => anchor.id !== heldOut.exactAnchorId
            ),
        };
        const resolved = model.resolveAppearanceRankModel(
            labObj(heldOut.predictedLab),
            withheld,
            matrixPrefix(completed, heldOut.recipeFilamentIds)
        );
        const error = deltaE2000Lab(resolved.lab, labObj(heldOut.measuredLab));
        assert.ok(Math.abs(error - heldOut.crossValidationDeltaE!) < 1e-8, heldOut.id);
    }
});

test('all compatible Stack Matrix samples jointly refit physical optics without crossing process boundaries', () => {
    // This fitter test requires an opaque base; new boards no longer add it
    // automatically when their selected first layer would be translucent.
    const planned = planMatrix(64, { firstLayerHeight: 0.6 });
    const completed = completeMatrix(planned, (sample) => [
        Math.max(0, Math.min(255, Math.round(sample.predictedColor.rgb[0] * 0.88 + 7))),
        Math.max(0, Math.min(255, Math.round(sample.predictedColor.rgb[1] * 0.78 + 12))),
        Math.max(0, Math.min(255, Math.round(sample.predictedColor.rgb[2] * 1.08 - 5))),
    ]);
    const appearance = appearanceWithMatrices([completed]);
    const context = {
        filamentProfileFingerprint: profile.fingerprintAppearanceFilaments(filaments),
        layerHeight: 0.08,
        firstLayerHeight: 0.6,
        transitionOpacity: 0.9,
        filaments,
    };
    const fitted = model.fitAppearanceRankModel(appearance, context);

    assert.equal(fitted.effectiveOptics?.applied, true);
    assert.equal(fitted.effectiveOptics?.matrixCount, 1);
    assert.equal(fitted.effectiveOptics?.sampleCount, planned.samples.length);
    assert.equal(fitted.effectiveOptics?.crossValidationSampleCount, planned.samples.length);
    assert.ok(
        (fitted.effectiveOptics?.fittedMeanDeltaE ?? Infinity) <
            (fitted.effectiveOptics?.baselineMeanDeltaE ?? 0)
    );
    assert.equal(fitted.empiricalLuts[0].samples.length, planned.samples.length);

    const wrongLayer = model.fitAppearanceRankModel(appearance, {
        ...context,
        layerHeight: 0.12,
    });
    const changedFilaments = filaments.map((filament) =>
        filament.id === 'red' ? { ...filament, td: filament.td + 0.1 } : filament
    );
    const wrongProfile = model.fitAppearanceRankModel(appearance, {
        ...context,
        filamentProfileFingerprint: profile.fingerprintAppearanceFilaments(changedFilaments),
        filaments: changedFilaments,
    });
    assert.equal(wrongLayer.effectiveOptics?.gateReason, 'no-compatible-matrix');
    assert.equal(wrongLayer.effectiveOptics?.sampleCount, 0);
    assert.equal(wrongProfile.effectiveOptics?.gateReason, 'no-compatible-matrix');
    assert.equal(wrongProfile.effectiveOptics?.sampleCount, 0);
});

test('Stack Matrix LUT uses an exact photographed recipe only with its measured substrate', () => {
    const completed = completeMatrix(planMatrix(8), (_, index) => [
        30 + index,
        150 + index,
        45 + index,
    ]);
    const fitted = fitMatrices([completed]);
    const lut = fitted.empiricalLuts[0];
    const sample = lut.samples.find((candidate) => new Set(candidate.recipeFilamentIds).size > 1)!;
    const bareRecipe = sample.recipeFilamentIds.map((filamentId) => ({
        filamentId,
        filamentColor: filaments.find((filament) => filament.id === filamentId)!.color,
        thickness: 0.08,
    }));

    const resolved = model.resolveAppearanceRankModel(
        { L: 60, a: 0, b: 0 },
        fitted,
        matrixPrefix(completed, sample.recipeFilamentIds)
    );
    const mismatched = model.resolveAppearanceRankModel({ L: 60, a: 0, b: 0 }, fitted, bareRecipe);

    assert.equal(resolved.empiricalMatch?.kind, 'exact');
    assert.deepEqual(resolved.empiricalMatch?.sampleIds, [sample.id]);
    assert.deepEqual(resolved.lab, labObj(sample.measuredLab));
    assert.equal(resolved.exactAnchor?.id, sample.exactAnchorId);
    assert.equal(mismatched.empiricalMatch, undefined);
    assert.equal(mismatched.exactAnchor, undefined);
    assert.notDeepEqual(mismatched.lab, resolved.lab);
});

test('Stack Matrix exact colors require their measured or optically equivalent backing', () => {
    const opaqueFilaments = [
        { id: 'backing', color: '#f4f2ea', td: 1.2, name: 'Backing' },
        { id: 'opaque', color: '#202020', td: 0.01, name: 'Opaque' },
    ];
    const completed = completeMatrix(
        planMatrix(8, { backingFilamentId: 'backing' }, opaqueFilaments),
        undefined,
        { photoName: 'opaque-matrix.jpg' }
    );
    const fitted = fitMatrices([completed], opaqueFilaments);
    const lut = fitted.empiricalLuts[0];
    const sample = lut.samples.find((candidate) =>
        candidate.recipeFilamentIds.every((filamentId) => filamentId === 'opaque')
    )!;
    const anchor = fitted.exactAnchors.find((entry) => entry.id === sample.exactAnchorId)!;
    const bareRecipe = sample.recipeFilamentIds.map((filamentId) => ({
        filamentId,
        filamentColor: opaqueFilaments.find((filament) => filament.id === filamentId)!.color,
        thickness: 0.08,
    }));
    const wrongFoundation = completed.foundationLayerThicknesses.map((thickness) => ({
        filamentId: 'opaque',
        filamentColor: '#202020',
        thickness,
    }));
    const equivalentFoundation = [
        {
            filamentId: 'backing',
            filamentColor: '#f4f2ea',
            thickness: completed.foundationLayerThicknesses.reduce(
                (total, thickness) => total + thickness,
                0
            ),
        },
    ];
    const translucentBackingOverWrongSubstrate = [
        ...wrongFoundation,
        {
            filamentId: 'backing',
            filamentColor: '#f4f2ea',
            thickness: 0.08,
        },
    ];

    const predicted = labObj(sample.predictedLab);
    const mismatched = model.resolveAppearanceRankModel(predicted, fitted, [
        ...wrongFoundation,
        ...bareRecipe,
    ]);
    const resolved = model.resolveAppearanceRankModel(
        predicted,
        fitted,
        matrixPrefix(completed, sample.recipeFilamentIds)
    );
    const equivalent = model.resolveAppearanceRankModel(predicted, fitted, [
        ...equivalentFoundation,
        ...bareRecipe,
    ]);
    const translucentMismatch = model.resolveAppearanceRankModel(predicted, fitted, [
        ...translucentBackingOverWrongSubstrate,
        ...bareRecipe,
    ]);
    const thinNominalBacking = model.resolveAppearanceRankModel(predicted, fitted, [
        { filamentId: 'backing', filamentColor: '#f4f2ea', thickness: 0.08 },
        ...bareRecipe,
    ]);
    assert.equal(thinNominalBacking.empiricalMatch, undefined);

    assert.equal(anchor.suffixLayers.length, lut.stackLayerCount);
    assert.equal(lut.foundationLayers.length, completed.foundationLayerThicknesses.length);
    assert.equal(
        fitted.exactAnchors
            .filter((entry) => entry.source === 'stack-matrix')
            .reduce((sum, entry) => sum + entry.suffixLayers.length, 0),
        lut.samples.length * lut.stackLayerCount,
        'matrix anchors must not duplicate the shared foundation per sample'
    );
    assert.equal(mismatched.empiricalMatch, undefined);
    assert.equal(mismatched.exactAnchor, undefined);
    assert.equal(translucentMismatch.empiricalMatch, undefined);
    assert.equal(translucentMismatch.exactAnchor, undefined);
    assert.equal(resolved.empiricalMatch?.kind, 'exact');
    assert.deepEqual(resolved.lab, labObj(sample.measuredLab));
    assert.equal(equivalent.empiricalMatch?.kind, 'exact');
    assert.deepEqual(equivalent.lab, resolved.lab);
});

test('Stack Matrix LUT keeps exact recipes recovered by earlier compatible matrices', () => {
    const older = completeMatrix(
        planMatrix(64, {}, filaments, '2026-07-01T10:00:00.000Z'),
        (_, index) => [40 + index, 90 + index, 120],
        { photoName: 'older.jpg', completedAt: '2026-07-01T11:00:00.000Z' }
    );
    const newer = completeMatrix(
        planMatrix(8, {}, filaments, '2026-08-01T10:00:00.000Z'),
        undefined,
        { photoName: 'newer.jpg', completedAt: '2026-08-01T11:00:00.000Z' }
    );
    const fitted = fitMatrices([older, newer]);

    assert.equal(fitted.empiricalLuts.length, 2);
    assert.equal(fitted.exactAnchors.length, older.samples.length + newer.samples.length);
    const newerRecipes = new Set(
        newer.samples.map((sample) => sample.stack.map((index) => filaments[index].id).join())
    );
    const recovered = fitted.empiricalLuts
        .find((lut) => lut.sourceMatrixId === older.id)!
        .samples.find((sample) => !newerRecipes.has(sample.recipeFilamentIds.join()))!;
    assert.ok(recovered, 'the exhaustive earlier matrix should contain a recipe absent later');
    const prefix = matrixPrefix(older, recovered.recipeFilamentIds);

    const resolved = model.resolveAppearanceRankModel(labObj(recovered.predictedLab), fitted, prefix);

    assert.equal(resolved.empiricalMatch?.kind, 'exact');
    assert.deepEqual(resolved.empiricalMatch?.lutIds, [`empirical-lut:${older.id}`]);
    assert.deepEqual(resolved.empiricalMatch?.sampleIds, [recovered.id]);
    assert.deepEqual(resolved.lab, labObj(recovered.measuredLab));
});

test('Stack Matrix aggregation weights alignment, coverage, recency, and cross-matrix agreement', () => {
    const makeCompleted = (
        maximumSamples: number,
        createdAt: string,
        completedAt: string,
        colors: (index: number) => [number, number, number],
        alignmentInfo: { alignmentConfidence: number; alignmentMethod: 'detected' | 'manual' }
    ) =>
        completeMatrix(planMatrix(maximumSamples, {}, filaments, createdAt), (_, i) => colors(i), {
            photoName: `${createdAt}.jpg`,
            completedAt,
            alignment: { ...alignmentInfo, alignmentVerified: true },
        });
    const agreeingColor = (index: number): [number, number, number] => [80 + index, 100, 125];
    const oldest = makeCompleted(
        64,
        '2025-08-01T10:00:00.000Z',
        '2025-08-01T11:00:00.000Z',
        agreeingColor,
        { alignmentConfidence: 1, alignmentMethod: 'manual' }
    );
    const agreeing = makeCompleted(
        64,
        '2026-07-01T10:00:00.000Z',
        '2026-07-01T11:00:00.000Z',
        agreeingColor,
        { alignmentConfidence: 1, alignmentMethod: 'manual' }
    );
    const outlier = makeCompleted(
        8,
        '2026-08-01T10:00:00.000Z',
        '2026-08-01T11:00:00.000Z',
        () => [230, 20, 220],
        { alignmentConfidence: 0.2, alignmentMethod: 'detected' }
    );
    const fitted = fitMatrices([oldest, agreeing, outlier]);
    const byMatrixId = new Map(fitted.empiricalLuts.map((lut) => [lut.sourceMatrixId, lut]));
    const oldestLut = byMatrixId.get(oldest.id)!;
    const agreeingLut = byMatrixId.get(agreeing.id)!;
    const outlierLut = byMatrixId.get(outlier.id)!;

    assert.ok(oldestLut.recencyWeight < agreeingLut.recencyWeight);
    assert.ok(outlierLut.coverageWeight < agreeingLut.coverageWeight);
    assert.ok(outlierLut.alignmentWeight < agreeingLut.alignmentWeight);
    assert.ok(outlierLut.agreementWeight < agreeingLut.agreementWeight);
    assert.ok(outlierLut.matrixWeight < agreeingLut.matrixWeight);

    const outlierSample = outlierLut.samples[0];
    const agreeingSample = agreeingLut.samples.find(
        (sample) => sample.recipeFilamentIds.join() === outlierSample.recipeFilamentIds.join()
    )!;
    const prefix = matrixPrefix(agreeing, agreeingSample.recipeFilamentIds);
    const resolved = model.resolveAppearanceRankModel(
        labObj(agreeingSample.predictedLab),
        fitted,
        prefix
    );
    const tupleDistance = (
        left: { L: number; a: number; b: number },
        right: readonly [number, number, number]
    ) => Math.hypot(left.L - right[0], left.a - right[1], left.b - right[2]);

    assert.equal(resolved.empiricalMatch?.kind, 'exact');
    assert.equal(resolved.empiricalMatch?.lutIds.length, 3);
    assert.equal(resolved.empiricalMatch?.sampleIds.length, 3);
    assert.ok(
        tupleDistance(resolved.lab, agreeingSample.measuredLab) <
            tupleDistance(resolved.lab, outlierSample.measuredLab)
    );
    assert.deepEqual(resolved.exactAnchor?.targetLab, [
        resolved.lab.L,
        resolved.lab.a,
        resolved.lab.b,
    ]);
});

test('Stack Matrix aggregation combines overlapping interpolation from every compatible board', () => {
    const exhaustive = planMatrix(64, {}, filaments, '2026-06-01T09:00:00.000Z');
    const inputs: Array<[string, readonly [number, number, number]]> = [
        ['2026-07-01T10:00:00.000Z', [35, 120, 70]],
        ['2026-08-01T10:00:00.000Z', [55, 145, 90]],
    ];
    const completed = inputs.map(([createdAt, baseColor], matrixIndex) =>
        completeMatrix(
            planMatrix(8, {}, filaments, createdAt),
            (_, sampleIndex) => [
                baseColor[0] + sampleIndex,
                baseColor[1] + sampleIndex,
                baseColor[2] + sampleIndex,
            ],
            { photoName: `matrix-${matrixIndex}.jpg`, completedAt: createdAt.replace('10:00', '11:00') }
        )
    );
    const fitted = fitMatrices(completed);
    const firstLut = fitted.empiricalLuts[0];
    const measuredRecipes = new Set(
        firstLut.samples.map((sample) => sample.recipeFilamentIds.join())
    );
    const missing = exhaustive.samples
        .map((sample) => sample.stack.map((index) => filaments[index].id))
        .find((recipe) => !measuredRecipes.has(recipe.join()))!;
    const prefix = matrixPrefix(completed[0], missing);
    const nearbyBase = firstLut.samples[0].predictedLab;

    const resolved = model.resolveAppearanceRankModel(labObj(nearbyBase), fitted, prefix);

    assert.equal(resolved.empiricalMatch?.kind, 'interpolated');
    assert.equal(resolved.empiricalMatch?.lutIds.length, 2);
    assert.ok(
        completed.every((record) =>
            resolved.empiricalMatch?.sampleIds.some((sampleId) =>
                sampleId.startsWith(`${record.id}:`)
            )
        )
    );
});

test('Stack Matrix LUT interpolates nearby photographed recipes and falls back outside coverage', () => {
    const exhaustive = planMatrix(64, {}, filaments, '2026-08-07T09:00:00.000Z');
    const completed = completeMatrix(planMatrix(8), (_, index) => [
        25 + index * 2,
        145 + index * 3,
        35 + index,
    ]);
    const fitted = fitMatrices([completed]);
    const lut = fitted.empiricalLuts[0];
    const measuredRecipeKeys = new Set(
        lut.samples.map((sample) => sample.recipeFilamentIds.join())
    );
    const weights = [1, Math.sqrt(2), 2];
    const distance = (left: readonly string[], right: readonly string[]) =>
        left.reduce(
            (sum, filamentId, index) => sum + (filamentId === right[index] ? 0 : weights[index]),
            0
        ) / weights.reduce((sum, weight) => sum + weight, 0);
    const missing = exhaustive.samples
        .map((sample) => sample.stack.map((index) => filaments[index].id))
        .find(
            (recipe) =>
                !measuredRecipeKeys.has(recipe.join()) &&
                lut.samples.filter((sample) => distance(recipe, sample.recipeFilamentIds) <= 0.6)
                    .length >= 2
        )!;
    assert.ok(missing, 'the sparse matrix should leave an interpolatable recipe unmeasured');
    const prefix = matrixPrefix(completed, missing);
    const nearbyBase = labObj(lut.samples[0].predictedLab);

    const interpolated = model.resolveAppearanceRankModel(nearbyBase, fitted, prefix);
    const mismatchedSubstrate = model.resolveAppearanceRankModel(
        nearbyBase,
        fitted,
        prefix.slice(-lut.stackLayerCount)
    );
    const outside = model.resolveAppearanceRankModel({ L: 100, a: 200, b: 200 }, fitted, prefix);

    assert.equal(interpolated.empiricalMatch?.kind, 'interpolated');
    assert.ok((interpolated.empiricalMatch?.sampleIds.length ?? 0) >= 2);
    assert.notDeepEqual(interpolated.lab, nearbyBase);
    assert.equal(mismatchedSubstrate.empiricalMatch, undefined);
    assert.deepEqual(mismatchedSubstrate.lab, nearbyBase);
    assert.equal(outside.empiricalMatch, undefined);
    assert.deepEqual(outside.lab, { L: 100, a: 200, b: 200 });
});

test('Stack Matrix subset evidence applies to its full owner profile and legacy subset plans', () => {
    const subset = filaments.slice(0, 2);
    const fullFingerprint = profile.fingerprintAppearanceFilaments(filaments);
    for (const ownerProfileFingerprint of [fullFingerprint, undefined]) {
        const completed = completeMatrix(
            planMatrix(8, { ownerProfileFingerprint }, subset),
            undefined,
            {
                alignment: {
                    alignmentConfidence: 0.9,
                    alignmentMethod: 'detected',
                    alignmentVerified: true,
                },
            }
        );
        const fitted = fitMatrices([completed], filaments, {
            filamentProfileFingerprint: fullFingerprint,
        });
        assert.equal(fitted.exactAnchors.length, completed.samples.length);
        assert.equal(fitted.empiricalLuts[0].samples.length, completed.samples.length);
    }
});

test('Stack Matrix anchors ignore alignments explicitly saved as unverified', () => {
    const completed = completeMatrix(planMatrix(8), undefined, {
        alignment: {
            alignmentConfidence: 0.2,
            alignmentMethod: 'detected',
            alignmentVerified: false,
        },
    });
    const fitted = fitMatrices([completed]);

    assert.equal(fitted.exactAnchors.length, 0);
    assert.equal(fitted.empiricalLuts.length, 0);
});

test('Stack Matrix profile sanitation preserves bounded evidence and drops invalid recipes', () => {
    const completed = completeMatrix(planMatrix(8));
    const appearance = appearanceWithMatrices([completed]);
    const sanitized = profile.sanitizeAppearanceProfile(JSON.parse(JSON.stringify(appearance)));
    assert.deepEqual(sanitized?.stackMatrices, [completed]);

    const tampered = JSON.parse(JSON.stringify(appearance));
    tampered.stackMatrices[0].samples[0].stack[0] = 99;
    assert.deepEqual(profile.sanitizeAppearanceProfile(tampered)?.stackMatrices, []);
});

test('Stack Matrix retention never evicts completed evidence when a new plan is added', () => {
    const completed = Array.from({ length: 4 }, (_, index) =>
        completeMatrix(
            planMatrix(8, {}, filaments, `2026-08-0${index + 1}T10:00:00.000Z`),
            undefined,
            {
                photoName: `matrix-${index}.jpg`,
                completedAt: `2026-08-0${index + 1}T11:00:00.000Z`,
            }
        )
    );
    const appearance = appearanceWithMatrices([...completed, planMatrix(8)]);

    assert.equal(appearance.stackMatrices?.length, 5);
    assert.equal(
        appearance.stackMatrices?.filter((record) => record.status === 'complete').length,
        4
    );
    assert.equal(
        appearance.stackMatrices?.filter((record) => record.status === 'planned').length,
        1
    );
    assert.equal(
        profile
            .sanitizeAppearanceProfile(structuredClone(appearance))
            ?.stackMatrices?.filter((record) => record.status === 'complete').length,
        4
    );
});

test('Stack Matrix completion preserves reviewed alignment evidence through sanitation', () => {
    const completed = completeMatrix(planMatrix(8), undefined, {
        alignment: {
            alignmentConfidence: 0.63,
            alignmentMethod: 'manual',
            alignmentVerified: true,
        },
    });
    const appearance = appearanceWithMatrices([completed]);
    const sanitized = profile.sanitizeAppearanceProfile(structuredClone(appearance));

    assert.equal(sanitized?.stackMatrices?.[0].alignmentConfidence, 0.63);
    assert.equal(sanitized?.stackMatrices?.[0].alignmentMethod, 'manual');
    assert.equal(sanitized?.stackMatrices?.[0].alignmentVerified, true);
});

/** A photo of `record` as its plan predicts it, lying on a plain table. */
function photographBoard(
    record: StackMatrixRecord,
    {
        cell = 48,
        left = 60,
        top = 60,
        quarterTurns = 0,
        angle = 0,
        tint = [1, 1, 1],
        table = [96, 120, 96],
        mirrored = false,
        shadow = 0,
    } = {}
) {
    const size = 600;
    const { rows, columns } = record.grid;
    const span = rows + 2;
    const shaded = table.map((channel) => channel * 0.6);
    const colorAt = (row: number, column: number) => {
        const sample = record.samples.find((entry) => entry.row === row && entry.column === column);
        if (sample) return sample.predictedColor.rgb;
        const corner = [
            [-1, -1],
            [-1, columns],
            [rows, columns],
            [rows, -1],
        ].findIndex(([r, c]) => r === row && c === column);
        return corner < 0 ? [244, 242, 234] : matrix.stackMatrixMarkerColor(record, corner).rgb;
    };
    const colors = Array.from({ length: span * span }, (_, index) =>
        colorAt(Math.floor(index / span) - 1, (index % span) - 1)
    );
    const pixels = new Uint8ClampedArray(size * size * 4);
    const center = (span * cell) / 2;
    const radians = (angle * Math.PI) / 180;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const dx = x - left - center;
            const dy = y - top - center;
            let u = (dx * Math.cos(radians) + dy * Math.sin(radians) + center) / cell;
            let v = (dy * Math.cos(radians) - dx * Math.sin(radians) + center) / cell;
            for (let turn = 0; turn < quarterTurns; turn++) [u, v] = [v, span - u];
            if (mirrored) v = span - v;
            const inShadow = [u, v].every((at) => at >= shadow && at < span + shadow);
            const onBoard = u >= 0 && v >= 0 && u < span && v < span;
            const ground = inShadow ? shaded : table;
            const color = onBoard ? colors[Math.floor(v) * span + Math.floor(u)] : ground;
            pixels.set(
                [...color.map((value, channel) => value * tint[channel]), 255],
                (y * size + x) * 4
            );
        }
    }
    return { pixels, size };
}

const photoFilaments = [
    { id: 'black', color: '#101010', td: 0.3, name: 'Black' },
    { id: 'red', color: '#ef3038', td: 0.5, name: 'Red' },
    { id: 'cyan', color: '#00aeef', td: 0.7, name: 'Cyan' },
    { id: 'white', color: '#f4f2ea', td: 0.9, name: 'White' },
];

test('only an upright, complete board is accepted without a check', () => {
    // Two filaments leave the fewest marker colors to go by.
    for (const count of [2, 4]) {
        const record = planMatrix(64, { stackLayerCount: 6 }, photoFilaments.slice(0, count));
        assert.equal(record.grid.rows, record.grid.columns);
        const detect = (shot: Parameters<typeof photographBoard>[1]) => {
            const { pixels, size } = photographBoard(record, shot);
            return matrix.detectStackMatrixAlignment(pixels, size, size, record);
        };
        assert.equal(detect({}).needsReview, false, `${count} filaments, upright`);
        assert.equal(detect({ angle: 12 }).needsReview, false, `${count} filaments, tilted`);
        assert.equal(
            detect({ tint: [1, 0.82, 0.6] }).needsReview,
            false,
            `${count} filaments, warm light`
        );
        for (const quarterTurns of [1, 2, 3]) {
            const estimate = detect({ quarterTurns });
            assert.equal(estimate.method, 'detected');
            assert.equal(estimate.needsReview, true, `${count} filaments, ${quarterTurns} turns`);
        }
        for (const shot of [{ left: 200 }, { left: -120 }, { left: 240, top: 240 }]) {
            assert.equal(detect(shot).needsReview, true, `cut off at ${JSON.stringify(shot)}`);
        }
    }
});

test('a photo that does not confirm its own alignment needs a check', () => {
    const [black, red, cyan, white] = photoFilaments;
    const even = photoFilaments.map((filament) => ({ ...filament, td: 0.3 }));
    const needsCheck = (
        record: StackMatrixRecord,
        shot: Parameters<typeof photographBoard>[1],
        photographed = record
    ) => {
        const { pixels, size } = photographBoard(photographed, shot);
        const estimate = matrix.detectStackMatrixAlignment(pixels, size, size, record);
        // The outline alone looks fine in all of these.
        assert.equal(estimate.method, 'detected');
        assert.ok(estimate.confidence > 0.55 && !estimate.clipped);
        return estimate.needsReview;
    };

    // The same black twice: turned upside down, the markers look just like upright ones.
    const blackAgain = { ...black, id: 'black-2' };
    const twins = planMatrix(64, { stackLayerCount: 6 }, [black, white, red, blackAgain]);
    assert.equal(needsCheck(twins, {}), false);
    assert.equal(needsCheck(twins, { quarterTurns: 2 }), true);

    // The white border blends into a white table, and a corner lands on a light recipe.
    const onWhite = { backingFilamentId: 'white', maximumSwapCycles: 160 };
    const magenta = { ...red, id: 'magenta', color: '#ec008c' };
    const thick = { ...onWhite, maximumRecipeThickness: 0.8 };
    const bordered = planMatrix(256, thick, [white, black, magenta]);
    const placed = { cell: 460 / 18, left: 70, top: 70, angle: 4 };
    assert.equal(needsCheck(bordered, placed), false);
    assert.equal(needsCheck(bordered, { ...placed, table: [244, 242, 234] }), true);

    // A photo of another board with the same markers, and a mirrored photo.
    const board = planMatrix(64, thick, even);
    const thinner = planMatrix(64, { ...onWhite, maximumRecipeThickness: 0.32 }, even);
    const centered = { cell: 42, left: 90, top: 90 };
    assert.equal(needsCheck(board, centered), false);
    assert.equal(needsCheck(board, centered, thinner), true);
    const all = { ...thick, layerHeight: 0.2 };
    const green = { ...cyan, id: 'green', color: '#008000' };
    const yellow = { ...red, id: 'yellow', color: '#ffcc00' };
    const blue = { ...cyan, id: 'blue', color: '#4455cf' };
    const full = planMatrix(256, all, photoFilaments);
    assert.equal(full.samples.length, 256);
    const fitted = { cell: 26, left: 66, top: 66 };
    assert.equal(needsCheck(full, fitted), false);
    assert.equal(needsCheck(full, fitted, planMatrix(256, all, [black, red, green, white])), true);
    assert.equal(needsCheck(full, fitted, planMatrix(256, all, [black, yellow, blue, white])), true);
    const small = planMatrix(64, { ...onWhite, maximumRecipeThickness: 0.24 }, [black, white]);
    const dark = { cell: 60, left: 150, top: 150, table: [20, 60, 20] };
    assert.equal(needsCheck(small, dark), false);
    assert.equal(needsCheck(small, { ...dark, mirrored: true }), true);

    // A shadow pulls the lower right corner outward by half a cell.
    const small64 = planMatrix(64, thick, even);
    const shadowed = { cell: 45, left: 75, top: 75, table: [215, 214, 209], shadow: 0.6 };
    assert.equal(needsCheck(small64, { ...shadowed, shadow: 0 }), false);
    assert.equal(needsCheck(small64, shadowed), true);
});

test('a large board is read without shifting cells', () => {
    const record = planMatrix(
        2025,
        { maximumRecipeThickness: 0.8, backingFilamentId: 'white', maximumSwapCycles: 160 },
        photoFilaments.map((filament) => ({ ...filament, td: 0.3 }))
    );
    assert.equal(record.grid.columns, 45);
    const { pixels, size } = photographBoard(record, { cell: 7, left: 136, top: 136 });
    const estimate = matrix.detectStackMatrixAlignment(pixels, size, size, record);
    assert.equal(estimate.needsReview, false);
    assert.deepEqual(
        matrix.sampleStackMatrixPhoto(pixels, size, size, estimate.corners, record, false),
        record.samples.map((sample) => sample.predictedColor.rgb)
    );
});

test('a board turned 45 degrees gets usable starting corners instead of crossed ones', () => {
    const record = planMatrix(64, { stackLayerCount: 6 }, photoFilaments);
    const { pixels, size } = photographBoard(record, {
        cell: 36,
        left: 120,
        top: 120,
        angle: 45,
    });
    const { rows, columns } = record.grid;
    const estimate = matrix.detectStackMatrixAlignment(pixels, size, size, record);
    assert.equal(estimate.needsReview, true);
    assert.equal(alignment.isStackMatrixCornerLayoutValid(estimate.corners, rows, columns), true);
    // Invalid corners would also refuse every drag.
    const target = { x: estimate.corners[0].x + 10, y: estimate.corners[0].y + 10 };
    assert.deepEqual(
        alignment.constrainStackMatrixCornerMove(estimate.corners, 0, target, rows, columns),
        target
    );
});

test('a photo with unreadable cells is refused instead of recording them as black', () => {
    const record = planMatrix(64, { stackLayerCount: 6 }, photoFilaments);
    const { pixels, size } = photographBoard(record);
    const { corners } = matrix.detectStackMatrixAlignment(pixels, size, size, record);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size / 2; x++) pixels[(y * size + x) * 4 + 3] = 0;
    }
    assert.throws(
        () => matrix.sampleStackMatrixPhoto(pixels, size, size, corners, record, false),
        /Invalid Stack Matrix photo data/
    );
});

test('a board with a very long filament name survives saving and reloading', () => {
    const named = photoFilaments.map((filament) => ({ ...filament, name: 'x'.repeat(300) }));
    for (const overrides of [{}, { maximumRecipeThickness: 0.24 }]) {
        const record = completeMatrix(planMatrix(16, overrides, named));
        const saved = profile.upsertStackMatrixCalibration(undefined, record);
        const reloaded = profile.sanitizeAppearanceProfile(JSON.parse(JSON.stringify(saved)));
        assert.equal(reloaded?.stackMatrices?.length, 1);
    }
});

test('downloading a board again keeps measurements saved while it was exporting', () => {
    const planned = planMatrix();
    const older = completeMatrix(planned, undefined, {
        completedAt: '2026-08-07T12:30:00.000+02:00',
    });
    const completed = completeMatrix(planned, undefined, {
        completedAt: '2026-08-07T11:30:00.000Z',
    });
    const saved = profile.upsertStackMatrixCalibration(undefined, completed);
    const exportedAt = '2026-08-07T12:00:00.000Z';
    // The download started from the plan, or from an earlier photo in another tab.
    for (const started of [planned, older]) {
        const after = profile.upsertStackMatrixCalibration(
            saved,
            matrix.markStackMatrixExported(started, exportedAt)
        );
        assert.deepEqual(after.stackMatrices, [{ ...completed, exportedAt }]);
    }
});

test('two tabs changing the calibration of the same profile keep both changes', () => {
    const stored = (records: readonly StackMatrixRecord[], name = 'P') =>
        JSON.stringify([
            {
                id: 'p',
                name,
                version: CURRENT_PROFILE_VERSION,
                filaments,
                appearance: { ...profile.createEmptyAppearanceProfile(), stackMatrices: records },
                createdAt: 1,
                updatedAt: 1,
            },
        ]);
    /** What is stored when this tab saves `ours` before it hears that another, which also renamed the
     *  profile, saved `theirs`. */
    const boards = (
        ours: StackMatrixRecord[],
        theirs: StackMatrixRecord[],
        base: StackMatrixRecord[]
    ): StackMatrixRecord[] =>
        JSON.parse(keepProfilesAddedElsewhere(stored(ours), stored(theirs, 'Renamed'), stored(base)))[0]
            .appearance.stackMatrices;
    const plain = (records: StackMatrixRecord[]) => JSON.parse(JSON.stringify(records));

    const planned = planMatrix();
    const exportedAt = '2026-08-07T12:00:00.000Z';
    const exported = matrix.markStackMatrixExported(planned, exportedAt);
    const photo = completeMatrix(planned);
    const newerPhoto = completeMatrix(planned, undefined, {
        photoName: 'again.jpg',
        completedAt: '2026-08-07T11:30:00.000Z',
    });
    // Downloading the board again here keeps the photo saved there, and the other way around.
    assert.deepEqual(boards([exported], [photo], [planned]), plain([{ ...photo, exportedAt }]));
    assert.deepEqual(boards([photo], [exported], [planned]), plain([photo]));
    // The newer of two photos wins, whichever tab saves last.
    assert.deepEqual(boards([photo], [newerPhoto], [planned]), plain([newerPhoto]));
    assert.deepEqual(boards([newerPhoto], [photo], [planned]), plain([newerPhoto]));
    // A record taken back to its state before completion, as reopening an evaluation does, stays so.
    assert.deepEqual(boards([planned], [photo], [photo]), plain([planned]));

    // Boards added in both tabs stay, and one deleted here stays deleted.
    const other = planMatrix(6);
    const third = planMatrix(4);
    assert.deepEqual(
        boards([other], [planned, third], [planned]).map(({ id }) => id),
        [other.id, third.id]
    );
});
