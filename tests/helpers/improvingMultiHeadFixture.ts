import assert from 'node:assert/strict';
import type { AutoPaintResult } from '../../src/lib/autoPaint.ts';
import { generateAutoLayers, rgbToHex, rgbToLab } from '../../src/lib/autoPaint.ts';
import { buildColorStack, expandZonesToPrinterLayers } from '../../src/lib/multiHeadAnalysis.ts';
import { runMultiHeadLayerAnalysisColorFirst } from '../../src/lib/multiHeadAnalysisColorFirst.ts';
import type { ThreeDControlsStateShape } from '../../src/types/index.ts';

/**
 * A two-filament Auto-paint build with a fixed alternating stack, whose
 * multi-head analysis has improving windows, and the state built from it.
 */
export function improvingAnalysisFixture() {
    const filaments = [
        { id: 'dark', color: '#363636', td: 0.66 },
        { id: 'light', color: '#e8e8e8', td: 1.1 },
    ];
    const swatches = ['#0b0b0b', '#2e2e2e', '#7d7d7d', '#ababab', '#c2c2c2', '#aa7755'].map(
        (hex, i) => ({ hex, count: 1, edgeWeight: i === 5 ? 0 : 1 })
    );
    const seed = generateAutoLayers(
        filaments,
        swatches.map((swatch) => ({ hex: swatch.hex, count: swatch.edgeWeight })),
        0.25,
        0.25
    );
    // A fixed alternating stack guarantees improving windows without depending
    // on the optimizer's choice of base order or repeated filament runs.
    const sequence = [0, 1, 0, 1, 0];
    const zones = sequence.map((fi, i) => ({
        filamentId: filaments[fi].id,
        filamentColor: filaments[fi].color,
        filamentTd: filaments[fi].td,
        startHeight: i * 0.25,
        endHeight: (i + 1) * 0.25,
        idealThickness: 0.25,
        actualThickness: 0.25,
    }));
    const result: AutoPaintResult = {
        ...seed,
        layers: zones,
        transitionZones: zones,
        totalHeight: 1.25,
        finalStack: {
            ...seed.finalStack,
            totalHeight: 1.25,
            layers: zones.map((zone, i) => ({
                ...seed.finalStack.layers[0],
                ...zone,
                zoneIndex: i,
                thickness: 0.25,
            })),
            targetMappings: seed.finalStack.targetMappings.map((mapping, i) => ({
                ...mapping,
                projectedHeight: (i + 1) * 0.25,
            })),
        },
    };
    const layers = expandZonesToPrinterLayers(result, filaments, 0.25, 0.25);
    const colors = buildColorStack(layers);
    // Normal-stack predictions must describe this fixed stack, not the seed's.
    result.finalStack.targetMappings = result.finalStack.targetMappings.map((mapping, i) => {
        const rgb = colors[i];
        return {
            ...mapping,
            predictedColor: {
                ...mapping.predictedColor,
                hex: rgbToHex(rgb),
                rgb: [Math.round(rgb.r), Math.round(rgb.g), Math.round(rgb.b)],
            },
        };
    });
    result.finalStack.palette = colors.map((rgb, i) => {
        const lab = rgbToLab(rgb);
        return {
            ...seed.finalStack.palette[0],
            index: i,
            height: (i + 1) * 0.25,
            surfaceEligible: true,
            predictedColor: {
                ...seed.finalStack.palette[0].predictedColor,
                hex: rgbToHex(rgb),
                rgb: [rgb.r, rgb.g, rgb.b],
            },
            predictedLab: [lab.L, lab.a, lab.b],
        };
    });
    const analysis = runMultiHeadLayerAnalysisColorFirst(
        filaments,
        result,
        swatches,
        0.25,
        0.25,
        4,
        'balanced'
    );
    assert.ok(analysis.windows.length > 0, 'the fixture must produce an improving layout');
    const state: ThreeDControlsStateShape = {
        layerHeight: 0.25,
        slicerFirstLayerHeight: 0.25,
        colorOrder: sequence.map((_, i) => i),
        colorSliceHeights: sequence.map(() => 0.25),
        filteredSwatches: filaments.map((filament) => ({ hex: filament.color, a: 255 })),
        pixelSize: 0.1,
        filaments,
        paintMode: 'autopaint',
        autoPaintResult: result,
        multiHeadMode: true,
        multiHeadCount: 4,
    };
    return { state, analysis, swatches, layers, colors };
}
