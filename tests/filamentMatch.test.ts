import test from 'node:test';
import assert from 'node:assert/strict';

import { REFERENCE_FILAMENTS, SUPPLIER_SETS } from '../src/data/supplierFilaments.ts';
import { deltaE2000 } from '../src/lib/colorDifference.ts';
import {
    FILAMENT_SUGGESTION_LIMIT,
    choicesForImage,
    filamentBrands,
    filamentChoicePalette,
    filamentMaterials,
    filamentReplacements,
    findFilament,
    rankFilaments,
    resolveFilamentChoices,
    setFilamentChoice,
} from '../src/lib/filamentMatch.ts';
import type { ReferenceFilament } from '../src/types/index.ts';

const rgb = (hex: string): [number, number, number] => {
    const value = parseInt(hex.slice(1, 7), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

test('the reference catalog keeps every supplier color under its stable catalog ID', () => {
    const expected = SUPPLIER_SETS.flatMap((set) =>
        set.filaments.map((f) => [f.id, f.hex, set.brand, set.line, set.material])
    );
    assert.deepEqual(
        REFERENCE_FILAMENTS.map((f) => [f.id, f.hex, f.brand, f.line, f.material]),
        expected
    );
    assert.equal(new Set(REFERENCE_FILAMENTS.map((f) => f.id)).size, REFERENCE_FILAMENTS.length);
    for (const f of REFERENCE_FILAMENTS) {
        // IDs name the color, never its position in a set.
        assert.doesNotMatch(f.id, /\/\d+$/, f.id);
        assert.ok(['PLA', 'PETG'].includes(f.material), f.id);
    }
    assert.deepEqual(filamentMaterials(REFERENCE_FILAMENTS), ['PLA', 'PETG']);
    assert.deepEqual(filamentBrands(REFERENCE_FILAMENTS), [
        'Bambu Lab',
        'Polymaker',
        'Prusament',
        'SUNLU',
        'ELEGOO',
    ]);
});

test('suggestions are the ten closest reference colors by CIEDE2000, closest first', () => {
    for (const target of ['#c12e20', '#3a7bd5', '#f0f0f0', '#123456', '#000000']) {
        const ranked = rankFilaments(target, REFERENCE_FILAMENTS);
        assert.equal(ranked.length, FILAMENT_SUGGESTION_LIMIT);
        const brute = REFERENCE_FILAMENTS.map((filament) => ({
            id: filament.id,
            deltaE: deltaE2000(rgb(target), rgb(filament.hex)),
        })).sort((a, b) => a.deltaE - b.deltaE || (a.id < b.id ? -1 : 1));
        assert.deepEqual(
            ranked.map((s) => s.filament.id),
            brute.slice(0, FILAMENT_SUGGESTION_LIMIT).map((s) => s.id),
            target
        );
        for (let i = 0; i < ranked.length; i++) {
            assert.ok(Math.abs(ranked[i].deltaE - brute[i].deltaE) < 1e-9, target);
            if (i) assert.ok(ranked[i - 1].deltaE <= ranked[i].deltaE, target);
        }
    }
});

test('an exact reference color ranks first at ΔE 0, and ties break by ID, not catalog order', () => {
    const [first] = rankFilaments('#0A2989', REFERENCE_FILAMENTS);
    assert.equal(first.filament.id, 'bambu-pla-basic/blue');
    assert.equal(first.deltaE, 0);

    // Prusament Anthracite Grey is the same hex in PLA and PETG.
    const reversed = [...REFERENCE_FILAMENTS].reverse();
    const forward = rankFilaments('#3F4647', REFERENCE_FILAMENTS, {}, 2).map((s) => s.filament.id);
    const backward = rankFilaments('#3f4647ff', reversed, {}, 2).map((s) => s.filament.id);
    assert.deepEqual(forward, [
        'prusament-petg-solid/anthracite-grey',
        'prusament-pla-solid/anthracite-grey',
    ]);
    assert.deepEqual(backward, forward);
    assert.deepEqual(rankFilaments('not a color', REFERENCE_FILAMENTS), []);
});

test('brand and material filters only rank matching filaments', () => {
    const prusa = rankFilaments('#ff8800', REFERENCE_FILAMENTS, { brand: 'Prusament' });
    assert.equal(prusa.length, FILAMENT_SUGGESTION_LIMIT);
    assert.ok(prusa.every((s) => s.filament.brand === 'Prusament'));

    const petg = rankFilaments('#ff8800', REFERENCE_FILAMENTS, { material: 'PETG' });
    assert.ok(petg.length > 0);
    assert.ok(petg.every((s) => s.filament.material === 'PETG'));
    assert.equal(petg[0].filament.id, 'prusament-petg-solid/prusa-orange');

    // Both filters at once: only 13 Prusament PETG colors exist, so fewer than ten can come back.
    const both = rankFilaments(
        '#ff8800',
        REFERENCE_FILAMENTS,
        {
            brand: 'Prusament',
            material: 'PETG',
        },
        20
    );
    assert.equal(both.length, 13);
    assert.ok(
        both.every((s) => s.filament.brand === 'Prusament' && s.filament.material === 'PETG')
    );

    assert.deepEqual(
        rankFilaments('#ff8800', REFERENCE_FILAMENTS, { brand: 'Bambu Lab', material: 'PETG' }),
        []
    );
    // A cleared filter (null) means every brand again.
    assert.deepEqual(
        rankFilaments('#ff8800', REFERENCE_FILAMENTS, { brand: null, material: null }),
        rankFilaments('#ff8800', REFERENCE_FILAMENTS)
    );
});

test('choices are stored by stable filament ID and survive a reordered or extended catalog', () => {
    let choices = setFilamentChoice({}, '#FF0000', 'bambu-pla-basic/red');
    choices = setFilamentChoice(choices, '#00ff00ff', 'polymaker-panchroma-basic/green');
    choices = setFilamentChoice(choices, '#0000ff', 'bambu-pla-basic/red');
    assert.deepEqual(choices, {
        '#ff0000': 'bambu-pla-basic/red',
        '#00ff00': 'polymaker-panchroma-basic/green',
        '#0000ff': 'bambu-pla-basic/red',
    });

    const shuffled: ReferenceFilament[] = [
        {
            id: 'new-brand/red',
            name: 'Red',
            hex: '#FE0000',
            brand: 'New',
            line: 'PLA',
            material: 'PLA',
        },
        ...[...REFERENCE_FILAMENTS].reverse(),
    ];
    const resolve = (catalog: readonly ReferenceFilament[]) =>
        resolveFilamentChoices(choices, catalog).map(({ from, filament }) => [from, filament.hex]);
    assert.deepEqual(resolve(shuffled), resolve(REFERENCE_FILAMENTS));
    assert.deepEqual(resolve(REFERENCE_FILAMENTS), [
        ['#ff0000', '#C12E1F'],
        ['#00ff00', '#06924D'],
        ['#0000ff', '#C12E1F'],
    ]);
    assert.equal(findFilament(shuffled, 'bambu-pla-basic/red')?.name, 'Red');

    // An ID the catalog no longer has is dropped instead of pointing at another filament.
    const stale = { ...choices, '#123456': 'retired-set/old-color' };
    assert.equal(resolveFilamentChoices(stale, REFERENCE_FILAMENTS).length, 3);

    assert.deepEqual(filamentReplacements(choices, REFERENCE_FILAMENTS), {
        '#ff0000': '#C12E1F',
        '#00ff00': '#06924D',
        '#0000ff': '#C12E1F',
    });
    // The same filament twice is one palette color.
    assert.deepEqual(filamentChoicePalette(choices, REFERENCE_FILAMENTS), {
        colors: ['#C12E1F', '#06924D'],
        names: ['Bambu Lab PLA Basic · Red', 'Polymaker Panchroma Basic PLA · Green'],
    });

    // Clearing one color, and a choice equal to the image color changes no pixels.
    assert.deepEqual(setFilamentChoice(choices, '#00FF00', null), {
        '#ff0000': 'bambu-pla-basic/red',
        '#0000ff': 'bambu-pla-basic/red',
    });
    assert.deepEqual(
        filamentReplacements({ '#c12e1f': 'bambu-pla-basic/red' }, REFERENCE_FILAMENTS),
        {}
    );
});

test('choices belong to the image they were made on', () => {
    const image = {};
    const choices = { '#ff0000': 'bambu-pla-basic/red' };
    assert.equal(choicesForImage({ image, choices }, image), choices);
    assert.deepEqual(choicesForImage({ image, choices }, {}), {});
    assert.deepEqual(choicesForImage(null, image), {});
});
