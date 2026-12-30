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
    serializeAppearanceProfile,
} from '../src/lib/appearanceProfile.ts';
import {
    appearanceForFilaments,
    buildProfileExportSnapshot,
    createProfile,
    importProfiles,
} from '../src/lib/profileManager.ts';
import type { Filament } from '../src/types/index.ts';
import { compatibleStackMatrices } from '../src/lib/appearanceModel.ts';
import { fitAutoPaintAppearanceModel } from '../src/lib/autoPaintInputs.ts';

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
    // Saved projects refer to these ids: they must never change. New palettes may join them.
    const former: Record<string, number> = {
        'sup_bambu-pla-basic': 30,
        'sup_elegoo-pla-rfid': 15,
        'sup_polymaker-panchroma-basic': 28,
        'sup_prusament-petg-solid': 13,
        'sup_prusament-pla-solid': 20,
        'sup_sunlu-pla-classic': 15,
    };
    for (const [id, count] of Object.entries(former)) {
        const palette = SUPPLIER_PALETTES.find((p) => p.id === id);
        assert.equal(palette?.colors.length, count, id);
        const entry = COMMUNITY_INDEX.palettes.find((p) => p.id === id)!;
        assert.equal(new URL(entry.meta.source.url).protocol, 'https:', id);
        assert.ok(entry.meta.manufacturerUrl, id);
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

test('removing black keeps only U1 measurements printable with the remaining filaments', () => {
    const profile = downloadCommunityProfile('snapmaker/snapspeed-pla/u1-four-color');
    const original = JSON.stringify(profile.appearance);
    const filaments = profile.filaments.filter((f) => f.color !== '#000000');
    const selected = appearanceForFilaments(profile, structuredClone(filaments));
    const serialized = serializeAppearanceProfile(selected);
    assert.ok(serialized);
    const request = {
        filaments,
        appearance: JSON.parse(serialized),
        layerHeight: 0.08,
        firstLayerHeight: 0.2,
    };
    const { empiricalLuts } = fitAutoPaintAppearanceModel(request);
    const ids = new Set(filaments.map((f) => f.id));
    assert.deepEqual(new Set(empiricalLuts.map((lut) => lut.backingFilamentId)), ids);
    assert.equal(
        empiricalLuts.reduce((sum, lut) => sum + lut.samples.length, 0),
        1557
    );
    for (const lut of empiricalLuts) {
        assert.ok(lut.filamentIds.every((id) => ids.has(id)));
        assert.ok(
            lut.samples.every((sample) => sample.recipeFilamentIds.every((id) => ids.has(id)))
        );
    }
    assert.equal(
        fitAutoPaintAppearanceModel({ ...request, layerHeight: 0.12 }).empiricalLuts.length,
        0
    );
    assert.equal(JSON.stringify(profile.appearance), original);
    assert.equal(
        appearanceForFilaments(profile, structuredClone(profile.filaments)),
        profile.appearance
    );
    assert.equal(buildProfileExportSnapshot(profile, filaments, true).appearance, undefined);
});

test('a subset cannot revive stale matrix data or apply it to a changed filament', () => {
    const profile = downloadCommunityProfile('snapmaker/snapspeed-pla/u1-four-color');
    const [white, black, yellow] = profile.filaments;
    assert.equal(
        appearanceForFilaments(profile, [white, { ...yellow, td: yellow.td + 0.1 }]),
        undefined
    );
    assert.equal(appearanceForFilaments(profile, [white, { ...yellow, id: 'foreign' }]), undefined);
    assert.equal(appearanceForFilaments(profile, [white, white]), undefined);
    assert.equal(appearanceForFilaments(profile, []), undefined);
    const stale = {
        ...profile,
        filaments: profile.filaments.map((f) => (f === black ? { ...f, td: f.td + 0.1 } : f)),
    };
    assert.equal(appearanceForFilaments(stale, [white, yellow]), undefined);
});

test('a board measured before a filament was added still counts without that filament', () => {
    const measured = downloadCommunityProfile('snapmaker/snapspeed-pla/u1-four-color');
    const added = { id: 'added-later', color: '#00FF00', td: 0.5 };
    // Not in the order of the board, which older boards are matched by.
    const earlier = [...measured.filaments].reverse();
    const appearance = structuredClone(measured.appearance);
    assert.ok(appearance?.stackMatrices);
    for (const matrix of appearance.stackMatrices) {
        matrix.process.filamentProfileFingerprint = fingerprintAppearanceFilaments(earlier);
    }
    const boards = (filaments: Filament[]) =>
        appearanceForFilaments(
            { ...measured, appearance, filaments: [...filaments, added] },
            structuredClone(filaments)
        )?.stackMatrices?.length ?? 0;
    assert.equal(boards(earlier), appearance.stackMatrices.length);
    const [first, ...others] = earlier;
    assert.equal(boards([{ ...first, td: first.td + 0.1 }, ...others]), 0);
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
