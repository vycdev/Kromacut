import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLAT_PAINT_CARRIER_GROUP } from '../src/lib/flatPaint.ts';
import {
    filamentGrams,
    filamentMeters,
    filamentVolumes,
    meshVolume,
} from '../src/lib/filamentUse.ts';

/** A closed box from (0, 0, z) with outward faces. */
function box(width: number, depth: number, z: number, height: number) {
    const positions: number[] = [];
    for (const pz of [z, z + height])
        for (const py of [0, depth]) for (const px of [0, width]) positions.push(px, py, pz);
    // prettier-ignore
    const indices = [
        0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4,
        2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5,
    ];
    return { positions, indices };
}

test('a mesh holds the volume of its solid wherever it stands', () => {
    const { positions, indices } = box(20, 10, 3, 0.2);
    assert.ok(Math.abs(meshVolume(positions, indices) - 40) < 1e-9);
});

test('layers of one filament add up, lowest filament first', () => {
    const volumes = filamentVolumes([
        { ...box(10, 10, 0.4, 0.2), userData: { baseZ: 0.4 }, color: '#FFFFFF' },
        {
            ...box(10, 10, 0, 0.2),
            userData: { baseZ: 0, kromacutPreviewFilamentHex: '#101010' },
            color: '#403020',
        },
        {
            ...box(10, 10, 0.2, 0.2),
            userData: { baseZ: 0.2, kromacutFilamentHex: '#101010' },
            color: '#706050',
        },
        {
            ...box(10, 10, 0, 0.1),
            userData: {
                baseZ: 0,
                kromacutFilamentHex: '#ffffff',
                kromacutExportGroup: FLAT_PAINT_CARRIER_GROUP,
            },
            color: '#ffffff',
        },
    ]);
    assert.deepEqual(
        volumes.map(({ hex, carrier, volume }) => [hex, carrier, Number(volume.toFixed(6))]),
        [
            ['#101010', false, 40],
            ['#ffffff', true, 10],
            ['#ffffff', false, 20],
        ]
    );
});

test('a kilogram of 1.75 mm PLA is about 335 m', () => {
    const volume = 1000 / 1.24 / 0.001;
    assert.ok(Math.abs(filamentGrams(volume) - 1000) < 1e-6);
    assert.ok(Math.abs(filamentMeters(volume) - 335.28) < 0.01);
});
