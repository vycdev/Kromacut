import test from 'node:test';
import assert from 'node:assert/strict';

import type { Filament } from '../src/types/index.ts';
import { activeFrontlitCalibration } from '../src/lib/calibration.ts';
import { estimateHidingDistanceFromColor } from '../src/lib/colorUtils.ts';
import {
    applyLibraryEdit,
    applyLibraryEdits,
    editLibraryFilament,
    filamentKey,
    normalizeLibrary,
    withFilaments,
    type LibraryFilament,
} from '../src/lib/filamentLibrary.ts';
import {
    createProfile,
    importableFilaments,
    importProfiles,
    isNewerBuildProfile,
    loadFilamentLibrary,
    loadProfiles,
    saveFilamentLibrary,
    parseHueForgeCSV,
    saveProfilesToStorage,
} from '../src/lib/profileManager.ts';
import {
    keepProfilesAddedElsewhere,
    mergeStoredProfileLists,
    PROFILES_STORAGE_KEY,
} from '../src/lib/profileStorage.ts';
import { FILAMENT_LIBRARY_ID } from '../src/lib/reservedIds.ts';
import { makeFrontlitCalibration } from './helpers/appearanceFixtures.ts';
import { testWithStorage } from './helpers/memoryStorage.ts';

const calibration = makeFrontlitCalibration([0.3, 0.31, 0.32], { filamentColor: '#c12e1f' });

const red: Filament = { id: 'r', name: 'Red', brand: 'Acme', color: '#c12e1f', td: 0.21 };
const display = ({ name, color }: { name?: string; color: string }) => name ?? color;

test('a filament is the same one by name, brand and color, whatever its HD or id', () => {
    assert.equal(filamentKey(red), filamentKey({ ...red, name: ' Red ', color: '#C12E1F' }));
    assert.equal(filamentKey({ color: '#eee' }), filamentKey({ color: '#EEEEEE' }));
    for (const other of [{ name: 'Rot' }, { brand: undefined }, { color: '#c12e20' }]) {
        assert.notEqual(filamentKey(red), filamentKey({ ...red, ...other }));
    }
});

test('the library gets one entry per filament and starts from a measured HD', () => {
    const library = withFilaments(
        [],
        [
            [red, { id: 'w', color: '#ffffff', td: 0.4 }],
            [{ ...red, id: 'other', td: 0.31, calibration }],
        ]
    );
    assert.deepEqual(
        library.map(({ name, brand, color, td }) => ({ name, brand, color, td })),
        [
            { name: 'Red', brand: 'Acme', color: '#c12e1f', td: 0.31 },
            { name: undefined, brand: undefined, color: '#ffffff', td: 0.4 },
        ]
    );
    // Calibration stays with the profile.
    assert.ok(library.every((entry) => !('calibration' in entry)));
    assert.equal(withFilaments(library, [[red]]), library);
});

test('a library edit renames and recolors a profile filament but keeps its HD', () => {
    const measured: Filament = { ...red, id: 'm', td: 0.31, calibration };
    const others = [{ id: 'w', color: '#ffffff', td: 0.4 }];
    const renamed = applyLibraryEdit([measured, ...others], red, { ...red, name: 'Ruby' });
    assert.deepEqual(renamed, [{ ...measured, name: 'Ruby' }, ...others]);

    const recolored = applyLibraryEdit([measured], red, { ...red, color: '#0000ff' })[0];
    // As before the library: the measurement stays stored, but a new color needs a new one.
    assert.deepEqual(recolored.calibration, calibration);
    assert.equal(recolored.td, estimateHidingDistanceFromColor('#0000ff'));
    assert.equal(
        applyLibraryEdit([recolored], { ...red, color: '#0000ff' }, red)[0].td,
        calibration.tdSingleValue
    );

    // A typed HD survives a new color; an untouched estimate follows it.
    assert.equal(applyLibraryEdit([red], red, { ...red, color: '#0000ff' })[0].td, 0.21);
    const estimated = { ...red, td: estimateHidingDistanceFromColor(red.color) };
    assert.equal(
        applyLibraryEdit([estimated], red, { ...red, color: '#0000ff' })[0].td,
        estimateHidingDistanceFromColor('#0000ff')
    );
    assert.equal(applyLibraryEdit(others, red, { ...red, name: 'Ruby' }), others);
    // The same color stays as the profile writes it.
    const gray = {
        ...{ id: 'g', name: 'Gray', color: '#EEEEEE', td: 0.31 },
        calibration: { ...calibration, filamentColor: '#EEEEEE' },
    };
    const short = { name: 'Gray', color: '#eee' };
    const [fog] = applyLibraryEdit([gray], short, { ...short, name: 'Fog' });
    assert.ok(activeFrontlitCalibration(fog));
    // Another tab's edits arrive together, and one can give an entry the name another one had.
    const blood: LibraryFilament = { ...red, id: 'b', name: 'Blood' };
    assert.deepEqual(
        applyLibraryEdits(
            [red, blood],
            [red, blood],
            [
                { ...red, name: 'Blood' },
                { ...blood, name: 'Dark' },
            ]
        ).map(({ name }) => name),
        ['Blood', 'Dark']
    );
    assert.equal(applyLibraryEdits(others, [red, blood], []), others);
    // Clearing a name leaves no empty field behind.
    assert.ok(!('name' in applyLibraryEdit([red], red, { ...red, name: undefined })[0]));
});

test('two library entries never become the same filament', () => {
    const library: LibraryFilament[] = [red, { ...red, id: 'b', name: 'Blood' }];
    const edited = editLibraryFilament(library, 'b', { name: 'Red' }, display);
    assert.equal(edited[1].name, 'Red (2)');
    assert.equal(edited[0], library[0]);
    assert.equal(new Set(edited.map(filamentKey)).size, 2);
    const unnamed: LibraryFilament[] = [
        { id: '1', color: '#000000', td: 0.1 },
        { id: '2', color: '#808080', td: 0.1 },
    ];
    assert.equal(
        editLibraryFilament(unnamed, '2', { color: '#000000' }, display)[1].name,
        '#000000 (2)'
    );
    // Nor the same as a filament an opened project brought, which has no entry.
    assert.equal(
        editLibraryFilament(unnamed, '2', { color: '#ff0000' }, display, [
            { color: '#ff0000' },
            { color: '#808080' },
        ])[1].name,
        '#ff0000 (2)'
    );
    assert.equal(normalizeLibrary([red, { ...red, id: 'copy' }]).length, 1);
});

testWithStorage('profiles saved before the library load and save unchanged', (storage) => {
    const raw = JSON.stringify([
        // A version 1 profile, whose conventional TD is converted when it loads.
        { id: 'old', name: 'Old', version: 1, filaments: [red], createdAt: 1, updatedAt: 1 },
    ]);
    storage.setItem(PROFILES_STORAGE_KEY, raw);
    const profiles = loadProfiles();
    assert.deepEqual(loadFilamentLibrary(), []);
    assert.equal(storage.getItem(PROFILES_STORAGE_KEY), raw);
    // Filling the library adds a record and leaves the stored profiles byte for byte.
    assert.ok(saveFilamentLibrary(withFilaments([], [profiles[0].filaments])));
    const filled = storage.getItem(PROFILES_STORAGE_KEY)!;
    assert.ok(filled.startsWith(`${raw.slice(0, -1)},{"id":"${FILAMENT_LIBRARY_ID}"`));
    assert.deepEqual(loadProfiles(), profiles);
    assert.equal(loadFilamentLibrary().length, 1);
    // Text no version could read is kept beside the library, not replaced by it.
    storage.setItem(PROFILES_STORAGE_KEY, '{not json');
    assert.ok(saveFilamentLibrary([red]));
    assert.deepEqual(loadFilamentLibrary(), [red]);
    assert.equal(JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!)[0], '{not json');
});

testWithStorage('the library is stored with the profiles and never listed as one', (storage) => {
    const profile = createProfile('Mine', [{ ...red, td: 0.3 }]);
    assert.ok(saveProfilesToStorage([profile], [red]));
    assert.deepEqual(loadProfiles(), [profile]);
    // Read back from storage, not from what the save remembered.
    const raw = storage.getItem(PROFILES_STORAGE_KEY)!;
    storage.setItem(PROFILES_STORAGE_KEY, `${raw} `);
    assert.deepEqual(
        loadProfiles().map(({ id }) => id),
        [profile.id]
    );
    assert.deepEqual(loadFilamentLibrary(), [red]);
    // A save that only knows the profiles keeps the library.
    assert.ok(saveProfilesToStorage([]));
    assert.deepEqual(loadFilamentLibrary(), [red]);
    assert.deepEqual(loadProfiles(), []);
});

test('a library exported as a profile by an older version imports as an ordinary profile', () => {
    const { imported } = importProfiles(
        [],
        [{ ...createProfile('Filament library', [red]), id: FILAMENT_LIBRARY_ID }]
    );
    assert.equal(imported.length, 1);
    assert.notEqual(imported[0].id, FILAMENT_LIBRARY_ID);
    assert.equal(isNewerBuildProfile(imported[0]), false);
});

test('a HueForge spool list larger than a profile fits in the library', (t) => {
    // Browsers have no randomUUID on a plain http:// address.
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    t.after(() => Reflect.deleteProperty(crypto, 'randomUUID'));
    const rows = Array.from(
        { length: 400 },
        (_, index) => `Acme,Spool ${index},#${index.toString(16).padStart(6, '0')},2.1`
    );
    const incoming = parseHueForgeCSV(['Brand,Name,Color,TD', ...rows].join('\n'))!;
    const library = withFilaments([], [importableFilaments(incoming)]);
    assert.equal(library.length, 400);
    assert.equal(createProfile('Filament library', library).filaments.length, 400);
    // Conventional TD is converted to a hiding distance once.
    assert.equal(library[0].td, 0.21);
    assert.deepEqual(importableFilaments([{} as never, null as never]), []);
});

const libraryRecord = (updatedAt: number, ...filaments: object[]) => ({
    id: FILAMENT_LIBRARY_ID,
    name: 'Filament library',
    version: 3,
    createdAt: 0,
    updatedAt,
    filaments,
});
const storedFilaments = (raw: string | null, id = FILAMENT_LIBRARY_ID) =>
    (JSON.parse(raw!) as { id: string; filaments: Filament[] }[])
        .filter((record) => record.id === id)
        .flatMap(({ filaments }) => filaments.map(({ id, name, td }) => [id, name, td]));

test('two tabs saving at once keep both edits, in the library and in a profile', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ ...red, id, name: id }));
    const profile = (updatedAt: number, ...filaments: Filament[]) => ({
        ...libraryRecord(updatedAt, ...filaments),
        id: 'mine',
        name: 'Mine',
    });
    const base = JSON.stringify([profile(1, a, b), libraryRecord(1, a, b, c)]);
    // The other tab renames a, saves a new hiding distance for b, deletes c and adds d.
    const stored = JSON.stringify([
        profile(2, { ...a, name: 'A' }, { ...b, td: 0.72 }),
        libraryRecord(2, { ...a, name: 'A' }, b, { ...red, id: 'd', name: 'D' }),
    ]);
    const ours = JSON.stringify([
        profile(3, a, { ...b, name: 'B' }),
        libraryRecord(3, a, { ...b, name: 'B' }, c),
    ]);
    const merged = keepProfilesAddedElsewhere(ours, stored, base);
    assert.deepEqual(storedFilaments(merged, 'mine'), [
        ['a', 'A', 0.21],
        ['b', 'B', 0.72],
    ]);
    assert.deepEqual(storedFilaments(merged), [
        ['a', 'A', 0.21],
        ['b', 'B', 0.21],
        ['d', 'D', 0.21],
    ]);
});

test('two tabs that start the library at once keep both their filaments', () => {
    const ours = JSON.stringify([libraryRecord(2, red)]);
    const stored = JSON.stringify([libraryRecord(1, { ...red, id: 'b', name: 'Blue' })]);
    for (const base of [null, '[]']) {
        const merged = keepProfilesAddedElsewhere(ours, stored, base);
        assert.deepEqual(storedFilaments(merged), [
            ['r', 'Red', 0.21],
            ['b', 'Blue', 0.21],
        ]);
    }
});

test('a hiding distance typed here never joins a calibration saved elsewhere', () => {
    const list = (updatedAt: number, filament: Filament) =>
        JSON.stringify([{ ...libraryRecord(updatedAt, filament), id: 'mine' }]);
    const merged = keepProfilesAddedElsewhere(
        list(3, { ...red, td: 0.5 }),
        list(2, { ...red, name: 'Ruby', td: 0.31, calibration }),
        list(1, red)
    );
    assert.deepEqual(JSON.parse(merged)[0].filaments, [
        { id: 'r', color: red.color, td: 0.5, name: 'Ruby', brand: 'Acme' },
    ]);
});

testWithStorage('emptying the library keeps a filament another tab adds meanwhile', (storage) => {
    assert.ok(saveFilamentLibrary([red]));
    const base = storage.getItem(PROFILES_STORAGE_KEY)!;
    assert.ok(saveFilamentLibrary([]));
    const ours = storage.getItem(PROFILES_STORAGE_KEY)!;
    const stored = JSON.stringify([libraryRecord(2, red, { ...red, id: 'b', name: 'Blue' })]);
    assert.deepEqual(storedFilaments(keepProfilesAddedElsewhere(ours, stored, base)), [
        ['b', 'Blue', 0.21],
    ]);
});

test('joining two stored lists joins their libraries, and the last saved edit wins', () => {
    const [a, b] = ['a', 'b'].map((id) => ({ ...red, id, name: id }));
    const older = JSON.stringify([libraryRecord(1, a, b)]);
    const newer = JSON.stringify([libraryRecord(2, { ...a, name: 'A' })]);
    for (const source of [undefined, 'degraded'] as const) {
        for (const [local, indexed] of [
            [older, newer],
            [newer, older],
        ]) {
            const joined = mergeStoredProfileLists(local, indexed, source && { source });
            assert.deepEqual(storedFilaments(joined), [
                ['a', 'A', 0.21],
                ['b', 'b', 0.21],
            ]);
        }
    }
});
