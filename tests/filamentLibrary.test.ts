import test from 'node:test';
import assert from 'node:assert/strict';

import type { Filament } from '../src/types/index.ts';
import { estimateHidingDistanceFromColor } from '../src/lib/colorUtils.ts';
import {
    applyLibraryEdit,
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
    // Text no version could read is not replaced by a library.
    storage.setItem(PROFILES_STORAGE_KEY, '{not json');
    assert.equal(saveFilamentLibrary([red]), false);
    assert.equal(storage.getItem(PROFILES_STORAGE_KEY), '{not json');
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

test('a HueForge spool list larger than a profile fits in the library', () => {
    const rows = Array.from(
        { length: 400 },
        (_, index) => `Acme,Spool ${index},#${index.toString(16).padStart(6, '0')},2.1`
    );
    const incoming = parseHueForgeCSV(['Brand,Name,Color,TD', ...rows].join('\n'))!;
    const library = withFilaments([], [importableFilaments(incoming)]);
    assert.equal(library.length, 400);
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
const libraryNames = (raw: string | null) =>
    (JSON.parse(raw!) as ReturnType<typeof libraryRecord>[])
        .filter(({ id }) => id === FILAMENT_LIBRARY_ID)
        .map(({ filaments }) => filaments.map((filament) => (filament as Filament).name));

test('two tabs editing different filaments keep both edits', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ ...red, id, name: id }));
    const base = JSON.stringify([libraryRecord(1, a, b, c)]);
    const stored = JSON.stringify([libraryRecord(2, { ...a, name: 'A' }, b, { ...c, id: 'd' })]);
    const ours = JSON.stringify([libraryRecord(3, a, { ...b, name: 'B' }, c)]);
    // Their rename, deletion of c and addition of d; our rename of b.
    assert.deepEqual(libraryNames(keepProfilesAddedElsewhere(ours, stored, base)), [
        ['A', 'B', 'c'],
    ]);
});

test('joining two stored lists joins their libraries into one', () => {
    const [a, b] = ['a', 'b'].map((id) => ({ ...red, id, name: id }));
    const local = JSON.stringify([libraryRecord(1, a)]);
    const indexed = JSON.stringify([libraryRecord(2, { ...a, name: 'A' }, b)]);
    assert.deepEqual(libraryNames(mergeStoredProfileLists(local, indexed)), [['A', 'b']]);
    assert.deepEqual(
        libraryNames(mergeStoredProfileLists(local, indexed, { source: 'degraded' })),
        [['A', 'b']]
    );
});
