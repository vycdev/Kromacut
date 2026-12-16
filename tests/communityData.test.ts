import test from 'node:test';
import assert from 'node:assert/strict';

import {
    COMMUNITY_INDEX,
    SUPPLIER_PALETTES,
    downloadCommunityProfile,
} from './helpers/communityData.ts';
import {
    fingerprintAppearanceFilaments,
    fingerprintCompletedAppearanceEvidence,
} from '../src/lib/appearanceProfile.ts';
import {
    buildProfileExportSnapshot,
    createProfile,
    importProfiles,
} from '../src/lib/profileManager.ts';
import { compatibleStackMatrices } from '../src/lib/appearanceModel.ts';

// Pinned against Bambu Lab's official "Filament Hex Code Table" PDF
// (retrieved 2026-08-05, 30 colors). A typo or dropped color fails loudly.
const BAMBU_PLA_BASIC: Array<[string, string]> = [
    ['Jade White', '#FFFFFF'],
    ['Beige', '#F7E6DE'],
    ['Light Gray', '#D1D3D5'],
    ['Silver', '#A6A9AA'],
    ['Gray', '#8E9089'],
    ['Magenta', '#EC008C'],
    ['Pink', '#F55A74'],
    ['Hot Pink', '#F5547C'],
    ['Orange', '#FF6A13'],
    ['Pumpkin Orange', '#FF9016'],
    ['Gold', '#E4BD68'],
    ['Sunflower Yellow', '#FEC600'],
    ['Yellow', '#F4EE2A'],
    ['Bright Green', '#BECF00'],
    ['Bambu Green', '#00AE42'],
    ['Mistletoe Green', '#3F8E43'],
    ['Bronze', '#847D48'],
    ['Cocoa Brown', '#6F5034'],
    ['Brown', '#9D432C'],
    ['Maroon Red', '#9D2235'],
    ['Red', '#C12E1F'],
    ['Turquoise', '#00B1B7'],
    ['Cyan', '#0086D6'],
    ['Blue', '#0A2989'],
    ['Cobalt Blue', '#0056B8'],
    ['Purple', '#5E43B7'],
    ['Indigo Purple', '#482960'],
    ['Blue Grey', '#5B6579'],
    ['Dark Gray', '#545454'],
    ['Black', '#000000'],
];

test('Bambu PLA Basic matches the official hex chart exactly', () => {
    const palette = SUPPLIER_PALETTES.find((p) => p.id === 'sup_bambu-pla-basic');
    assert.ok(palette);
    assert.deepEqual(
        palette.colors.map((hex, i) => [palette.colorNames?.[i], hex]),
        BAMBU_PLA_BASIC
    );
});

test('supplier palettes moved out of the app with their ids, colors and provenance', () => {
    // Saved projects refer to these ids: they must never change.
    assert.deepEqual(SUPPLIER_PALETTES.map((p) => p.id).sort(), [
        'sup_bambu-pla-basic',
        'sup_elegoo-pla-rfid',
        'sup_polymaker-panchroma-basic',
        'sup_prusament-petg-solid',
        'sup_prusament-pla-solid',
        'sup_sunlu-pla-classic',
    ]);
    assert.deepEqual(Object.fromEntries(SUPPLIER_PALETTES.map((p) => [p.id, p.colors.length])), {
        'sup_bambu-pla-basic': 30,
        'sup_elegoo-pla-rfid': 15,
        'sup_polymaker-panchroma-basic': 28,
        'sup_prusament-petg-solid': 13,
        'sup_prusament-pla-solid': 20,
        'sup_sunlu-pla-classic': 15,
    });
    for (const entry of COMMUNITY_INDEX.palettes) {
        assert.equal(new URL(entry.meta.source.url).protocol, 'https:', entry.id);
        assert.ok(entry.meta.manufacturerUrl, entry.id);
    }
});

test('the estimated Bambu profile keeps the former template hiding distances', () => {
    const profile = downloadCommunityProfile('bambu-lab/pla-basic/chart-estimated');
    const bambu = SUPPLIER_PALETTES.find((p) => p.id === 'sup_bambu-pla-basic')!;
    assert.deepEqual(
        profile.filaments.map((f) => f.color),
        bambu.colors
    );
    assert.ok(profile.filaments.every((f) => f.brand === 'Bambu Lab' && !f.calibration));
    // Users copied these HDs into saved profiles; they must not drift.
    assert.deepEqual(
        profile.filaments.map((f) => f.td),
        [
            0.71, 0.63, 0.58, 0.41, 0.36, 0.22, 0.34, 0.33, 0.37, 0.5, 0.54, 0.58, 0.65, 0.57, 0.39,
            0.34, 0.38, 0.24, 0.25, 0.2, 0.24, 0.44, 0.37, 0.21, 0.29, 0.26, 0.17, 0.28, 0.22, 0.08,
        ]
    );
    assert.equal(
        COMMUNITY_INDEX.profiles.find((p) => p.id === 'bambu-lab/pla-basic/chart-estimated')?.meta
            .kind,
        'estimated'
    );
});

test('the U1 profile fits all four measured backings at the calibrated layer height', () => {
    const profile = downloadCommunityProfile('snapmaker/snapspeed-pla/u1-four-color');
    const { filaments, appearance } = profile;
    assert.ok(appearance);
    assert.deepEqual(
        filaments.map((f) => f.color),
        ['#ffffff', '#000000', '#f7c100', '#ff0000']
    );
    const context = {
        filaments,
        filamentProfileFingerprint: fingerprintAppearanceFilaments(filaments),
        layerHeight: 0.08,
        firstLayerHeight: 0.2,
        transitionOpacity: 0.8,
    };
    const matrices = compatibleStackMatrices(appearance, context);
    assert.deepEqual(matrices.map((m) => m.backingFilamentIndex).sort(), [0, 1, 2, 3]);
    for (const matrix of matrices) {
        assert.equal(matrix.samples.filter((s) => s.measuredColor).length, 1024);
        assert.equal(matrix.photoName, undefined);
    }
    // The same evidence the built-in template carried.
    assert.equal(
        fingerprintCompletedAppearanceEvidence(appearance),
        'completed-appearance-evidence-v1-53fe02ec63c8512e'
    );
    assert.equal(compatibleStackMatrices(appearance, { ...context, layerHeight: 0.12 }).length, 0);
});

test('a downloaded U1 profile keeps its measurements only for unchanged filaments', () => {
    const profile = downloadCommunityProfile('snapmaker/snapspeed-pla/u1-four-color');
    const { filaments } = profile;
    const exported = buildProfileExportSnapshot(profile, filaments, false);
    assert.deepEqual(importProfiles([], [exported]).imported[0].appearance, profile.appearance);
    const edited = filaments.map((f) => ({ ...f, td: f.td + 0.1 }));
    assert.equal(createProfile('Edited', edited).appearance, undefined);
    assert.equal(buildProfileExportSnapshot(profile, edited, true).appearance, undefined);
});
