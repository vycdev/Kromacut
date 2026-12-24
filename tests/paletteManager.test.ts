import { testWithStorage } from './helpers/memoryStorage.ts';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    clonePalette,
    createCustomPalette,
    customPaletteFileName,
    enabledColors,
    importCustomPalettes,
    importSupplierPalette,
    keepCheckedPalettes,
    loadCustomPalettes,
    loadSelectedPaletteIds,
    normalizeColorNames,
    normalizeDisabledColors,
    saveCustomPalettes,
    saveSelectedPaletteIds,
    UNREADABLE_PALETTES_KEY,
    updateCustomPalette,
} from '../src/lib/paletteManager.ts';
import { toHex6 } from '../src/lib/colorUtils.ts';
import { deduplicateName } from '../src/lib/nameUtils.ts';
import type { CustomPalette } from '../src/types/index.ts';

test('OS-opened palette duplicates resolve to the saved palette with names and disabled colors intact', () => {
    const saved = createCustomPalette(
        'Saved palette',
        ['#ff0000', '#0000ff'],
        [1],
        ['Red', 'Blue']
    );
    const result = importCustomPalettes(
        [saved],
        [{ ...saved, id: 'duplicate-id', name: 'File palette' }]
    );
    assert.equal(result.imported.length, 0);
    assert.equal(result.resolved[0], saved);
    assert.equal(result.palettes.length, 1);
    const overwritten = importCustomPalettes([saved], [{ ...saved, name: 'Updated palette' }]);
    assert.equal(overwritten.resolved[0], overwritten.imported[0]);
    assert.deepEqual(overwritten.resolved[0].disabledColors, [1]);
    assert.deepEqual(overwritten.resolved[0].colorNames, ['Red', 'Blue']);
});

function makePalette(overrides: Partial<CustomPalette> = {}): CustomPalette {
    return {
        id: 'palette-1',
        name: 'Test Palette',
        version: 2,
        colors: ['#FF0000', '#00FF00', '#0000FF'],
        createdAt: 1,
        updatedAt: 1,
        ...overrides,
    };
}

test('a supplier download keeps its id beside an ordinary palette with the same colors', () => {
    const supplier = { brand: 'Bambu Lab', line: 'PLA Basic', material: 'PLA' as const };
    const download = makePalette({
        id: 'sup_bambu-pla-basic',
        name: 'Bambu Lab PLA Basic',
        colorNames: ['Red', 'Green', 'Blue'],
        supplier,
    });
    // A clone of the former built-in: same colors and names, no supplier details.
    const clone = { ...download, id: 'clone', name: 'My Bambu', supplier: undefined };
    const added = importSupplierPalette([clone], download);
    assert.deepEqual(
        added.palettes.map((p) => [p.id, p.supplier?.brand]),
        [
            ['clone', undefined],
            ['sup_bambu-pla-basic', 'Bambu Lab'],
        ]
    );
    assert.equal(added.resolved[0].id, 'sup_bambu-pla-basic');

    // Downloading it again reuses the saved copy.
    const again = importSupplierPalette(added.palettes, download);
    assert.equal(again.imported.length, 0);
    assert.equal(again.palettes.length, 2);
    assert.equal(again.resolved[0].id, 'sup_bambu-pla-basic');

    // An edited download is never overwritten: the new one is a copy with the supplier details.
    const edited = added.palettes.map((p) =>
        p.id === 'sup_bambu-pla-basic' ? { ...p, colors: ['#FF0000', '#00FF00', '#000000'] } : p
    );
    const copy = importSupplierPalette(edited, download);
    assert.equal(copy.palettes.length, 3);
    assert.equal(copy.palettes[1].colors[2], '#000000');
    assert.notEqual(copy.resolved[0].id, 'sup_bambu-pla-basic');
    assert.deepEqual(copy.resolved[0].supplier, supplier);

    // Once the edited download is deleted, the catalog id is free again and is used.
    const freed = copy.palettes.filter((p) => p.id !== 'sup_bambu-pla-basic');
    const restored = importSupplierPalette(freed, download);
    assert.equal(restored.resolved[0].id, 'sup_bambu-pla-basic');
    assert.equal(restored.palettes.length, 3);

    // An identical palette of another supplier line never stands in for this one.
    const other = { ...download, id: 'sup_other', supplier: { ...supplier, line: 'PLA Matte' } };
    const taken = [other, { ...download, colors: ['#000000'] }];
    const kept = importSupplierPalette(taken, download);
    assert.equal(kept.imported.length, 1);
    assert.deepEqual(kept.resolved[0].supplier, supplier);
});

test('custom palette exports use kpal filenames', () => {
    assert.equal(customPaletteFileName('My Palette!'), 'My_Palette_.kpal');
    assert.equal(customPaletteFileName('日本 ポスター'), '日本_ポスター.kpal');
});

test('palettes can be made and imported where the browser has no crypto.randomUUID', (t) => {
    // Browsers leave it out on a plain http address, such as a server on the local network.
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
    t.after(() => Reflect.deleteProperty(crypto, 'randomUUID'));
    const created = createCustomPalette('Mine', ['#ffffff']);
    const other = { ...created, id: '', name: 'Other', colors: ['#000000'] };
    const { imported } = importCustomPalettes([created], [other]);
    assert.equal(new Set([created.id, imported[0].id, '']).size, 3);
});

/** Run fn with isolated palette storage, reusing a shared test stub when one is installed. */
testWithStorage(
    'stored palettes with reserved built-in ids are re-assigned and persisted once',
    (storage) => {
        const stored = [
            makePalette({ id: 'p4', name: 'Shadowing Built-in' }),
            makePalette({ id: 'p8', name: 'Shadowing Built-in 2' }),
            makePalette({ id: 'legit-uuid', name: 'Untouched' }),
            // A supplier palette downloaded from the community catalog keeps its id.
            makePalette({ id: 'sup_bambu-pla-basic', name: 'Downloaded Supplier' }),
        ];
        storage.setItem('kromacut.palettes', JSON.stringify(stored));
        storage.setItem('kromacut.palettes.selected', 'p4');
        storage.setItem('kromacut.palettes.lastId', 'p8');

        const reserved = new Set(['auto', 'p4', 'p8', 'g8']);
        const loaded = loadCustomPalettes(reserved);

        assert.equal(loaded.length, 4);
        assert.notEqual(loaded[0].id, 'p4');
        assert.notEqual(loaded[1].id, 'p8');
        assert.equal(loaded[2].id, 'legit-uuid');
        assert.equal(loaded[3].id, 'sup_bambu-pla-basic');
        assert.equal(storage.getItem('kromacut.palettes.selected'), loaded[0].id);
        assert.equal(storage.getItem('kromacut.palettes.lastId'), loaded[1].id);

        // Migration is written back, so a second load returns stable ids.
        const persisted = JSON.parse(storage.getItem('kromacut.palettes')!) as { id: string }[];
        assert.deepEqual(
            persisted.map((p) => p.id),
            loaded.map((p) => p.id)
        );
        const reloaded = loadCustomPalettes(reserved);
        assert.deepEqual(
            reloaded.map((p) => p.id),
            loaded.map((p) => p.id)
        );
    }
);

testWithStorage('a saved single palette choice reads as a one-palette selection', (storage) => {
    assert.deepEqual(loadSelectedPaletteIds(), []);
    storage.setItem('kromacut.palettes.selected', 'auto');
    assert.deepEqual(loadSelectedPaletteIds(), []);
    storage.setItem('kromacut.palettes.selected', 'sup_bambu-pla-basic');
    assert.deepEqual(loadSelectedPaletteIds(), ['sup_bambu-pla-basic']);
    // Reading does not rewrite the old key.
    assert.equal(storage.getItem('kromacut.palettes.selectedIds'), null);
    assert.equal(storage.getItem('kromacut.palettes.selected'), 'sup_bambu-pla-basic');
});

testWithStorage('a saved selection keeps the single key readable by older versions', (storage) => {
    saveSelectedPaletteIds(['p4', 'custom-1']);
    assert.equal(storage.getItem('kromacut.palettes.selectedIds'), '["p4","custom-1"]');
    assert.equal(storage.getItem('kromacut.palettes.selected'), 'p4');
    assert.deepEqual(loadSelectedPaletteIds(), ['p4', 'custom-1']);

    saveSelectedPaletteIds([]);
    assert.equal(storage.getItem('kromacut.palettes.selected'), 'auto');
    assert.deepEqual(loadSelectedPaletteIds(), []);

    // An older version changed the single choice after the list was saved: it wins.
    saveSelectedPaletteIds(['p4', 'custom-1']);
    storage.setItem('kromacut.palettes.selected', 'g8');
    assert.deepEqual(loadSelectedPaletteIds(), ['g8']);
    storage.setItem('kromacut.palettes.selected', 'auto');
    assert.deepEqual(loadSelectedPaletteIds(), []);

    // A damaged list falls back to the single choice.
    storage.setItem('kromacut.palettes.selected', 'p4');
    storage.setItem('kromacut.palettes.selectedIds', '{not json');
    assert.deepEqual(loadSelectedPaletteIds(), ['p4']);
    storage.setItem('kromacut.palettes.selectedIds', '"p4"');
    assert.deepEqual(loadSelectedPaletteIds(), ['p4']);
});

testWithStorage('a key that cannot be written does not outvote the saved selection', (storage) => {
    const originalSetItem = storage.setItem;
    const saveFailing = (failing: string | string[], ids: string[]) => {
        storage.setItem = (key: string, value: string) => {
            if ([failing].flat().includes(key)) throw new Error('quota exceeded');
            originalSetItem.call(storage, key, value);
        };
        try {
            saveSelectedPaletteIds(ids);
        } finally {
            storage.setItem = originalSetItem;
        }
    };

    // The single key fails: it is removed, and the saved list is read.
    saveSelectedPaletteIds(['p4']);
    saveFailing('kromacut.palettes.selected', ['g8', 'custom-1']);
    assert.equal(storage.getItem('kromacut.palettes.selected'), null);
    assert.deepEqual(loadSelectedPaletteIds(), ['g8', 'custom-1']);

    // The list fails while adding a palette: the old list is removed, never read again,
    // and the first checked palette loads.
    saveSelectedPaletteIds(['p4', 'g4']);
    saveFailing('kromacut.palettes.selectedIds', ['p4', 'g4', 'sup_bambu-pla-basic']);
    assert.equal(storage.getItem('kromacut.palettes.selectedIds'), null);
    assert.deepEqual(loadSelectedPaletteIds(), ['p4']);

    // An older version chose a custom palette over a saved p4 + g4; the list then fails
    // while p4 + Bambu are checked. g4 does not come back.
    saveSelectedPaletteIds(['p4', 'g4']);
    storage.setItem('kromacut.palettes.selected', 'custom-1');
    assert.deepEqual(loadSelectedPaletteIds(), ['custom-1']);
    saveFailing('kromacut.palettes.selectedIds', ['p4', 'sup_bambu-pla-basic']);
    assert.deepEqual(loadSelectedPaletteIds(), ['p4']);

    // The list fits once the old one is removed: it is saved.
    saveSelectedPaletteIds(['p4', 'g4']);
    storage.setItem = (key: string, value: string) => {
        if (key === 'kromacut.palettes.selectedIds' && storage.getItem(key) !== null) {
            throw new Error('quota exceeded');
        }
        originalSetItem.call(storage, key, value);
    };
    try {
        saveSelectedPaletteIds(['p4', 'g4', 'sup_bambu-pla-basic']);
    } finally {
        storage.setItem = originalSetItem;
    }
    assert.deepEqual(loadSelectedPaletteIds(), ['p4', 'g4', 'sup_bambu-pla-basic']);

    // Neither can be written: the single choice stays, here an older version's.
    saveSelectedPaletteIds(['p4', 'g4']);
    storage.setItem('kromacut.palettes.selected', 'g8');
    saveFailing(['kromacut.palettes.selectedIds', 'kromacut.palettes.selected'], ['custom-1']);
    assert.equal(storage.getItem('kromacut.palettes.selected'), 'g8');
    assert.deepEqual(loadSelectedPaletteIds(), ['g8']);
});

testWithStorage('re-assigned custom palette ids move with every checked palette', (storage) => {
    storage.setItem(
        'kromacut.palettes',
        JSON.stringify([
            makePalette({ id: 'p4', name: 'Shadowing Built-in' }),
            makePalette({ id: 'legit-uuid', name: 'Untouched' }),
        ])
    );
    saveSelectedPaletteIds(['g8', 'p4', 'legit-uuid']);
    const loaded = loadCustomPalettes(new Set(['auto', 'p4', 'g8']));
    assert.notEqual(loaded[0].id, 'p4');
    assert.deepEqual(loadSelectedPaletteIds(), ['g8', loaded[0].id, 'legit-uuid']);
    assert.equal(storage.getItem('kromacut.palettes.selected'), 'g8');
});

testWithStorage(
    'reserved palette migration leaves stored references unchanged when persistence fails',
    (storage) => {
        const storageKey = 'kromacut.palettes';
        const raw = JSON.stringify([
            makePalette({ id: 'p4', name: 'Shadowing Built-in' }),
            makePalette({ id: 'p4', name: 'Shadowing Built-in 2' }),
        ]);
        storage.setItem(storageKey, raw);
        storage.setItem('kromacut.palettes.selected', 'p4');
        storage.setItem('kromacut.palettes.lastId', 'p4');

        const originalSetItem = storage.setItem;
        storage.setItem = (key: string, value: string) => {
            if (key === storageKey) throw new Error('quota exceeded');
            originalSetItem.call(storage, key, value);
        };
        try {
            const loaded = loadCustomPalettes(new Set(['auto', 'p4']));
            assert.notEqual(loaded[0].id, 'p4');
            assert.notEqual(loaded[1].id, loaded[0].id);
            // Every palette change, here or in another tab, reads the list again and must find
            // the same ids.
            assert.deepEqual(loadCustomPalettes(new Set(['auto', 'p4'])), loaded);
            assert.equal(storage.getItem(storageKey), raw);
            assert.equal(storage.getItem('kromacut.palettes.selected'), 'p4');
            assert.equal(storage.getItem('kromacut.palettes.lastId'), 'p4');
        } finally {
            storage.setItem = originalSetItem;
        }
    }
);

testWithStorage('stored palettes without reserved ids are not rewritten on load', (storage) => {
    const stored = [makePalette({ id: 'legit-uuid' })];
    const raw = JSON.stringify(stored);
    storage.setItem('kromacut.palettes', raw);
    loadCustomPalettes(new Set(['auto', 'p4']));
    assert.equal(storage.getItem('kromacut.palettes'), raw);
});

testWithStorage(
    'saveCustomPalettes reports whether browser storage accepted the write',
    (storage) => {
        const palettes = [makePalette()];
        assert.equal(saveCustomPalettes(palettes), true);
        assert.deepEqual(JSON.parse(storage.getItem('kromacut.palettes')!), palettes);

        const originalSetItem = storage.setItem;
        storage.setItem = () => {
            throw new Error('quota exceeded');
        };
        try {
            assert.equal(saveCustomPalettes(palettes), false);
        } finally {
            storage.setItem = originalSetItem;
        }
    }
);

test('normalizeDisabledColors drops invalid, duplicate and out-of-range indices', () => {
    const colors = ['#111111', '#222222', '#333333', '#444444'];
    assert.deepEqual(normalizeDisabledColors(colors, [3, 1, 1, -1, 4, 1.5, 'x']), [1, 3]);
});

test('normalizeDisabledColors returns undefined for missing, empty, or all-disabled sets', () => {
    const colors = ['#111111', '#222222'];
    assert.equal(normalizeDisabledColors(colors, undefined), undefined);
    assert.equal(normalizeDisabledColors(colors, []), undefined);
    assert.equal(normalizeDisabledColors(colors, [0, 1]), undefined);
});

test('enabledColors filters disabled indices and passes through v1 palettes', () => {
    const v1 = makePalette();
    assert.deepEqual(enabledColors(v1), ['#FF0000', '#00FF00', '#0000FF']);
    const v2 = makePalette({ disabledColors: [1] });
    assert.deepEqual(enabledColors(v2), ['#FF0000', '#0000FF']);
});

test('updateCustomPalette normalizes disabled indices against the new colors', () => {
    const palettes = [makePalette({ disabledColors: [2] })];
    const updated = updateCustomPalette(palettes, 'palette-1', {
        colors: ['#FF0000', '#00FF00'],
        disabledColors: [1, 5],
    });
    assert.deepEqual(updated[0].colors, ['#FF0000', '#00FF00']);
    assert.deepEqual(updated[0].disabledColors, [1]);
});

test('updateCustomPalette clears the disabled field when all colors would be disabled', () => {
    const palettes = [makePalette()];
    const updated = updateCustomPalette(palettes, 'palette-1', {
        disabledColors: [0, 1, 2],
    });
    assert.equal(updated[0].disabledColors, undefined);
    assert.ok(!('disabledColors' in updated[0]));
});

test('import treats identical colors with different disabled sets as distinct content', () => {
    const existing = [makePalette()];
    const incoming = [makePalette({ id: 'palette-2', name: 'Partly Off', disabledColors: [1] })];
    const result = importCustomPalettes(existing, incoming);
    assert.equal(result.imported.length, 1);
    assert.equal(result.skipped.length, 0);
    assert.deepEqual(result.imported[0].disabledColors, [1]);
});

test('import skips palettes matching both colors and disabled set', () => {
    const existing = [makePalette({ disabledColors: [1] })];
    const incoming = [makePalette({ id: 'palette-2', name: 'Duplicate', disabledColors: [1] })];
    const result = importCustomPalettes(existing, incoming);
    assert.equal(result.imported.length, 0);
    assert.equal(result.skipped.length, 1);
});

test('import normalizes hand-edited all-disabled palettes to all-enabled', () => {
    const incoming = [makePalette({ disabledColors: [0, 1, 2] })];
    const result = importCustomPalettes([], incoming);
    assert.equal(result.imported[0].disabledColors, undefined);
});

test('import re-assigns ids that collide with reserved built-in ids', () => {
    const incoming = [makePalette({ id: 'sup_bambu-pla-basic' })];
    const result = importCustomPalettes([], incoming, new Set(['sup_bambu-pla-basic']));
    assert.equal(result.imported.length, 1);
    assert.notEqual(result.imported[0].id, 'sup_bambu-pla-basic');
});

test('import keeps a supplier palette id and its supplier details', () => {
    // Supplier palettes are no longer built in: a downloaded one is an ordinary palette that
    // keeps its catalog id, so projects saved with the former built-in find it again.
    const incoming = [
        makePalette({
            id: 'sup_future-supplier-set',
            supplier: { brand: 'Brand', line: 'PLA', material: 'PLA' },
        }),
        makePalette({
            id: 'bad-supplier',
            colors: ['#123456', '#654321'],
            supplier: { brand: 'Brand', line: 'PLA', material: 'Wood' } as never,
        }),
    ];
    const result = importCustomPalettes([], incoming);
    assert.equal(result.imported[0].id, 'sup_future-supplier-set');
    assert.deepEqual(result.imported[0].supplier, { brand: 'Brand', line: 'PLA', material: 'PLA' });
    assert.equal(result.imported[1].supplier, undefined);
});

test('import remaps disabled indices and names when invalid color entries are dropped', () => {
    const incoming = [
        makePalette({
            colors: [123, '#FF0000', '#00FF00'] as unknown as string[],
            disabledColors: [2],
            colorNames: ['Ghost', 'Red', 'Green'],
        }),
    ];
    const result = importCustomPalettes([], incoming);
    assert.equal(result.imported.length, 1);
    assert.deepEqual(result.imported[0].colors, ['#FF0000', '#00FF00']);
    assert.deepEqual(result.imported[0].disabledColors, [1]);
    assert.deepEqual(result.imported[0].colorNames, ['Red', 'Green']);
});

test('import canonicalizes supported colors and drops malformed color strings', () => {
    const incoming = [
        makePalette({
            colors: ['not-a-color', '#abc', '00ff00'],
            disabledColors: [2],
            colorNames: ['Ghost', 'Short hex', 'Green'],
        }),
    ];
    const result = importCustomPalettes([], incoming);
    assert.equal(result.imported.length, 1);
    assert.deepEqual(result.imported[0].colors, ['#AABBCC', '#00FF00']);
    assert.deepEqual(result.imported[0].disabledColors, [1]);
    assert.deepEqual(result.imported[0].colorNames, ['Short hex', 'Green']);
});

test('import skips and reports palettes with no valid colors', () => {
    const result = importCustomPalettes([], [makePalette({ colors: ['not-a-color'] })]);
    assert.equal(result.imported.length, 0);
    assert.equal(result.palettes.length, 0);
    assert.deepEqual(result.rejected, ['Test Palette (no usable colors)']);
});

test('updateCustomPalette stamps the current palette version on edited legacy palettes', () => {
    const palettes = [makePalette({ version: 1 })];
    const updated = updateCustomPalette(palettes, 'palette-1', { disabledColors: [1] });
    assert.equal(updated[0].version, 2);
});

test('a checked palette another tab deleted keeps its place', () => {
    const [a, b, c, added] = ['a', 'b', 'c', 'added'].map((id) => makePalette({ id }));
    const editedB = { ...b, name: 'Edited elsewhere' };
    const ids = (stored: CustomPalette[], checked: string[]) =>
        keepCheckedPalettes(stored, [a, b, c], checked).map((palette) => palette.id);
    assert.deepEqual(ids([b, c, added], ['a', 'b']), ['a', 'b', 'c', 'added']);
    assert.deepEqual(ids([added], ['a', 'c']), ['a', 'c', 'added']);
    assert.deepEqual(ids([a, c], ['a']), ['a', 'c']);
    // Deleted there with `a`, then imported again.
    assert.deepEqual(ids([c, b], ['a', 'b', 'c']), ['a', 'b', 'c']);
    assert.deepEqual(keepCheckedPalettes([a, editedB], [a, b], ['b']), [a, editedB]);
});

test('deduplicateName appends incrementing numeric suffixes', () => {
    const names = ['Gray 8 (copy)', 'Gray 8 (copy) (2)'];
    assert.equal(deduplicateName('Gray 8 (copy)', names), 'Gray 8 (copy) (3)');
    assert.equal(deduplicateName('Fresh', names), 'Fresh');
});

test('clonePalette copies colors, dedupes the name, and preserves disabled flags', () => {
    const existing = [makePalette({ name: 'Test Palette (copy)' })];
    const clone = clonePalette(
        { label: 'Test Palette', colors: ['#FF0000', '#00FF00'], disabledColors: [1] },
        existing
    );
    assert.ok(clone);
    assert.equal(clone.name, 'Test Palette (copy) (2)');
    assert.notEqual(clone.id, existing[0].id);
    assert.deepEqual(clone.colors, ['#FF0000', '#00FF00']);
    assert.deepEqual(clone.disabledColors, [1]);
});

test('clonePalette converts hsl built-in colors to hex and remaps disabled indices', () => {
    const clone = clonePalette(
        {
            label: 'Gray 4',
            colors: ['not-a-color', 'hsl(0 0% 0%)', 'hsl(0 0% 100%)'],
            disabledColors: [2],
        },
        []
    );
    assert.ok(clone);
    assert.deepEqual(clone.colors, ['#000000', '#FFFFFF']);
    assert.deepEqual(clone.disabledColors, [1]);
});

test('clonePalette returns null when no colors survive conversion', () => {
    assert.equal(clonePalette({ label: 'Empty', colors: ['nope'] }, []), null);
});

test('normalizeColorNames trims, pads, truncates, and drops all-empty sets', () => {
    const colors = ['#111111', '#222222', '#333333'];
    assert.deepEqual(normalizeColorNames(colors, ['  Pumpkin Orange  ', 7, 'Sky', 'Extra']), [
        'Pumpkin Orange',
        '',
        'Sky',
    ]);
    assert.equal(normalizeColorNames(colors, ['', '  ', '']), undefined);
    assert.equal(normalizeColorNames(colors, undefined), undefined);
    assert.equal(normalizeColorNames(colors, 'not-an-array'), undefined);
});

test('createCustomPalette keeps color names and drops them when all empty', () => {
    const named = createCustomPalette('Named', ['#FF0000', '#00FF00'], undefined, [
        'Pumpkin Orange',
        '',
    ]);
    assert.deepEqual(named.colorNames, ['Pumpkin Orange', '']);
    const unnamed = createCustomPalette('Unnamed', ['#FF0000'], undefined, ['']);
    assert.equal(unnamed.colorNames, undefined);
});

test('updateCustomPalette normalizes color names against the new colors', () => {
    const palettes = [makePalette({ colorNames: ['A', 'B', 'C'] })];
    const updated = updateCustomPalette(palettes, 'palette-1', {
        colors: ['#FF0000', '#00FF00'],
        colorNames: ['Red ', ''],
    });
    assert.deepEqual(updated[0].colorNames, ['Red', '']);
});

test('import treats identical colors with different names as distinct content', () => {
    const existing = [makePalette()];
    const incoming = [
        makePalette({ id: 'palette-2', name: 'Named Twin', colorNames: ['R', 'G', 'B'] }),
    ];
    const result = importCustomPalettes(existing, incoming);
    assert.equal(result.imported.length, 1);
    assert.deepEqual(result.imported[0].colorNames, ['R', 'G', 'B']);
});

test('clonePalette carries color names and remaps them when colors are dropped', () => {
    const clone = clonePalette(
        {
            label: 'Named',
            colors: ['not-a-color', '#FF0000', '#00FF00'],
            colorNames: ['Ghost', 'Pumpkin Orange', ''],
        },
        []
    );
    assert.ok(clone);
    assert.deepEqual(clone.colors, ['#FF0000', '#00FF00']);
    assert.deepEqual(clone.colorNames, ['Pumpkin Orange', '']);
});

test('toHex6 handles hex shorthand, full hex, and hsl strings', () => {
    assert.equal(toHex6('#abc'), '#AABBCC');
    assert.equal(toHex6('ff8800'), '#FF8800');
    assert.equal(toHex6('#FF8800'), '#FF8800');
    assert.equal(toHex6('hsl(0 0% 50%)'), '#808080');
    assert.equal(toHex6('hsl(120, 100%, 50%)'), '#00FF00');
    assert.equal(toHex6('rebeccapurple'), null);
    assert.equal(toHex6(''), null);
});

testWithStorage(
    'a bad stored palette is skipped and kept when the list is saved again',
    (storage) => {
        const good = makePalette({ id: 'good', name: 'Good' });
        const newer = {
            ...makePalette({ id: 'newer', name: 'Newer' }),
            version: 3,
            gradient: [1, 2],
        };
        const bad = [
            null,
            'text',
            { id: 'no-name', colors: ['#000000'] },
            { id: 'x', name: 'X', colors: [1] },
        ];
        storage.setItem('kromacut.palettes', JSON.stringify([good, null, newer, ...bad.slice(1)]));

        const loaded = loadCustomPalettes();
        assert.deepEqual(
            loaded.map((palette) => palette.id),
            ['good', 'newer']
        );
        // A newer build's palette keeps its version and fields.
        assert.equal(loaded[1].version, 3);
        assert.deepEqual((loaded[1] as unknown as { gradient: number[] }).gradient, [1, 2]);

        const added = makePalette({ id: 'added', name: 'Added' });
        assert.equal(saveCustomPalettes([...loaded, added]), true);
        const saved = JSON.parse(storage.getItem('kromacut.palettes')!);
        assert.deepEqual(
            saved.slice(0, 3).map((palette: CustomPalette) => palette.id),
            ['good', 'newer', 'added']
        );
        assert.deepEqual(saved.slice(3), bad);
        // Loading again still shows only the usable palettes.
        assert.deepEqual(
            loadCustomPalettes().map((palette) => palette.id),
            ['good', 'newer', 'added']
        );
    }
);

testWithStorage('stored palettes that cannot be parsed are backed up before a save', (storage) => {
    for (const raw of ['{not json', '{"id":"object"}']) {
        storage.removeItem(UNREADABLE_PALETTES_KEY);
        storage.setItem('kromacut.palettes', raw);
        assert.deepEqual(loadCustomPalettes(), []);
        // Loading alone changes nothing.
        assert.equal(storage.getItem('kromacut.palettes'), raw);
        assert.equal(storage.getItem(UNREADABLE_PALETTES_KEY), null);

        const palette = makePalette({ id: 'new', name: 'New' });
        assert.equal(saveCustomPalettes([palette]), true);
        assert.equal(storage.getItem(UNREADABLE_PALETTES_KEY), raw);
        assert.deepEqual(JSON.parse(storage.getItem('kromacut.palettes')!), [palette]);
    }
});
