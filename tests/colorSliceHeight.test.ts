import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
    MAX_COLOR_SLICE_HEIGHT,
    printableFirstLayerHeight,
    printLayerStartingAt,
    reconcileColorSliceHeight,
    snapColorSliceHeight,
} from '../src/lib/colorSliceHeight.ts';
import { reconcileColorOrder } from '../src/lib/colorOrder.ts';
import { withViteTestServer } from './helpers/viteModule.ts';

const cases = [
    { layer: 0.08, first: 0.2, height: 0.28, swapLayer: 3 },
    { layer: 0.08, first: 0.2, height: 0.52, swapLayer: 6 },
    { layer: 0.2, first: 0.3, height: 0.7, swapLayer: 4 },
    { layer: 0.1, first: 0.25, height: 0.35, swapLayer: 3 },
    { layer: 0.08, first: 0.24, height: 0.4, swapLayer: 4 },
    { layer: 0.2, first: 0.2, height: 0.6, swapLayer: 4 },
];

test('repeated swatch reconciliation preserves the first-layer offset and display order', () => {
    const dark = { hex: '#000000', a: 255 },
        light = { hex: '#ffffff', a: 255 };
    for (const { layer, first, height } of cases) {
        let previous = [dark, light],
            heights = [layer, height],
            order = [1, 0];
        for (let iteration = 0; iteration < 20; iteration++) {
            // Swap storage order; the first displayed color must still be white.
            const filtered = [...previous].reverse().map((s) => ({ ...s }));
            const nextOrder = reconcileColorOrder(filtered, previous, order);
            const nextHeights = filtered.map((swatch, index) =>
                reconcileColorSliceHeight(
                    heights[previous.findIndex((s) => s.hex === swatch.hex)],
                    layer,
                    first,
                    index === nextOrder[0]
                )
            );
            assert.equal(filtered[nextOrder[0]].hex, light.hex);
            assert.equal(
                nextHeights[nextOrder[0]],
                height,
                `iteration ${iteration}: ${layer}/${first}`
            );
            assert.equal(nextHeights[nextOrder[1]], layer);
            previous = filtered;
            heights = nextHeights;
            order = nextOrder;
        }
    }
});

test('other colors retain ordinary layer rounding and missing colors keep their minimum', () => {
    for (const layer of [0.08, 0.1, 0.2, 0.3]) {
        for (const height of [0, 0.01, 0.12, 0.28, 0.35, 0.52, 0.7, 9.9, 12]) {
            const old = Number(
                Math.max(
                    layer,
                    Math.min(10, Math.round(Math.max(layer, Math.min(10, height)) / layer) * layer)
                ).toFixed(8)
            );
            assert.equal(reconcileColorSliceHeight(height, layer, 0.25, false), old);
        }
    }
    assert.equal(reconcileColorSliceHeight(undefined, 0.08, 0.2, true), 0.2);
    assert.equal(reconcileColorSliceHeight(undefined, 0.08, 0.2, false), 0.08);
    assert.equal(reconcileColorSliceHeight(0.2, 0.2, 0.08, true), 0.2);
    assert.equal(reconcileColorSliceHeight(undefined, 0, 0.2, true), 0.2);
});

test('capped heights stay on the layer grid at or below 10 mm', () => {
    const settings = [
        { layer: 0.08, first: 0.19 },
        { layer: 0.08, first: 0.25 },
        { layer: 0.12, first: 0.2 },
        { layer: 0.15, first: 0.2 },
        { layer: 0.2, first: 0.3 },
        { layer: 0.07, first: 0.1 },
        { layer: 0.08, first: 0.2 },
    ];
    for (const { layer, first } of settings) {
        for (const isFirst of [true, false]) {
            const origin = isFirst ? Math.max(layer, first) : 0;
            const label = `${layer}/${first} ${isFirst ? 'first' : 'later'}`;
            for (const height of [9.97, 10, 10.02, 12]) {
                // Reconciliation clamps first; normalization snaps its result again on the
                // next render. Both must agree on one value at or below the cap.
                const reconciled = reconcileColorSliceHeight(height, layer, first, isFirst);
                assert.ok(reconciled <= MAX_COLOR_SLICE_HEIGHT, `${label}: ${reconciled}`);
                assert.equal(snapColorSliceHeight(reconciled, layer, first, isFirst), reconciled);
                const steps = (reconciled - origin) / layer;
                assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `${label}: ${reconciled}`);
                // It is the last step: one more layer would pass the cap.
                assert.ok(reconciled + layer > MAX_COLOR_SLICE_HEIGHT + 1e-6, label);
                assert.ok(
                    snapColorSliceHeight(height, layer, first, isFirst) <= MAX_COLOR_SLICE_HEIGHT,
                    label
                );
            }
        }
    }
    // The issue's example: 0.19 + 122 × 0.08 mm, not the 10.03 mm the next step would give.
    assert.equal(reconcileColorSliceHeight(10, 0.08, 0.19, true), 9.95);
    assert.equal(snapColorSliceHeight(10, 0.08, 0.19, true), 9.95);
    // An exact 10 mm step is kept.
    assert.equal(reconcileColorSliceHeight(10, 0.08, 0.24, true), 10);
    assert.equal(snapColorSliceHeight(10, 0.08, 0, false), 10);
});

test('snapping keeps ordinary rounding and each grid minimum', () => {
    assert.equal(snapColorSliceHeight(0.49, 0.08, 0.25, true), 0.49);
    assert.equal(snapColorSliceHeight(0.52, 0.08, 0.25, true), 0.49);
    assert.equal(snapColorSliceHeight(0.1, 0.08, 0.25, true), 0.25);
    assert.equal(snapColorSliceHeight(0.21, 0.08, 0.25, false), 0.24);
    assert.equal(snapColorSliceHeight(0.01, 0.08, 0.25, false), 0.08);
    assert.equal(snapColorSliceHeight(0.35, 0.2, 0.1, true), 0.4);
});

test('manual swap plans stay on the layer following the preserved first color', async () => {
    await withViteTestServer(async (server) => {
        const { useSwapPlan } = (await server.ssrLoadModule(
            '/src/hooks/useSwapPlan.ts'
        )) as typeof import('../src/hooks/useSwapPlan.ts');
        for (const { layer, first, height, swapLayer } of cases) {
            let plan!: ReturnType<typeof useSwapPlan>;
            function Probe() {
                plan = useSwapPlan({
                    colorOrder: [1, 0],
                    colorSliceHeights: [
                        layer,
                        reconcileColorSliceHeight(height, layer, first, true),
                    ],
                    filtered: [
                        { hex: '#000000', a: 255 },
                        { hex: '#ffffff', a: 255 },
                    ],
                    layerHeight: layer,
                    slicerFirstLayerHeight: first,
                    paintMode: 'manual',
                });
                return null;
            }
            renderToStaticMarkup(createElement(Probe));
            const swap = plan.swapPlan[1];
            assert.equal(swap.type, 'swap');
            if (swap.type !== 'swap') throw new Error('Missing swap');
            assert.equal(swap.layer, swapLayer);
            assert.ok(Math.abs(swap.height - (height + layer)) < 1e-8);
            assert.equal(swap.swatch.hex, '#000000');
        }
    });
});

test('a first layer thinner than the layer height keeps colors, the slicer grid and swaps aligned (#195)', async () => {
    const settings = [
        { layer: 0.3, first: 0.1 },
        { layer: 0.2, first: 0.08 },
        { layer: 0.12, first: 0 },
        { layer: 0.08, first: 0.2 },
    ];
    await withViteTestServer(async (server) => {
        const { useSwapPlan } = (await server.ssrLoadModule(
            '/src/hooks/useSwapPlan.ts'
        )) as typeof import('../src/hooks/useSwapPlan.ts');
        const near = (a: number, b: number) => Math.abs(a - b) < 1e-8;
        for (const { layer, first } of settings) {
            // The first layer the model is built on and the 3MF gives the slicer.
            const printable = printableFirstLayerHeight(layer, first);
            assert.equal(printable, Math.max(layer, first));
            // Slicer layer n (1-based) starts here.
            const slicerLayerBottom = (n: number) => (n === 1 ? 0 : printable + (n - 2) * layer);
            for (const requested of [0, 0.05, 0.3, 0.35, 0.62, 1.01]) {
                const firstColor = reconcileColorSliceHeight(requested, layer, first, true);
                // The color boundary is a slicer layer boundary.
                const steps = (firstColor - printable) / layer;
                assert.ok(steps > -1e-9 && near(steps, Math.round(steps)), `${layer}/${first}`);
                const boundaries = [firstColor, firstColor + layer, firstColor + 3 * layer];
                for (const boundary of boundaries) {
                    const n = printLayerStartingAt(boundary, layer, first);
                    assert.ok(near(slicerLayerBottom(n), boundary), `${boundary} → layer ${n}`);
                }
                for (const paintMode of ['manual', 'autopaint'] as const) {
                    let plan!: ReturnType<typeof useSwapPlan>;
                    function Probe() {
                        plan = useSwapPlan({
                            colorOrder: [0, 1, 2],
                            colorSliceHeights: [firstColor, layer, 2 * layer],
                            filtered: ['#000000', '#ffffff', '#ff0000'].map((hex) => ({
                                hex,
                                a: 255,
                            })),
                            layerHeight: layer,
                            slicerFirstLayerHeight: first,
                            paintMode,
                            autoPaintResult:
                                paintMode === 'autopaint'
                                    ? ({
                                          layers: [
                                              [0, firstColor],
                                              [firstColor, firstColor + layer],
                                              [firstColor + layer, firstColor + 3 * layer],
                                          ].map(([startHeight, endHeight], i) => ({
                                              filamentColor: ['#000000', '#ffffff', '#ff0000'][i],
                                              startHeight,
                                              endHeight,
                                          })),
                                      } as never)
                                    : undefined,
                        });
                        return null;
                    }
                    renderToStaticMarkup(createElement(Probe));
                    const swaps = plan.swapPlan.filter((entry) => entry.type === 'swap');
                    assert.deepEqual(
                        swaps.map((swap) => slicerLayerBottom(swap.layer).toFixed(6)),
                        boundaries.slice(0, 2).map((b) => b.toFixed(6)),
                        `${paintMode} ${layer}/${first}: swap layers start at the boundaries`
                    );
                }
            }
        }
        // The issue's example: a 0.10 mm first layer under 0.30 mm layers. The slicer now
        // starts at 0.30 mm, the first color ends there, and the swap is at layer 2.
        assert.equal(reconcileColorSliceHeight(undefined, 0.3, 0.1, true), 0.3);
        assert.equal(printLayerStartingAt(0.3, 0.3, 0.1), 2);
        assert.equal(printLayerStartingAt(0.6, 0.3, 0.1), 3);
    });
});
