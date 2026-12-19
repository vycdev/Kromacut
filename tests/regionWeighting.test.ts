import assert from 'node:assert/strict';
import test from 'node:test';

import { createCenterEdgeWeight } from '../src/lib/regionWeighting.ts';
import { clusterImageColors, deltaELab, hexToRgb, rgbToLab } from '../src/lib/autoPaint.ts';

function referenceCenterEdgeWeight(
    x: number,
    y: number,
    width: number,
    height: number,
    strength = 0.5
) {
    const centerX = width / 2;
    const centerY = height / 2;
    const maxDistance = Math.hypot(centerX, centerY);
    const nearestDistance =
        maxDistance > 0
            ? Math.hypot(
                  Math.abs(Math.floor(width / 2) - centerX),
                  Math.abs(Math.floor(height / 2) - centerY)
              ) / maxDistance
            : 0;
    const distance = maxDistance === 0 ? 0 : Math.hypot(x - centerX, y - centerY) / maxDistance;

    const denominator = 2 * (1 - Math.min(0.999, Math.max(0, strength)));
    const centerMin = Math.exp(-1 / denominator);
    const centerMax = Math.exp(-(nearestDistance ** 2 / denominator));
    const centerRange = centerMax - centerMin;
    const center =
        centerRange > 0 ? (Math.exp(-(distance ** 2 / denominator)) - centerMin) / centerRange : 1;

    const edgeMin = nearestDistance ** 1.35;
    const edgeRange = 1 - edgeMin;
    const edge = edgeRange > 0 ? (distance ** 1.35 - edgeMin) / edgeRange : 1;
    return { center, edge };
}

test('combined center and edge weights match the radial reference formula across image sizes', () => {
    const out = { center: 0, edge: 0 };
    for (const [width, height] of [
        [1, 1],
        [4, 4],
        [5, 3],
        [16, 9],
        [127, 96],
    ]) {
        const combined = createCenterEdgeWeight(width, height);
        for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 7))) {
            for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 7))) {
                combined(x, y, out);
                const expected = referenceCenterEdgeWeight(x, y, width, height);
                assert.ok(Math.abs(out.center - expected.center) < 1e-12);
                assert.ok(Math.abs(out.edge - expected.edge) < 1e-12);
            }
        }
    }
});

test('center and edge weights favor opposite image regions', () => {
    const combined = createCenterEdgeWeight(9, 9);
    const center = { center: 0, edge: 0 };
    const corner = { center: 0, edge: 0 };
    combined(4, 4, center);
    combined(0, 0, corner);

    assert.ok(center.center > corner.center, 'center mode should favor the center');
    assert.ok(corner.edge > center.edge, 'edge mode should favor the border');
});

test('center weight strength of one remains finite', () => {
    const combined = createCenterEdgeWeight(4, 4, 1);
    const out = { center: 0, edge: 0 };
    for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
            combined(x, y, out);
            assert.ok(Number.isFinite(out.center) && out.center >= 0 && out.center <= 1);
            assert.ok(Number.isFinite(out.edge) && out.edge >= 0 && out.edge <= 1);
        }
    }
});

test('spatial color totals prioritize a center disc or an edge border as selected', () => {
    const width = 25;
    const height = 25;
    const spatialWeightFor = createCenterEdgeWeight(width, height);
    const weights = { center: 0, edge: 0 };
    let redCenter = 0;
    let blueCenter = 0;
    let redEdge = 0;
    let blueEdge = 0;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const isRedCenterDisc = Math.hypot(x - width / 2, y - height / 2) <= 9;
            spatialWeightFor(x, y, weights);
            if (isRedCenterDisc) {
                redCenter += weights.center;
                redEdge += weights.edge;
            } else {
                blueCenter += weights.center;
                blueEdge += weights.edge;
            }
        }
    }

    const redLab = rgbToLab(hexToRgb('#ff0000'));
    const blueLab = rgbToLab(hexToRgb('#0000ff'));
    const weightFor = (clusters: ReturnType<typeof clusterImageColors>, lab: typeof redLab) =>
        clusters.reduce((best, cluster) =>
            deltaELab(cluster, lab) < deltaELab(best, lab) ? cluster : best
        ).weight;

    const centerClusters = clusterImageColors(
        [
            { hex: '#ff0000', count: redCenter },
            { hex: '#0000ff', count: blueCenter },
        ],
        2,
        0.1
    );
    const edgeClusters = clusterImageColors(
        [
            { hex: '#ff0000', count: redEdge },
            { hex: '#0000ff', count: blueEdge },
        ],
        2,
        0.1
    );

    assert.ok(
        weightFor(centerClusters, redLab) > weightFor(centerClusters, blueLab),
        'center mode should rank the red center disc above the blue border'
    );
    assert.ok(
        weightFor(edgeClusters, blueLab) > weightFor(edgeClusters, redLab),
        'edge mode should rank the blue border above the red center disc'
    );
});
