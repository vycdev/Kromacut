import assert from 'node:assert/strict';
import test from 'node:test';

import {
    arePrintSettingsDefault,
    DEFAULT_PRINT_SETTINGS,
    loadPrintSettingsFromStorage,
    savePrintSettingsToStorage,
    PRINT_SETTINGS_STORAGE_KEY,
    PRINT_SETTINGS_VERSION,
    printSettingsRecord,
} from '../src/lib/printSettingsStorage.ts';

test('print settings are default only when Smooth Meshing is also at its default', () => {
    assert.equal(arePrintSettingsDefault({ ...DEFAULT_PRINT_SETTINGS }), true);
    assert.equal(
        arePrintSettingsDefault({
            ...DEFAULT_PRINT_SETTINGS,
            smoothMeshingStrength: 'medium',
        }),
        false
    );
});

test('each numeric print setting participates in the default-state check', () => {
    assert.equal(arePrintSettingsDefault({ ...DEFAULT_PRINT_SETTINGS, layerHeight: 0.08 }), false);
    assert.equal(
        arePrintSettingsDefault({ ...DEFAULT_PRINT_SETTINGS, slicerFirstLayerHeight: 0.4 }),
        false
    );
    assert.equal(arePrintSettingsDefault({ ...DEFAULT_PRINT_SETTINGS, pixelSize: 0.4 }), false);
});

test('saved smoothing strengths round-trip and the old toggle migrates without changing print dimensions', () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const data = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
            localStorage: {
                getItem: (key: string) => data.get(key) ?? null,
                setItem: (key: string, value: string) => data.set(key, value),
            },
        },
    });
    try {
        for (const smoothMeshingStrength of ['none', 'minimal', 'medium', 'aggressive'] as const) {
            const settings = { ...DEFAULT_PRINT_SETTINGS, smoothMeshingStrength };
            savePrintSettingsToStorage(settings);
            assert.deepEqual(loadPrintSettingsFromStorage(), settings);
            assert.equal(arePrintSettingsDefault(settings), smoothMeshingStrength === 'none');
        }
        for (const smoothMeshing of [true, false]) {
            data.set(
                PRINT_SETTINGS_STORAGE_KEY,
                JSON.stringify({ layerHeight: 0.08, pixelSize: 0.4, smoothMeshing })
            );
            assert.deepEqual(loadPrintSettingsFromStorage(), {
                ...DEFAULT_PRINT_SETTINGS,
                layerHeight: 0.08,
                pixelSize: 0.4,
                smoothMeshingStrength: smoothMeshing ? 'medium' : 'none',
            });
        }
        for (const invalid of [null, 2, 'unknown']) {
            data.set(
                PRINT_SETTINGS_STORAGE_KEY,
                JSON.stringify({ smoothMeshingStrength: invalid })
            );
            assert.equal(loadPrintSettingsFromStorage()?.smoothMeshingStrength, 'none');
        }
        data.set(
            PRINT_SETTINGS_STORAGE_KEY,
            JSON.stringify({ smoothMeshing: true, smoothMeshingStrength: 'none' })
        );
        assert.equal(loadPrintSettingsFromStorage()?.smoothMeshingStrength, 'none');
    } finally {
        if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
        else Reflect.deleteProperty(globalThis, 'window');
    }
});

function withWindowStorage(run: (data: Map<string, string>) => void) {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const data = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
            localStorage: {
                getItem: (key: string) => data.get(key) ?? null,
                setItem: (key: string, value: string) => data.set(key, value),
            },
        },
    });
    try {
        run(data);
    } finally {
        if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
        else Reflect.deleteProperty(globalThis, 'window');
    }
}

test('saving print settings reports whether storage took them', () => {
    withWindowStorage(() => {
        assert.equal(savePrintSettingsToStorage(DEFAULT_PRINT_SETTINGS), true);
        window.localStorage.setItem = () => {
            throw new DOMException('full', 'QuotaExceededError');
        };
        assert.equal(savePrintSettingsToStorage(DEFAULT_PRINT_SETTINGS), false);
    });
});

test('print settings are saved with a version, and unversioned records read unchanged', () => {
    withWindowStorage((data) => {
        const unversioned = {
            layerHeight: 0.08,
            slicerFirstLayerHeight: 0.24,
            pixelSize: 0.3,
            smoothMeshingStrength: 'minimal',
        } as const;
        data.set(PRINT_SETTINGS_STORAGE_KEY, JSON.stringify(unversioned));
        // Saved before filament swaps could be by hand.
        const loaded = { ...unversioned, filamentSwaps: 'automatic' } as const;
        assert.deepEqual(loadPrintSettingsFromStorage(), loaded);

        const byHand = { ...unversioned, filamentSwaps: 'by-hand' } as const;
        savePrintSettingsToStorage(byHand);
        const saved = JSON.parse(data.get(PRINT_SETTINGS_STORAGE_KEY)!);
        assert.deepEqual(saved, { version: PRINT_SETTINGS_VERSION, ...byHand });
        assert.deepEqual(loadPrintSettingsFromStorage(), byHand);
    });
});

test("a newer build's print settings keep their version and unknown fields when saved", () => {
    withWindowStorage((data) => {
        const newer = {
            version: PRINT_SETTINGS_VERSION + 1,
            layerHeight: 0.16,
            slicerFirstLayerHeight: 0.2,
            pixelSize: 0.1,
            smoothMeshingStrength: 'none',
            filamentSwaps: 'by-hand',
            nozzleDiameter: 0.6,
        };
        data.set(PRINT_SETTINGS_STORAGE_KEY, JSON.stringify(newer));
        const loaded = loadPrintSettingsFromStorage();
        assert.equal(loaded?.layerHeight, 0.16);
        savePrintSettingsToStorage({ ...loaded!, layerHeight: 0.2 });
        assert.deepEqual(JSON.parse(data.get(PRINT_SETTINGS_STORAGE_KEY)!), {
            ...newer,
            layerHeight: 0.2,
        });
    });
    // A value this build cannot read stays as stored until the user changes that field.
    withWindowStorage((data) => {
        const newer = {
            version: PRINT_SETTINGS_VERSION + 1,
            layerHeight: 0.16,
            slicerFirstLayerHeight: 0.2,
            pixelSize: 0.1,
            smoothMeshingStrength: 'ultra',
            filamentSwaps: 'by-hand',
        };
        data.set(PRINT_SETTINGS_STORAGE_KEY, JSON.stringify(newer));
        const loaded = loadPrintSettingsFromStorage()!;
        assert.equal(loaded.smoothMeshingStrength, 'none');
        savePrintSettingsToStorage(loaded);
        assert.deepEqual(JSON.parse(data.get(PRINT_SETTINGS_STORAGE_KEY)!), newer);
        savePrintSettingsToStorage({ ...loaded, smoothMeshingStrength: 'medium' });
        assert.equal(
            JSON.parse(data.get(PRINT_SETTINGS_STORAGE_KEY)!).smoothMeshingStrength,
            'medium'
        );
    });
    // An older or unreadable record is replaced by the current one.
    const current = printSettingsRecord({ ...DEFAULT_PRINT_SETTINGS }, '{"version":0,"old":1}');
    assert.deepEqual(current, { version: PRINT_SETTINGS_VERSION, ...DEFAULT_PRINT_SETTINGS });
    assert.deepEqual(printSettingsRecord({ ...DEFAULT_PRINT_SETTINGS }, '{bad'), current);
});
