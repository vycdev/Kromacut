import test from 'node:test';
import assert from 'node:assert/strict';

import { REFERENCE_FILAMENTS, SUPPLIER_PALETTES } from './helpers/communityData.ts';
import { deltaE2000 } from '../src/lib/colorDifference.ts';
import { replaceImageColors } from '../src/lib/replaceImageColors.ts';
import {
    FILAMENT_SUGGESTION_LIMIT,
    choicesForImage,
    filamentBrands,
    filamentChoicePalette,
    filamentMaterials,
    filamentReplacements,
    findFilament,
    rankFilaments,
    referenceFilamentsFromPalettes,
    resolveFilamentChoices,
    setFilamentChoice,
    updateFilamentMatchState,
} from '../src/lib/filamentMatch.ts';
import type { ReferenceFilament } from '../src/types/index.ts';

const rgb = (hex: string): [number, number, number] => {
    const value = parseInt(hex.slice(1, 7), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

test('downloaded supplier palettes become the catalog, each color under a stable ID', () => {
    const expected = SUPPLIER_PALETTES.flatMap((palette) =>
        palette.colors.map((hex) => [hex, palette.supplier!.brand, palette.supplier!.material])
    );
    assert.deepEqual(
        REFERENCE_FILAMENTS.map((f) => [f.hex, f.brand, f.material]),
        expected
    );
    assert.equal(new Set(REFERENCE_FILAMENTS.map((f) => f.id)).size, REFERENCE_FILAMENTS.length);
    for (const f of REFERENCE_FILAMENTS) {
        // IDs name the color, never its position in a set.
        assert.doesNotMatch(f.id, /\/\d+$/, f.id);
        assert.ok(['PLA', 'PETG'].includes(f.material), f.id);
    }
    assert.deepEqual(filamentMaterials(REFERENCE_FILAMENTS), ['PLA', 'PETG']);
    assert.deepEqual([...filamentBrands(REFERENCE_FILAMENTS)].sort(), [
        'Bambu Lab',
        'ELEGOO',
        'Polymaker',
        'Prusament',
        'SUNLU',
    ]);
});

test('only downloaded supplier palettes, and only their enabled colors, are searched', () => {
    const [bambu] = SUPPLIER_PALETTES;
    const mine = { ...bambu, id: 'mine', supplier: undefined };
    assert.deepEqual(referenceFilamentsFromPalettes([mine]), []);
    const trimmed = referenceFilamentsFromPalettes([{ ...bambu, disabledColors: [0] }]);
    assert.equal(trimmed.length, bambu.colors.length - 1);
    assert.ok(!trimmed.some((f) => f.id === 'bambu-pla-basic/jade-white'));
    assert.ok(trimmed.some((f) => f.id === 'bambu-pla-basic/red'));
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

    // Keyed by the exact opaque color the choice was made on.
    assert.deepEqual(filamentReplacements(choices, REFERENCE_FILAMENTS), {
        '#ff0000ff': '#C12E1F',
        '#00ff00ff': '#06924D',
        '#0000ffff': '#C12E1F',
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

test('the same hex from two brands is one saved palette color', () => {
    const choices = {
        '#101010': 'bambu-pla-basic/black',
        '#050505': 'sunlu-pla-classic/black',
        '#202020': 'elegoo-pla-rfid/black',
        '#fafafa': 'sunlu-pla-classic/white',
    };
    assert.deepEqual(filamentChoicePalette(choices, REFERENCE_FILAMENTS), {
        colors: ['#000000', '#FFFFFF'],
        names: ['Bambu Lab PLA Basic · Black', 'SUNLU PLA Classic · White'],
    });
});

test('Apply and the preview swap only the exact opaque color a choice was made on', () => {
    const replacements = filamentReplacements(
        { '#ff0000': 'bambu-pla-basic/blue' },
        REFERENCE_FILAMENTS
    );
    // Opaque red, semi-transparent red (another swatch), transparent red, opaque green.
    const pixels = new Uint8ClampedArray([
        255, 0, 0, 255, 255, 0, 0, 128, 255, 0, 0, 0, 0, 255, 0, 255,
    ]);
    replaceImageColors(pixels, replacements);
    assert.deepEqual(
        [...pixels],
        [10, 41, 137, 255, 255, 0, 0, 128, 255, 0, 0, 0, 0, 255, 0, 255]
    );
    // A 6-digit key still matches that RGB at any visible alpha, keeping each pixel's alpha.
    const rgbOnly = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 128, 255, 0, 0, 0]);
    replaceImageColors(rgbOnly, { '#FF0000': '#0A2989' });
    assert.deepEqual([...rgbOnly], [10, 41, 137, 255, 10, 41, 137, 128, 255, 0, 0, 0]);
});

test('matcher state from another image is dropped before any change', () => {
    const first = {};
    const second = {};
    let state = updateFilamentMatchState(null, first, (prev) => ({
        ...prev,
        open: '#ff0000',
    }));
    state = updateFilamentMatchState(state, first, (prev) => ({
        ...prev,
        choices: setFilamentChoice(prev.choices, '#ff0000', 'bambu-pla-basic/red'),
    }));
    assert.deepEqual(state, {
        image: first,
        open: '#ff0000',
        choices: { '#ff0000': 'bambu-pla-basic/red' },
    });
    // An edit, Undo or a new file is a new image: what a change sees starts empty and closed.
    const seen: unknown[] = [];
    const next = updateFilamentMatchState(state, second, (prev) => {
        seen.push(prev);
        return { ...prev, open: '#00ff00' };
    });
    assert.deepEqual(seen, [{ choices: {}, open: null }]);
    assert.deepEqual(next, { image: second, open: '#00ff00', choices: {} });
    assert.deepEqual(choicesForImage(state, second), {});
});
