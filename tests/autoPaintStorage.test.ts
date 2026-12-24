import assert from 'node:assert/strict';
import test from 'node:test';

import {
    AUTOPAINT_SCHEMA_VERSION,
    AUTOPAINT_STORAGE_KEY,
    loadAutoPaintPersisted,
    parseAutoPaintPersisted,
    pickAutoPaintPersisted,
    sameAutoPaintPersisted,
    saveAutoPaintPersisted,
    serializeAutoPaintPersisted,
    type AutoPaintPersisted,
} from '../src/lib/autoPaintStorage.ts';
import {
    DEFAULT_AUTO_PAINT_SETTINGS,
    readStoredBuildSettings,
    SAVED_BUILD_SETTING_FALLBACKS,
    STORED_BUILD_SETTING_KEYS,
} from '../src/lib/buildSettings.ts';
import { SEPARATION_MAX_DELTA_E } from '../src/lib/autoPaint.ts';
import { DEFAULT_MAX_FILAMENTS_PER_LAYER } from '../src/lib/regionStacks.ts';
import { needsLegacyTdMigration, TD_MIGRATION_VERSION } from '../src/lib/profileManager.ts';
import { readProjectState } from '../src/lib/projectFile.ts';

const calibration = {
    opacityLayers: 5,
    layerHeight: 0.08,
    firstLayerHeight: 0.16,
    td: [0.068, 0.354, 0.373] as [number, number, number],
    tdSingleValue: 0.373,
    jnd: 2,
    baseColor: '#000000',
    confidence: 0.8,
    basis: 'frontlit' as const,
    calibrationDate: '2026-07-02T00:00:00.000Z',
    filamentColor: '#00b8c4',
};

const everySetting: AutoPaintPersisted = {
    filaments: [
        { id: 'white', color: '#ffffff', td: 0.5, name: 'White', brand: 'Acme' },
        { id: 'cyan', color: '#00b8c4', td: 0.373, calibration },
    ],
    paintMode: 'manual',
    autoPaintMaxHeight: 3.2,
    calibrationLayerHeight: 0.08,
    optimizerAlgorithm: 'thorough',
    optimizerSeed: 1234,
    regionWeightingMode: 'center',
    importantAreaStrength: 70,
    enhancedColorMatch: true,
    keepShading: false,
    preserveSeparation: true,
    separationMaxDeltaE: 12.5,
    failOnSeparationError: false,
    maxRepeatedSwaps: 6,
    transitionOpacity: 0.95,
    heightDithering: false,
    ditherLineWidth: 0.5,
    omitAtRiskPixels: true,
    flatPaint: true,
    flatPaintFaceUp: true,
    regionStacks: true,
    regionStacksMaxFilaments: 6,
    multiHeadMode: false,
    multiHeadCount: 5,
    multiHeadSearchDepth: 'thorough',
    multiHeadColorMode: 'color',
    fillerFilamentId: 'white',
    baseFilamentId: 'cyan',
};

test('every Auto-paint setting round-trips through its stored record', () => {
    const raw = serializeAutoPaintPersisted(everySetting);
    assert.equal(JSON.parse(raw).schemaVersion, AUTOPAINT_SCHEMA_VERSION);
    assert.deepEqual(parseAutoPaintPersisted(raw), everySetting);
    // The stored record carries exactly the persisted keys.
    assert.deepEqual(
        Object.keys(JSON.parse(raw)).sort(),
        ['schemaVersion', ...STORED_BUILD_SETTING_KEYS].sort()
    );
});

test('a schema v1 record migrates its tds and legacy fields once', () => {
    const v1 = JSON.stringify({
        filaments: [
            { id: 'red', color: '#ff0000', td: 4 },
            { id: 'white', color: '#ffffff', td: 1.1 },
            { id: 'cyan', color: '#00b8c4', td: 3, calibration },
        ],
        autoPaintEnabled: false,
        allowRepeatedSwaps: true,
        optimizerAlgorithm: 'genetic',
    });
    const loaded = parseAutoPaintPersisted(v1);
    assert.ok(loaded);
    // Uncalibrated tds move to the frontlit scale; calibrated ones take their measured scalar.
    assert.deepEqual(
        loaded.filaments.map((filament) => filament.td),
        [0.4, 0.11, 0.373]
    );
    assert.equal(loaded.paintMode, 'manual');
    assert.equal(loaded.maxRepeatedSwaps, 4);
    assert.equal(loaded.optimizerAlgorithm, 'deep');

    // Saved again, the record is v2 and loading it does not scale the tds a second time.
    const again = parseAutoPaintPersisted(serializeAutoPaintPersisted(loaded));
    assert.deepEqual(again?.filaments, loaded.filaments);

    // The legacy switches off map to their off values.
    const off = parseAutoPaintPersisted(
        JSON.stringify({ filaments: [], autoPaintEnabled: true, allowRepeatedSwaps: false })
    );
    assert.equal(off?.paintMode, 'autopaint');
    assert.equal(off?.maxRepeatedSwaps, 0);
    // A current value wins over its legacy switch.
    const current = parseAutoPaintPersisted(
        JSON.stringify({
            filaments: [],
            paintMode: 'manual',
            autoPaintEnabled: true,
            maxRepeatedSwaps: 8,
            allowRepeatedSwaps: true,
        })
    );
    assert.equal(current?.paintMode, 'manual');
    assert.equal(current?.maxRepeatedSwaps, 8);
});

test('profiles and the Auto-paint record share one td-migration gate', () => {
    assert.equal(TD_MIGRATION_VERSION, 2);
    assert.equal(needsLegacyTdMigration(1), true);
    assert.equal(needsLegacyTdMigration(TD_MIGRATION_VERSION), false);
    // A later schema must never re-scale v2 tds.
    assert.equal(needsLegacyTdMigration(3), false);
    for (const schemaVersion of [2, 3]) {
        const loaded = parseAutoPaintPersisted(
            JSON.stringify({ schemaVersion, filaments: [{ id: 'red', color: '#ff0000', td: 0.4 }] })
        );
        assert.equal(loaded?.filaments[0].td, 0.4);
    }
    const nonNumeric = parseAutoPaintPersisted(
        JSON.stringify({ schemaVersion: '2', filaments: [{ id: 'red', color: '#ff0000', td: 4 }] })
    );
    assert.equal(nonNumeric?.filaments[0].td, 0.4);
});

test('missing fields load as their defaults, or as the older ones they were saved with', () => {
    const loaded = parseAutoPaintPersisted(JSON.stringify({ schemaVersion: 2, filaments: [] }));
    assert.deepEqual(loaded, {
        filaments: [],
        paintMode: 'autopaint',
        autoPaintMaxHeight: undefined,
        calibrationLayerHeight: undefined,
        optimizerAlgorithm: 'balanced',
        optimizerSeed: undefined,
        regionWeightingMode: undefined,
        importantAreaStrength: 50,
        enhancedColorMatch: false,
        keepShading: false,
        preserveSeparation: false,
        separationMaxDeltaE: SEPARATION_MAX_DELTA_E,
        failOnSeparationError: true,
        maxRepeatedSwaps: 0,
        transitionOpacity: 0.9,
        heightDithering: false,
        ditherLineWidth: undefined,
        omitAtRiskPixels: false,
        flatPaint: false,
        flatPaintFaceUp: false,
        regionStacks: false,
        regionStacksMaxFilaments: DEFAULT_MAX_FILAMENTS_PER_LAYER,
        multiHeadMode: false,
        multiHeadCount: 4,
        multiHeadSearchDepth: 'balanced',
        multiHeadColorMode: 'luminance',
        fillerFilamentId: null,
        baseFilamentId: null,
    });
    const saved = { ...DEFAULT_AUTO_PAINT_SETTINGS, ...SAVED_BUILD_SETTING_FALLBACKS };
    for (const [key, value] of Object.entries(saved)) {
        assert.deepEqual(loaded?.[key as keyof AutoPaintPersisted], value, key);
    }
});

test('out-of-range and mistyped values fall back to defaults while the rest load', () => {
    const loaded = parseAutoPaintPersisted(
        JSON.stringify({
            schemaVersion: 2,
            filaments: [
                { id: 'ok', color: '#123456', td: 0.3 },
                null,
                { id: 'no-td', color: '#000000' },
                { id: 'negative', color: '#000000', td: -1 },
                'garbage',
            ],
            paintMode: 'sometimes',
            autoPaintMaxHeight: -5,
            calibrationLayerHeight: 'tall',
            optimizerSeed: 'seven',
            regionWeightingMode: 'diagonal',
            enhancedColorMatch: 'yes',
            keepShading: 1,
            separationMaxDeltaE: 500,
            failOnSeparationError: 0,
            maxRepeatedSwaps: 3,
            transitionOpacity: 0.5,
            ditherLineWidth: 50,
            multiHeadMode: 1,
            multiHeadCount: 99,
            multiHeadSearchDepth: 'forever',
            multiHeadColorMode: 7,
            regionStacksMaxFilaments: 99,
            fillerFilamentId: 42,
            baseFilamentId: '',
            optimizerAlgorithm: 5,
        })
    );
    assert.ok(loaded);
    assert.deepEqual(loaded.filaments, [{ id: 'ok', color: '#123456', td: 0.3 }]);
    assert.equal(loaded.paintMode, 'autopaint');
    assert.equal(loaded.autoPaintMaxHeight, undefined);
    assert.equal(loaded.calibrationLayerHeight, undefined);
    assert.equal(loaded.optimizerSeed, undefined);
    assert.equal(loaded.regionWeightingMode, undefined);
    assert.equal(loaded.enhancedColorMatch, false);
    assert.equal(loaded.keepShading, false);
    assert.equal(loaded.separationMaxDeltaE, SEPARATION_MAX_DELTA_E);
    assert.equal(loaded.failOnSeparationError, true);
    assert.equal(loaded.maxRepeatedSwaps, 0);
    assert.equal(loaded.transitionOpacity, 0.9);
    assert.equal(loaded.ditherLineWidth, undefined);
    assert.equal(loaded.multiHeadMode, false);
    assert.equal(loaded.multiHeadCount, 4);
    assert.equal(loaded.multiHeadSearchDepth, 'balanced');
    assert.equal(loaded.multiHeadColorMode, 'luminance');
    assert.equal(loaded.regionStacksMaxFilaments, DEFAULT_MAX_FILAMENTS_PER_LAYER);
    assert.equal(loaded.fillerFilamentId, null);
    assert.equal(loaded.baseFilamentId, null);
    assert.equal(loaded.optimizerAlgorithm, 'balanced');

    // Whole-number settings are rounded; duplicate filament ids are repaired, not dropped.
    const rounded = parseAutoPaintPersisted(
        JSON.stringify({
            filaments: [
                { id: 'a', color: '#000000', td: 0.2 },
                { id: 'a', color: '#ffffff', td: 0.5 },
            ],
            schemaVersion: 2,
            multiHeadCount: 3.4,
            optimizerSeed: 7.6,
        })
    );
    assert.equal(rounded?.multiHeadCount, 3);
    // The optimizer truncates a fractional seed (`seed >>> 0`).
    assert.equal(rounded?.optimizerSeed, 7);
    assert.deepEqual(
        rounded?.filaments.map((filament) => filament.id),
        ['a', 'a-2']
    );
});

test('garbage and foreign records load as nothing saved', () => {
    for (const raw of [null, '', '{', 'null', '42', '"text"', '[]', '{}', '{"filaments":{}}']) {
        assert.equal(parseAutoPaintPersisted(raw), null, String(raw));
    }
});

test('load and save use the stored key and survive unavailable storage', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const data = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: (key: string) => data.get(key) ?? null,
            setItem: (key: string, value: string) => data.set(key, value),
        },
    });
    try {
        assert.equal(AUTOPAINT_STORAGE_KEY, 'kromacut.autopaint.v1');
        assert.equal(loadAutoPaintPersisted(), null);
        assert.equal(saveAutoPaintPersisted(everySetting), true);
        assert.ok(data.has(AUTOPAINT_STORAGE_KEY));
        assert.deepEqual(loadAutoPaintPersisted(), everySetting);

        Object.defineProperty(globalThis, 'localStorage', {
            configurable: true,
            value: {
                getItem: () => {
                    throw new Error('denied');
                },
                setItem: () => {
                    throw new Error('quota');
                },
            },
        });
        assert.equal(loadAutoPaintPersisted(), null);
        assert.equal(saveAutoPaintPersisted(everySetting), false);
    } finally {
        if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
        else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
});

test('picking and comparing persisted fields ignores the rest of the 3D state', () => {
    const state = { ...everySetting, colorOrder: [1, 0], layerHeight: 0.2 };
    const picked = pickAutoPaintPersisted(state);
    assert.deepEqual(picked, everySetting);
    const rebuilt = { ...state, colorOrder: [] };
    assert.equal(sameAutoPaintPersisted(picked, rebuilt), true);
    assert.equal(sameAutoPaintPersisted(picked, { ...state, flatPaint: false }), false);
});

test('.kproj files and local storage read settings through the same validation', () => {
    const input = {
        multiHeadCount: 99,
        optimizerSeed: 12,
        regionWeightingMode: 'edge',
        ditherLineWidth: 0.6,
        transitionOpacity: 0.8,
        allowRepeatedSwaps: true,
        optimizerAlgorithm: 'genetic',
        heightDithering: 'no',
        fillerFilamentId: 'f1',
    };
    const fromProject = readProjectState({ working3D: input }).working3D;
    assert.deepEqual(fromProject, readStoredBuildSettings(input));
    assert.deepEqual(fromProject, {
        optimizerSeed: 12,
        regionWeightingMode: 'edge',
        ditherLineWidth: 0.6,
        transitionOpacity: 0.8,
        maxRepeatedSwaps: 4,
        optimizerAlgorithm: 'deep',
        fillerFilamentId: 'f1',
    });
    // Projects cap the filament list and drop filaments whose color is not a hex color.
    const project = readProjectState({
        working3D: {
            filaments: [
                { id: 'f', color: '#FFC060', td: 0.25 },
                { id: 'x', color: 'nope', td: 0.2 },
            ],
        },
    }).working3D;
    assert.deepEqual(project.filaments, [{ id: 'f', color: '#FFC060', td: 0.25 }]);
});

test('a saved seed reads as the 32-bit seed the optimizer ran with', () => {
    // The seed field accepts any integer; the optimizer seeds with `seed >>> 0`.
    for (const seed of [1700000000000, -1, 2 ** 32 + 5, 42]) {
        assert.equal(readStoredBuildSettings({ optimizerSeed: seed }).optimizerSeed, seed >>> 0);
    }
});
