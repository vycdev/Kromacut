import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createCenterEdgeWeight } from '../../src/lib/regionWeighting.ts';
import { reconcileColorOrder } from '../../src/lib/colorOrder.ts';
import { hexLuminance } from '../../src/lib/colorUtils.ts';
import * as autoPaint from '../../src/lib/autoPaint.ts';

const EXPECTED_RESULTS = {
    mappingChecksum: 318102.0000000021,
    mappingFingerprint: 'cef19f725dcc5a4c129e16b920ef8869024a34007eecadc5c18bcc98b67f957a',
    separationChecksum: 3976968.6013628603,
    separationFingerprint: 'ce971640c030a07f5c1a295f1385d9eb2bd55428c5d15e2b07f296a368b0a86a',
    spatialChecksum: 808586.5285891531,
    colorOrderChecksum: 11453245440,
    exact: {
        iterations: 1956,
        score: 43.380070698822756,
        order: ['blue', 'red', 'white', 'yellow', 'green', 'black'],
        layerCount: 20,
        finalStackFingerprint: 'final-stack-v1-22d64836801bce0d',
    },
} as const;

const palette = Array.from({ length: 160 }, (_, index) => {
    const phase = index / 17;
    return {
        height: 0.16 + index * 0.08,
        lab: {
            L: 20 + index * 0.42,
            a: Math.sin(phase) * 42,
            b: Math.cos(phase * 0.83) * 38,
        },
        rgb: { r: index % 256, g: (index * 3) % 256, b: (index * 7) % 256 },
    };
});
const targets = Array.from({ length: 128 }, (_, index) => ({
    L: 18 + ((index * 37) % 72),
    a: -45 + ((index * 53) % 90),
    b: -42 + ((index * 29) % 84),
    weight: 1 + (index % 11),
}));

// Warm V8 before measuring the mapping loop.
const mappingReference = autoPaint.mapTargetsToPrintablePalette(palette, targets);
let mappingChecksum = 0;
const mappingIterations = 30;
const mappingStartedAt = performance.now();
for (let iteration = 0; iteration < mappingIterations; iteration++) {
    const mapped = autoPaint.mapTargetsToPrintablePalette(palette, targets);
    for (const entry of mapped) {
        mappingChecksum += entry.paletteIndex + entry.projectedHeight;
    }
}
const mappingElapsedMs = performance.now() - mappingStartedAt;

autoPaint.mapTargetsWithSeparation(palette, targets, 25);
let separationChecksum = 0;
const separationIterations = 30;
const separationStartedAt = performance.now();
for (let iteration = 0; iteration < separationIterations; iteration++) {
    const separated = autoPaint.mapTargetsWithSeparation(palette, targets, 25);
    separationChecksum +=
        separated.report.assignedDistinctColorCount * 1_000 +
        separated.report.unacceptableColorCount * 10 +
        separated.report.maximumDeltaE;
    for (const entry of separated.mappedTargets) {
        separationChecksum += entry.paletteIndex + entry.projectedHeight;
    }
}
const separationElapsedMs = performance.now() - separationStartedAt;

const separationWorkspace = autoPaint.createSequenceScoringWorkspace();
autoPaint.mapTargetsWithSeparation(palette, targets, 25, separationWorkspace.separation);
let separationWorkspaceChecksum = 0;
const separationWorkspaceStartedAt = performance.now();
for (let iteration = 0; iteration < separationIterations; iteration++) {
    const separated = autoPaint.mapTargetsWithSeparation(
        palette,
        targets,
        25,
        separationWorkspace.separation
    );
    separationWorkspaceChecksum +=
        separated.report.assignedDistinctColorCount * 1_000 +
        separated.report.unacceptableColorCount * 10 +
        separated.report.maximumDeltaE;
    for (const entry of separated.mappedTargets) {
        separationWorkspaceChecksum += entry.paletteIndex + entry.projectedHeight;
    }
}
const separationWorkspaceElapsedMs = performance.now() - separationWorkspaceStartedAt;

const filaments = [
    { id: 'black', color: '#101010', td: 0.32 },
    { id: 'blue', color: '#1458c0', td: 0.34 },
    { id: 'red', color: '#c52b28', td: 0.3 },
    { id: 'yellow', color: '#f3c51e', td: 0.28 },
    { id: 'white', color: '#f4f1e8', td: 0.42 },
    { id: 'green', color: '#258247', td: 0.36 },
];
const imageSwatches = targets.slice(0, 32).map((target, index) => ({
    hex: autoPaint.rgbToHex({
        r: (index * 47 + 23) % 256,
        g: (index * 83 + 61) % 256,
        b: (index * 31 + 107) % 256,
    }),
    count: target.weight,
}));
const exactStartedAt = performance.now();
const exactResult = autoPaint.generateAutoLayers(
    filaments,
    imageSwatches,
    0.08,
    0.16,
    undefined,
    true,
    false,
    {
        algorithm: 'exact',
        cachingEnabled: false,
        maxExtraRepeats: 0,
        seed: 0x4b524f4d,
    }
);
const exactElapsedMs = performance.now() - exactStartedAt;

const spatialWidth = 1024;
const spatialHeight = 768;
// Legacy separate Math.hypot center + edge closures kept inline for benchmark comparison.
const legacyCenterX = spatialWidth / 2;
const legacyCenterY = spatialHeight / 2;
const legacyMaxDist = Math.hypot(legacyCenterX, legacyCenterY);
const legacyNearest =
    Math.hypot(
        Math.abs(Math.floor(spatialWidth / 2) - legacyCenterX),
        Math.abs(Math.floor(spatialHeight / 2) - legacyCenterY)
    ) / legacyMaxDist;
const legacyCenterMin = Math.exp(-1);
const legacyCenterRange = Math.exp(-(legacyNearest ** 2)) - legacyCenterMin;
const legacyEdgeMin = legacyNearest ** 1.35;
const legacyEdgeRange = 1 - legacyEdgeMin;
const centerWeight = (x: number, y: number) =>
    (Math.exp(-((Math.hypot(x - legacyCenterX, y - legacyCenterY) / legacyMaxDist) ** 2)) -
        legacyCenterMin) /
    legacyCenterRange;
const edgeWeight = (x: number, y: number) =>
    ((Math.hypot(x - legacyCenterX, y - legacyCenterY) / legacyMaxDist) ** 1.35 - legacyEdgeMin) /
    legacyEdgeRange;
let separateSpatialChecksum = 0;
const separateSpatialStartedAt = performance.now();
for (let y = 0; y < spatialHeight; y++) {
    for (let x = 0; x < spatialWidth; x++) {
        separateSpatialChecksum += centerWeight(x, y) + edgeWeight(x, y);
    }
}
const separateSpatialElapsedMs = performance.now() - separateSpatialStartedAt;

const centerEdgeWeight = createCenterEdgeWeight(spatialWidth, spatialHeight);
const spatialOut = { center: 0, edge: 0 };
let combinedSpatialChecksum = 0;
const combinedSpatialStartedAt = performance.now();
for (let y = 0; y < spatialHeight; y++) {
    for (let x = 0; x < spatialWidth; x++) {
        centerEdgeWeight(x, y, spatialOut);
        combinedSpatialChecksum += spatialOut.center + spatialOut.edge;
    }
}
const combinedSpatialElapsedMs = performance.now() - combinedSpatialStartedAt;

const orderSize = 4096;
const orderSwatches = Array.from({ length: orderSize }, (_, index) => ({
    hex: `#${index.toString(16).padStart(6, '0')}`,
    a: 255,
}));
const previousOrder = Array.from({ length: orderSize }, (_, index) => orderSize - index - 1);
const legacyOrderStartedAt = performance.now();
const legacyOrder: number[] = [];
for (const previousIndex of previousOrder) {
    const swatch = orderSwatches[previousIndex];
    const index = orderSwatches.findIndex(
        (candidate) => candidate.hex === swatch.hex && candidate.a === swatch.a
    );
    if (index !== -1 && !legacyOrder.includes(index)) legacyOrder.push(index);
}
const legacyRemaining: number[] = [];
for (let index = 0; index < orderSwatches.length; index++) {
    if (!legacyOrder.includes(index)) legacyRemaining.push(index);
}
legacyRemaining.sort(
    (left, right) => hexLuminance(orderSwatches[left].hex) - hexLuminance(orderSwatches[right].hex)
);
legacyOrder.push(...legacyRemaining);
const legacyOrderElapsedMs = performance.now() - legacyOrderStartedAt;

const indexedOrderStartedAt = performance.now();
const indexedOrder = reconcileColorOrder(orderSwatches, orderSwatches, previousOrder);
const indexedOrderElapsedMs = performance.now() - indexedOrderStartedAt;

const ordinarySeparation = autoPaint.mapTargetsWithSeparation(palette, targets, 25);
const workspaceSeparation = autoPaint.mapTargetsWithSeparation(
    palette,
    targets,
    25,
    separationWorkspace.separation
);
const mappingFingerprint = fingerprintJson(mappingReference);
const separationFingerprint = fingerprintJson(ordinarySeparation);
assert.deepEqual(
    workspaceSeparation,
    ordinarySeparation,
    'Reusable separation workspace changed mapping output'
);
assertApproximatelyEqual(
    mappingChecksum,
    EXPECTED_RESULTS.mappingChecksum,
    'Printable-palette mapping checksum changed'
);
assert.equal(
    mappingFingerprint,
    EXPECTED_RESULTS.mappingFingerprint,
    'Printable-palette mapping output changed'
);
assertApproximatelyEqual(
    separationChecksum,
    EXPECTED_RESULTS.separationChecksum,
    'Separation mapping checksum changed'
);
assert.equal(
    separationFingerprint,
    EXPECTED_RESULTS.separationFingerprint,
    'Separation mapping output changed'
);
assertApproximatelyEqual(
    separationWorkspaceChecksum,
    separationChecksum,
    'Reusable separation workspace checksum changed'
);
assertApproximatelyEqual(
    separateSpatialChecksum,
    EXPECTED_RESULTS.spatialChecksum,
    'Separate spatial-weight checksum changed'
);
assertApproximatelyEqual(
    combinedSpatialChecksum,
    separateSpatialChecksum,
    'Combined spatial weighting changed center/edge results'
);
assert.deepEqual(indexedOrder, legacyOrder, 'Indexed color reconciliation changed ordering');
const legacyOrderChecksum = legacyOrder.reduce(
    (checksum, index, position) => checksum + index * (position + 1),
    0
);
const indexedOrderChecksum = indexedOrder.reduce(
    (checksum, index, position) => checksum + index * (position + 1),
    0
);
assert.equal(legacyOrderChecksum, EXPECTED_RESULTS.colorOrderChecksum);
assert.equal(indexedOrderChecksum, legacyOrderChecksum);
assert.equal(exactResult.optimizerMetadata?.iterations, EXPECTED_RESULTS.exact.iterations);
assertApproximatelyEqual(
    exactResult.optimizerMetadata?.score ?? Number.NaN,
    EXPECTED_RESULTS.exact.score,
    'Exact optimizer score changed'
);
assert.deepEqual(exactResult.filamentOrder, EXPECTED_RESULTS.exact.order);
assert.equal(exactResult.finalStack.layers.length, EXPECTED_RESULTS.exact.layerCount);
assert.equal(
    exactResult.finalStack.fingerprint,
    EXPECTED_RESULTS.exact.finalStackFingerprint,
    'Exact final-stack fingerprint changed'
);

console.log(
    JSON.stringify(
        {
            mapping: {
                paletteColors: palette.length,
                targets: targets.length,
                iterations: mappingIterations,
                elapsedMs: mappingElapsedMs,
                checksum: mappingChecksum,
                fingerprint: mappingFingerprint,
            },
            separationMapping: {
                paletteColors: palette.length,
                targets: targets.length,
                iterations: separationIterations,
                elapsedMs: separationElapsedMs,
                checksum: separationChecksum,
                fingerprint: separationFingerprint,
            },
            separationWorkspaceMapping: {
                paletteColors: palette.length,
                targets: targets.length,
                iterations: separationIterations,
                elapsedMs: separationWorkspaceElapsedMs,
                checksum: separationWorkspaceChecksum,
            },
            exact: {
                filaments: filaments.length,
                iterations: exactResult.optimizerMetadata?.iterations,
                elapsedMs: exactElapsedMs,
                score: exactResult.optimizerMetadata?.score,
                order: exactResult.filamentOrder,
                layerCount: exactResult.finalStack.layers.length,
                finalStackFingerprint: exactResult.finalStack.fingerprint,
            },
            spatialWeights: {
                pixels: spatialWidth * spatialHeight,
                separateElapsedMs: separateSpatialElapsedMs,
                combinedElapsedMs: combinedSpatialElapsedMs,
                separateChecksum: separateSpatialChecksum,
                combinedChecksum: combinedSpatialChecksum,
            },
            colorOrder: {
                colors: orderSize,
                legacyElapsedMs: legacyOrderElapsedMs,
                indexedElapsedMs: indexedOrderElapsedMs,
                legacyChecksum: legacyOrderChecksum,
                indexedChecksum: indexedOrderChecksum,
            },
        },
        null,
        2
    )
);

function assertApproximatelyEqual(actual: number, expected: number, message: string): void {
    const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-9);
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
        `${message}: expected ${expected} ± ${tolerance}, received ${actual}`
    );
}

function fingerprintJson(value: unknown): string {
    return createHash('sha256')
        .update(JSON.stringify(normalizeFingerprintValue(value)))
        .digest('hex');
}

function normalizeFingerprintValue(value: unknown): unknown {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? Math.round(value * 1e9) / 1e9 : String(value);
    }
    if (Array.isArray(value)) return value.map(normalizeFingerprintValue);
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
                .sort(([left], [right]) => left.localeCompare(right))
                .map(([key, child]) => [key, normalizeFingerprintValue(child)])
        );
    }
    return value;
}
