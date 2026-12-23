import assert from 'node:assert/strict';
import test from 'node:test';

import {
    applyBuildSettingsChange,
    BUILD_SETTING_KEYS,
    buildSettingsReducer,
    createBuildSettings,
    DEFAULT_AUTO_PAINT_SETTINGS,
    DEFAULT_BUILD_SETTINGS,
    DETAIL_MODES,
    detailModeOf,
    detailModeSettings,
} from '../src/lib/buildSettings.ts';
import { DEFAULT_HEADLESS_AUTO_PAINT } from '../src/lib/headlessBuild.ts';
import { DEFAULT_PRINT_SETTINGS } from '../src/lib/printSettingsStorage.ts';
import {
    parseAutoPaintPersisted,
    serializeAutoPaintPersisted,
} from '../src/lib/autoPaintStorage.ts';
import type { BuildSettings } from '../src/types/index.ts';

const filaments = [
    { id: 'white', color: '#ffffff', td: 0.5 },
    { id: 'black', color: '#000000', td: 0.1 },
];

test('a first start uses the defaults, with the calibration layer height at the print layer height', () => {
    assert.deepEqual(createBuildSettings(), DEFAULT_BUILD_SETTINGS);
    const fromPrint = createBuildSettings(null, { ...DEFAULT_PRINT_SETTINGS, layerHeight: 0.08 });
    assert.equal(fromPrint.layerHeight, 0.08);
    assert.equal(fromPrint.calibrationLayerHeight, 0.08);
    // A saved calibration layer height stays, whatever the print layer height.
    assert.equal(
        createBuildSettings({ calibrationLayerHeight: 0.12 }, { layerHeight: 0.2 })
            .calibrationLayerHeight,
        0.12
    );
    // The build snapshot lists exactly these settings.
    assert.equal(BUILD_SETTING_KEYS.length, 34);
});

test('a first start keeps shading, and anything saved before that option keeps its old build (#449)', () => {
    const fresh = createBuildSettings();
    assert.equal(fresh.enhancedColorMatch, true);
    assert.equal(detailModeOf(fresh), 'shading');

    // Saved settings and projects without the fields were built with both off.
    for (const saved of [{}, { filaments }, { paintMode: 'autopaint' as const }]) {
        const loaded = createBuildSettings(saved);
        assert.equal(loaded.enhancedColorMatch, false);
        assert.equal(loaded.keepShading, false);
    }
    const enhanced = createBuildSettings({ enhancedColorMatch: true });
    assert.equal(detailModeOf(enhanced), 'closest');
    const separated = { enhancedColorMatch: true, preserveSeparation: true };
    assert.equal(detailModeOf(createBuildSettings(separated)), 'separation');
    const dithered = { enhancedColorMatch: true, heightDithering: true };
    assert.equal(detailModeOf(createBuildSettings(dithered)), 'dithering');
    // Combinations the panel cannot make load as the option that wins there.
    assert.equal(createBuildSettings({ ...separated, keepShading: true }).keepShading, false);
    assert.equal(createBuildSettings({ ...dithered, keepShading: true }).keepShading, false);
    assert.equal(createBuildSettings({ keepShading: true }).keepShading, false);
});

test('every Detail choice sets exactly its own option', () => {
    let state: BuildSettings = { ...DEFAULT_BUILD_SETTINGS };
    for (const mode of [...DETAIL_MODES, ...DETAIL_MODES.toReversed()]) {
        state = applyBuildSettingsChange(state, detailModeSettings(mode));
        assert.equal(detailModeOf(state), mode);
        assert.equal(state.enhancedColorMatch, true);
        const on = [state.keepShading, state.preserveSeparation, state.heightDithering];
        assert.equal(on.filter(Boolean).length, mode === 'closest' ? 0 : 1);
    }
    // A project can have dithering on without enhanced matching; Keep shading needs it.
    const alone = createBuildSettings({ heightDithering: true });
    const changed = applyBuildSettingsChange(alone, detailModeSettings('shading'));
    assert.equal(changed.enhancedColorMatch, true);
    assert.equal(detailModeOf(changed), 'shading');
});

test('saved settings load with their values, print settings first, and exclusions applied', () => {
    const loaded = createBuildSettings(
        {
            layerHeight: 0.3,
            paintMode: 'manual',
            filaments,
            preserveSeparation: true,
            heightDithering: true,
            multiHeadMode: true,
            regionStacks: true,
            optimizerSeed: 7,
            fillerFilamentId: 'white',
        },
        { layerHeight: 0.16, slicerFirstLayerHeight: 0.24 }
    );
    assert.equal(loaded.layerHeight, 0.16);
    assert.equal(loaded.slicerFirstLayerHeight, 0.24);
    assert.equal(loaded.pixelSize, DEFAULT_PRINT_SETTINGS.pixelSize);
    assert.equal(loaded.paintMode, 'manual');
    assert.equal(loaded.filaments, filaments);
    // Preserve separation wins over height dithering, Multi-head over Per-region stacks.
    assert.equal(loaded.heightDithering, false);
    assert.equal(loaded.regionStacks, false);
    assert.equal(loaded.optimizerSeed, 7);
    assert.equal(loaded.fillerFilamentId, 'white');
    assert.equal(
        createBuildSettings({ failOnSeparationError: false }).failOnSeparationError,
        false
    );
});

test('settings stored by the app load into the store unchanged', () => {
    const settings: BuildSettings = {
        ...DEFAULT_BUILD_SETTINGS,
        filaments,
        paintMode: 'manual',
        autoPaintMaxHeight: 2.4,
        calibrationLayerHeight: 0.08,
        enhancedColorMatch: true,
        separationMaxDeltaE: 12,
        maxRepeatedSwaps: 6,
        transitionOpacity: 0.95,
        ditherLineWidth: 0.5,
        flatPaint: true,
        flatPaintFaceUp: true,
        regionStacksMaxFilaments: 6,
        optimizerAlgorithm: 'deep',
        optimizerSeed: 99,
        regionWeightingMode: 'edge',
        importantAreaStrength: 30,
        multiHeadCount: 5,
        multiHeadSearchDepth: 'thorough',
        multiHeadColorMode: 'color',
        fillerFilamentId: 'black',
        baseFilamentId: 'white',
    };
    const stored = parseAutoPaintPersisted(serializeAutoPaintPersisted(settings));
    assert.deepEqual(createBuildSettings(stored), settings);
});

test('options that exclude each other switch each other off', () => {
    const base = { ...DEFAULT_BUILD_SETTINGS, enhancedColorMatch: true };
    const separated = applyBuildSettingsChange(
        { ...base, heightDithering: true },
        { preserveSeparation: true }
    );
    assert.equal(separated.heightDithering, false);
    const dithered = applyBuildSettingsChange(separated, { heightDithering: true });
    assert.equal(dithered.preserveSeparation, false);
    const off = applyBuildSettingsChange(
        { ...base, preserveSeparation: true },
        { enhancedColorMatch: false }
    );
    assert.deepEqual(
        [off.enhancedColorMatch, off.keepShading, off.preserveSeparation, off.heightDithering],
        [false, false, false, false]
    );

    const multiHead = applyBuildSettingsChange(
        { ...base, flatPaint: true, regionStacks: true },
        { multiHeadMode: true }
    );
    assert.deepEqual([multiHead.flatPaint, multiHead.regionStacks], [false, false]);
    assert.equal(applyBuildSettingsChange(multiHead, { flatPaint: true }).multiHeadMode, false);
    assert.equal(applyBuildSettingsChange(multiHead, { regionStacks: true }).multiHeadMode, false);
    // Turning an option off leaves the others alone.
    const flat = { ...base, flatPaint: true };
    assert.equal(applyBuildSettingsChange(flat, { multiHeadMode: false }).flatPaint, true);
});

test('a change to the same values keeps the state object', () => {
    const state = createBuildSettings({ filaments });
    assert.equal(applyBuildSettingsChange(state, { paintMode: state.paintMode }), state);
    assert.equal(buildSettingsReducer(state, { type: 'setFilaments', filaments }), state);
    assert.notEqual(applyBuildSettingsChange(state, { pixelSize: 0.2 }), state);
});

test('filament actions edit the working list, and removing the filler or base resets it', () => {
    let state = createBuildSettings({
        filaments,
        fillerFilamentId: 'white',
        baseFilamentId: 'black',
    });
    state = buildSettingsReducer(state, {
        type: 'addFilament',
        filament: { id: 'red', color: '#ff0000', td: 0.3 },
    });
    assert.deepEqual(
        state.filaments.map((filament) => filament.id),
        ['white', 'black', 'red']
    );
    state = buildSettingsReducer(state, {
        type: 'updateFilament',
        id: 'red',
        updates: { td: 0.4 },
    });
    assert.equal(state.filaments[2].td, 0.4);
    state = buildSettingsReducer(state, { type: 'removeFilament', id: 'white' });
    assert.equal(state.fillerFilamentId, null);
    assert.equal(state.baseFilamentId, 'black');
    state = buildSettingsReducer(state, { type: 'removeFilament', id: 'black' });
    assert.equal(state.baseFilamentId, null);
});

test('resetting print settings also resets the line width and nothing else', () => {
    const state = createBuildSettings(
        { ditherLineWidth: 0.6, flatPaint: true },
        {
            layerHeight: 0.2,
            slicerFirstLayerHeight: 0.3,
            pixelSize: 0.4,
            smoothMeshingStrength: 'medium',
            filamentSwaps: 'by-hand',
        }
    );
    const reset = buildSettingsReducer(state, { type: 'resetPrintSettings' });
    assert.deepEqual(
        {
            layerHeight: reset.layerHeight,
            slicerFirstLayerHeight: reset.slicerFirstLayerHeight,
            pixelSize: reset.pixelSize,
            smoothMeshingStrength: reset.smoothMeshingStrength,
            filamentSwaps: reset.filamentSwaps,
        },
        DEFAULT_PRINT_SETTINGS
    );
    assert.equal(reset.ditherLineWidth, DEFAULT_BUILD_SETTINGS.ditherLineWidth);
    assert.equal(reset.flatPaint, true);
    assert.equal(reset.calibrationLayerHeight, state.calibrationLayerHeight);
});

test('the app and the command line start from the same Auto-paint defaults', () => {
    for (const [key, value] of Object.entries(DEFAULT_HEADLESS_AUTO_PAINT)) {
        assert.deepEqual(DEFAULT_BUILD_SETTINGS[key as keyof BuildSettings], value, key);
    }
    for (const [key, value] of Object.entries(DEFAULT_AUTO_PAINT_SETTINGS)) {
        assert.deepEqual(DEFAULT_BUILD_SETTINGS[key as keyof BuildSettings], value, key);
    }
});
