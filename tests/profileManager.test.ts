import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
    parseHueForgeCSV,
    CURRENT_PROFILE_VERSION,
    buildProfileExportSnapshot,
    createProfile,
    exportProfileBlob,
    importProfiles,
    loadFilamentLibrary,
    loadLastProfileId,
    loadProfiles,
    parseProfileFile,
    profileFilamentsEqual,
    profileFileName,
    renameProfile,
    sanitizeProfileFilament,
    saveFilamentLibrary,
    saveProfilesToStorage,
    repairDuplicateFilamentIds,
    type AutoPaintProfile,
} from '../src/lib/profileManager.ts';
import { testWithStorage } from './helpers/memoryStorage.ts';
import { makeFrontlitCalibration } from './helpers/appearanceFixtures.ts';

const PROFILES_KEY = 'kromacut.autopaint.profiles';
const LAST_PROFILE_KEY = 'kromacut.autopaint.lastProfileId';

const makeAppearance = (proofId: string) => ({
    schemaVersion: 1 as const,
    proofs: [{ id: proofId } as never],
    viewingSessions: [],
    targetJudgments: [],
    stackMatrices: [],
});

const makeProfile = (
    overrides: Partial<AutoPaintProfile> & Pick<AutoPaintProfile, 'id' | 'name' | 'filaments'>
): AutoPaintProfile => ({
    version: 3,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
});

const oldPhotoCalibration = {
    measurements: [{ color: '#ffffff', rgb: [245, 240, 230], thickness: 0.4 }],
    whiteReference: [255, 255, 255],
    td: [2.5, 3.5, 4.5],
    tdSingleValue: 3.5,
    confidence: 0.92,
    calibrationDate: '2025-01-01T00:00:00.000Z',
};

test('auto-paint profile exports use kfil filenames', () => {
    assert.equal(profileFileName('PLA Basic White'), 'PLA_Basic_White.kfil');
    // Every alphabet keeps its letters; what a file system refuses is still replaced.
    assert.equal(profileFileName('Мой профиль'), 'Мой_профиль.kfil');
    assert.equal(profileFileName('红色 1/2: "x"'), '红色_1_2___x_.kfil');
});

test('OS-opened profile duplicates resolve to the saved item while preserving import safeguards', () => {
    const saved = createProfile('Saved profile', [{ id: 'white', color: '#ffffff', td: 0.6 }]);
    const duplicate = { ...saved, id: 'different-id', name: 'File profile' };
    const result = importProfiles([saved], [duplicate]);
    assert.equal(result.imported.length, 0);
    assert.equal(result.resolved[0], saved);
    assert.equal(result.profiles.length, 1);
    assert.deepEqual(result.accepted[0].filaments, duplicate.filaments);
    const overwritten = importProfiles([saved], [{ ...saved, name: 'Updated profile' }]);
    assert.equal(overwritten.resolved[0], overwritten.imported[0]);
    assert.equal(overwritten.resolved[0].name, 'Updated profile');
    assert.deepEqual(importProfiles([saved], [null as never]).resolved, []);
});

test('dirty profile exports use a fresh id and omit incompatible appearance evidence', () => {
    const active = makeProfile({
        id: 'saved-profile',
        name: 'Saved Profile',
        filaments: [{ id: 'old-filament', color: '#111111', td: 0.2 }],
        appearance: makeAppearance('saved-proof'),
    });
    const exported = buildProfileExportSnapshot(
        active,
        [{ id: 'edited-filament', color: '#222222', td: 0.3 }],
        true
    );

    assert.notEqual(exported.id, active.id);
    assert.equal(exported.name, 'Saved Profile (unsaved edits)');
    assert.equal(exported.appearance, undefined);
    assert.equal(exported.filaments[0].id, 'edited-filament');
});

test('profile dirty equality includes stable filament identity', () => {
    assert.equal(
        profileFilamentsEqual(
            [{ id: 'first-id', color: '#ffffff', td: 0.4 }],
            [{ id: 'second-id', color: '#ffffff', td: 0.4 }]
        ),
        false
    );
});

const HUEFORGE_CSV = `Brand, Type, Color, Name, TD, Tags, Secondary_Type, Secondary_Color, Secondary_Strength, Owned, Uuid
Inland Basic,PLA,#bf9c81,Light Brown,1.7,,None,#0000ff,0,true,{631cbb3a-9db8-45b4-96cd-5d21a5f3b2e9}
Overture Basic,PLA,#033877,Blue,3.5,,None,#0000ff,0,true,{c8518afd-068e-4a5c-90d2-9981d4d7edde}`;

test('parseHueForgeCSV returns null for empty input', () => {
    assert.equal(parseHueForgeCSV(''), null);
    assert.equal(parseHueForgeCSV('Brand, Type, Color'), null);
});

test('parseHueForgeCSV returns null when no valid filament rows', () => {
    const csv = `Brand, Type, Color, Name, TD, Tags, Secondary_Type, Secondary_Color, Secondary_Strength, Owned, Uuid
Inland Basic,PLA,,Light Brown,,,,,,true,{631cbb3a-9db8-45b4-96cd-5d21a5f3b2e9}`;
    assert.equal(parseHueForgeCSV(csv), null);
});

test('parseHueForgeCSV parses filaments from HueForge CSV', () => {
    const profiles = parseHueForgeCSV(HUEFORGE_CSV, 'My Spools');
    assert.ok(profiles);
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].name, 'My Spools');
    assert.equal(profiles[0].filaments.length, 2);
});

test('parseHueForgeCSV maps color and conventional TD to hiding distance', () => {
    const [profile] = parseHueForgeCSV(HUEFORGE_CSV)!;
    const [first] = profile.filaments;
    assert.equal(first.color, '#BF9C81');
    assert.equal(first.td, 0.17);
    assert.equal(profile.filaments[1].td, 0.35);
});

test('parseHueForgeCSV strips braces from UUIDs', () => {
    const [profile] = parseHueForgeCSV(HUEFORGE_CSV)!;
    assert.equal(profile.filaments[0].id, '631cbb3a-9db8-45b4-96cd-5d21a5f3b2e9');
    assert.equal(profile.filaments[1].id, 'c8518afd-068e-4a5c-90d2-9981d4d7edde');
});

test('parseHueForgeCSV deterministically disambiguates repeated UUIDs', () => {
    const csv = `Brand,Color,Name,TD,Uuid
Brand A,#ffffff,White,4.0,{shared-spool}
Brand B,#000000,Black,0.5,{shared-spool}
Brand C,#ff0000,Red,2.0,{shared-spool}`;

    const first = parseHueForgeCSV(csv)!;
    const second = parseHueForgeCSV(csv)!;
    const expectedIds = ['shared-spool', 'shared-spool-2', 'shared-spool-3'];

    assert.deepEqual(
        first[0].filaments.map((filament) => filament.id),
        expectedIds
    );
    assert.deepEqual(
        second[0].filaments.map((filament) => filament.id),
        expectedIds
    );
    assert.equal(new Set(first[0].filaments.map((filament) => filament.id)).size, 3);
});

test('legacy working filaments retain every row under collision-free ids', () => {
    const calibration = { preserved: true } as never;
    const repaired = repairDuplicateFilamentIds([
        { id: 'shared', color: '#ffffff', td: 0.4 },
        { id: 'shared-2', color: '#000000', td: 0.1 },
        { id: 'shared', color: '#ff0000', td: 0.3, calibration },
        { id: 'shared', color: '#00ff00', td: 0.3 },
    ]);

    assert.deepEqual(
        repaired.map((filament) => filament.id),
        ['shared', 'shared-2', 'shared-3', 'shared-4']
    );
    assert.equal(repaired[2].calibration, calibration);
});

test('parseHueForgeCSV formats names as <mfr>-<color-name>-<color-hex>', () => {
    const [profile] = parseHueForgeCSV(HUEFORGE_CSV)!;
    assert.equal(profile.filaments[0].name, 'Inland Basic-Light Brown-#BF9C81');
    assert.equal(profile.filaments[1].name, 'Overture Basic-Blue-#033877');
});

test('parseHueForgeCSV preserves brand field', () => {
    const [profile] = parseHueForgeCSV(HUEFORGE_CSV)!;
    assert.equal(profile.filaments[0].brand, 'Inland Basic');
    assert.equal(profile.filaments[1].brand, 'Overture Basic');
});

test('parseHueForgeCSV handles columns in non-standard order', () => {
    const csv = `TD, Name, Uuid, Color, Brand, Type
1.7,Light Brown,{631cbb3a-9db8-45b4-96cd-5d21a5f3b2e9},#bf9c81,Inland Basic,PLA`;
    const [profile] = parseHueForgeCSV(csv)!;
    const [f] = profile.filaments;
    assert.equal(f.color, '#BF9C81');
    assert.equal(f.td, 0.17);
    assert.equal(f.brand, 'Inland Basic');
    assert.equal(f.name, 'Inland Basic-Light Brown-#BF9C81');
    assert.equal(f.id, '631cbb3a-9db8-45b4-96cd-5d21a5f3b2e9');
});

test('parseHueForgeCSV handles quoted fields containing commas', () => {
    const csv = `Brand,Color,Name,TD,Uuid
"Inland, Basic",#bf9c81,"Light, Brown",1.7,{631cbb3a-9db8-45b4-96cd-5d21a5f3b2e9}`;
    const [profile] = parseHueForgeCSV(csv)!;
    const [f] = profile.filaments;
    assert.equal(f.brand, 'Inland, Basic');
    assert.equal(f.color, '#BF9C81');
    assert.equal(f.name, 'Inland, Basic-Light, Brown-#BF9C81');
    assert.equal(f.td, 0.17);
});

test('parseHueForgeCSV handles escaped quotes inside quoted fields', () => {
    const csv = `Brand,Color,Name,TD
"Brand ""X""",#ff0000,Red,2.1`;
    const [profile] = parseHueForgeCSV(csv)!;
    assert.equal(profile.filaments[0].brand, 'Brand "X"');
});

test('parseHueForgeCSV handles field with backslash and embedded quote (double-escape)', () => {
    // brand value: backslash \"  (backslash + quote, 12 chars)
    // RFC 4180: wrap in quotes, double the interior " → "backslash \"""
    // JS template: \\ for the literal backslash → "backslash \\"""
    const csv = `Brand,Color,Name,TD
"backslash \\""",#aa1122,Red,1.5`;
    const [profile] = parseHueForgeCSV(csv)!;
    assert.equal(profile.filaments[0].brand, 'backslash \\"');
});

test('parseHueForgeCSV parses TSV input', () => {
    const tsv = `Brand\tColor\tName\tTD\tUuid
Inland Basic\t#bf9c81\tLight Brown\t1.7\t{631cbb3a-9db8-45b4-96cd-5d21a5f3b2e9}
Overture Basic\t#033877\tBlue\t3.5\t{c8518afd-068e-4a5c-90d2-9981d4d7edde}`;
    const profiles = parseHueForgeCSV(tsv, 'My Spools');
    assert.ok(profiles);
    assert.equal(profiles[0].filaments.length, 2);
    assert.equal(profiles[0].filaments[0].color, '#BF9C81');
    assert.equal(profiles[0].filaments[0].brand, 'Inland Basic');
    assert.equal(profiles[0].filaments[1].color, '#033877');
});

test('parseHueForgeCSV handles quoted fields containing newlines', () => {
    const csv = `Brand,Color,Name,TD
"Inland\nBasic",#bf9c81,"Light\nBrown",1.7`;
    const [profile] = parseHueForgeCSV(csv)!;
    const [f] = profile.filaments;
    assert.equal(f.brand, 'Inland\nBasic');
    assert.equal(f.name, 'Inland\nBasic-Light\nBrown-#BF9C81');
    assert.equal(f.color, '#BF9C81');
    assert.equal(f.td, 0.17);
});

test('parseHueForgeCSV TSV does not split on commas in values', () => {
    const tsv = `Brand\tColor\tName\tTD
Inland, Basic\t#bf9c81\tLight Brown\t1.7`;
    const [profile] = parseHueForgeCSV(tsv)!;
    assert.equal(profile.filaments[0].brand, 'Inland, Basic');
});

test('parseHueForgeCSV skips rows with invalid hex color', () => {
    const csv = `Brand,Color,Name,TD
Inland Basic,red,Light Brown,1.7
Inland Basic,rgb(255,0,0),Light Brown,1.7
Overture Basic,#033877,Blue,3.5`;
    const [profile] = parseHueForgeCSV(csv)!;
    assert.equal(profile.filaments.length, 1);
    assert.equal(profile.filaments[0].color, '#033877');
});

test('parseHueForgeCSV skips rows with TD out of plausible range', () => {
    const csv = `Brand,Color,Name,TD
Inland Basic,#bf9c81,Light Brown,-1
Inland Basic,#bf9c81,Light Brown,0
Inland Basic,#bf9c81,Light Brown,99
Overture Basic,#033877,Blue,3.5`;
    const [profile] = parseHueForgeCSV(csv)!;
    assert.equal(profile.filaments.length, 1);
    assert.equal(profile.filaments[0].td, 0.35);
});

test('parseHueForgeCSV rejects TD values with trailing characters', () => {
    const csv = `Brand,Color,Name,TD
Inland Basic,#bf9c81,Malformed,1.7junk
Overture Basic,#033877,Blue,3.5`;
    const [profile] = parseHueForgeCSV(csv)!;
    assert.equal(profile.filaments.length, 1);
    assert.equal(profile.filaments[0].color, '#033877');
});

test('parseHueForgeCSV strips a leading UTF-8 BOM before parsing the header', () => {
    // A UTF-8 BOM (U+FEFF) is often prepended by spreadsheet tools (e.g.
    // Excel) when saving CSV/TSV. Without stripping it, the first header
    // cell reads as "\uFEFFColor" instead of "Color", so the Color column
    // lookup fails for every row and no filaments are imported.
    const csv = `\uFEFFColor,TD,Name
#bf9c81,1.7,Light Brown`;
    const profiles = parseHueForgeCSV(csv, 'My Spools');
    assert.ok(profiles);
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].filaments.length, 1);
    assert.equal(profiles[0].filaments[0].color, '#BF9C81');
    assert.equal(profiles[0].filaments[0].td, 0.17);
});

test('parseHueForgeCSV strips a leading UTF-8 BOM from TSV input as well', () => {
    const tsv = `\uFEFFBrand\tColor\tName\tTD
Inland Basic\t#bf9c81\tLight Brown\t1.7`;
    const [profile] = parseHueForgeCSV(tsv)!;
    assert.equal(profile.filaments.length, 1);
    assert.equal(profile.filaments[0].color, '#BF9C81');
    assert.equal(profile.filaments[0].brand, 'Inland Basic');
});

test('auto-paint profiles can be renamed without changing filament data', () => {
    const profiles = [
        makeProfile({
            id: 'profile-1',
            name: 'Original Name',
            version: 1,
            filaments: [{ id: 'filament-1', color: '#ffffff', td: 2.5 }],
        }),
    ];

    const renamed = renameProfile(profiles, 'profile-1', '  New Name  ');

    assert.equal(renamed[0].name, 'New Name');
    assert.deepEqual(renamed[0].filaments, profiles[0].filaments);
    assert.ok(renamed[0].updatedAt >= profiles[0].updatedAt);
});

test('profile imports strip legacy photo calibration objects', () => {
    const incoming = [
        makeProfile({
            id: 'profile-old',
            name: 'Legacy Profile',
            version: 1,
            filaments: [
                {
                    id: 'filament-old',
                    color: '#ffffff',
                    td: 3.5,
                    calibration: oldPhotoCalibration as never,
                },
            ],
        }),
    ];

    const result = importProfiles([], incoming);

    assert.equal(result.imported.length, 1);
    assert.equal(result.imported[0].filaments[0].calibration, undefined);
});

test('same-id legacy imports cannot erase newer appearance calibration evidence', () => {
    const existing = makeProfile({
        id: 'calibrated-profile',
        name: 'Calibrated Profile',
        filaments: [{ id: 'filament-1', color: '#ffffff', td: 0.4 }],
        appearance: makeAppearance('calibrated-proof'),
        updatedAt: 2,
    });
    const legacy = makeProfile({
        id: existing.id,
        name: existing.name,
        version: 2,
        filaments: structuredClone(existing.filaments),
    });
    const result = importProfiles([existing], [legacy]);

    assert.equal(result.overwritten.length, 0);
    assert.equal(
        result.profiles.find((profile) => profile.id === existing.id)?.appearance,
        existing.appearance
    );
    assert.equal(result.profiles.length, 2);
    assert.notEqual(result.imported[0].id, existing.id);
    assert.equal(result.imported[0].name, 'Calibrated Profile (2)');
});

test('native profile imports reject duplicate filament ids without overwriting evidence', () => {
    const existing = makeProfile({
        id: 'calibrated-profile-with-unique-filaments',
        name: 'Safe Calibrated Profile',
        filaments: [
            { id: 'white', color: '#ffffff', td: 0.4 },
            { id: 'black', color: '#000000', td: 0.1 },
        ],
        appearance: makeAppearance('keep-this-proof'),
        updatedAt: 2,
    });
    const parsed = parseProfileFile(
        JSON.stringify({
            ...existing,
            filaments: [
                { id: 'collision', color: '#ffffff', td: 0.4 },
                { id: 'collision', color: '#000000', td: 0.1 },
            ],
        })
    );

    assert.ok(parsed);
    const result = importProfiles([existing], parsed!);

    assert.deepEqual(result.profiles, [existing]);
    assert.equal(result.imported.length, 0);
    assert.equal(result.overwritten.length, 0);
    assert.deepEqual(result.skipped, ['Safe Calibrated Profile (duplicate filament ids)']);
});

testWithStorage(
    'stored profiles repair duplicate filament ids without risking later data loss',
    (storage) => {
        const duplicateProfile = JSON.stringify([
            makeProfile({
                // Exercise duplicate-id repair and reserved-profile-id migration
                // together so both values remain stable after the single rewrite.
                id: 'tpl_stored-duplicate-filaments',
                name: 'Stored Invalid Profile',
                filaments: [
                    { id: 'duplicate', color: '#ffffff', td: 0.4 },
                    { id: 'duplicate', color: '#000000', td: 0.1 },
                ],
                appearance: makeAppearance('ambiguous-proof'),
            }),
        ]);

        storage.setItem(PROFILES_KEY, duplicateProfile);
        const loaded = loadProfiles();
        assert.equal(loaded.length, 1);
        assert.deepEqual(
            loaded[0].filaments.map((filament) => filament.id),
            ['duplicate', 'duplicate-2']
        );
        assert.equal(loaded[0].appearance, undefined);

        const additional = {
            ...loaded[0],
            id: 'unrelated-profile',
            name: 'Unrelated Profile',
        };
        assert.equal(saveProfilesToStorage([...loaded, additional]), true);
        const persisted = JSON.parse(storage.getItem(PROFILES_KEY)!) as AutoPaintProfile[];
        assert.equal(persisted.length, 2);
        assert.deepEqual(
            persisted[0].filaments.map((filament) => filament.id),
            ['duplicate', 'duplicate-2']
        );
        assert.equal(persisted[0].appearance, undefined);
    }
);

testWithStorage(
    'stored reserved profile migration preserves the last-selected custom profile',
    (storage) => {
        const reservedId = 'tpl_selected-custom-profile';
        storage.setItem(
            PROFILES_KEY,
            JSON.stringify([
                makeProfile({
                    id: reservedId,
                    name: 'Selected Custom Profile',
                    filaments: [{ id: 'white', color: '#ffffff', td: 0.4 }],
                }),
            ])
        );
        storage.setItem(LAST_PROFILE_KEY, reservedId);

        const loaded = loadProfiles();
        assert.equal(loaded.length, 1);
        assert.notEqual(loaded[0].id, reservedId);
        assert.equal(loadLastProfileId(), loaded[0].id);
        const persisted = JSON.parse(storage.getItem(PROFILES_KEY)!) as AutoPaintProfile[];
        assert.equal(persisted[0].id, loaded[0].id);
    }
);

testWithStorage(
    'reserved profile migration leaves last selection unchanged when persistence fails',
    (storage) => {
        const reservedId = 'tpl_failed-profile-migration';
        const raw = JSON.stringify([
            makeProfile({
                id: reservedId,
                name: 'Unpersisted Custom Profile',
                filaments: [{ id: 'white', color: '#ffffff', td: 0.4 }],
            }),
        ]);
        storage.setItem(PROFILES_KEY, raw);
        storage.setItem(LAST_PROFILE_KEY, reservedId);

        const originalSetItem = storage.setItem;
        storage.setItem = (key: string, value: string) => {
            if (key === PROFILES_KEY) throw new Error('quota exceeded');
            originalSetItem.call(storage, key, value);
        };
        const loaded = loadProfiles();
        assert.equal(loaded.length, 1);
        assert.notEqual(loaded[0].id, reservedId);
        assert.equal(storage.getItem(PROFILES_KEY), raw);
        assert.equal(storage.getItem(LAST_PROFILE_KEY), reservedId);
    }
);

testWithStorage(
    'profile creation repairs working-state collisions and storage rejects invalid profiles',
    (storage) => {
        const created = createProfile('Recovered Working State', [
            { id: 'same', color: '#ffffff', td: 0.4 },
            { id: 'same', color: '#000000', td: 0.1 },
        ]);
        assert.deepEqual(
            created.filaments.map((filament) => filament.id),
            ['same', 'same-2']
        );
        assert.equal(saveProfilesToStorage([created]), true);

        const invalid = {
            ...created,
            filaments: created.filaments.map((filament) => ({ ...filament, id: 'collision' })),
        };
        assert.equal(saveProfilesToStorage([invalid]), false);
        assert.deepEqual(JSON.parse(storage.getItem(PROFILES_KEY)!), [created]);
    }
);

testWithStorage(
    'stored auto-paint profiles strip legacy photo calibration objects on load',
    (storage) => {
        storage.setItem(
            PROFILES_KEY,
            JSON.stringify([
                makeProfile({
                    id: 'profile-stored',
                    name: 'Stored Legacy Profile',
                    version: 1,
                    filaments: [
                        {
                            id: 'filament-stored',
                            color: '#ffffff',
                            td: 3.5,
                            calibration: oldPhotoCalibration as never,
                        },
                    ],
                }),
            ])
        );

        const loaded = loadProfiles();
        assert.equal(loaded.length, 1);
        assert.equal(loaded[0].filaments[0].calibration, undefined);
    }
);

testWithStorage(
    'stored profiles reuse an unchanged sanitized snapshot and invalidate on external writes',
    (storage) => {
        const storedProfile = (id: string) =>
            JSON.stringify([
                makeProfile({
                    id,
                    name: `Profile ${id}`,
                    filaments: [{ id: 'filament', color: '#ffffff', td: 0.5 }],
                }),
            ]);

        storage.setItem(PROFILES_KEY, storedProfile('cached-a'));
        const first = loadProfiles();
        assert.strictEqual(loadProfiles(), first);

        storage.setItem(PROFILES_KEY, storedProfile('cached-b'));
        const changed = loadProfiles();
        assert.notStrictEqual(changed, first);
        assert.equal(changed[0].id, 'cached-b');
    }
);

test('v1 profile imports migrate uncalibrated tds to hiding distances', () => {
    const incoming = [
        makeProfile({
            id: 'profile-v1',
            name: 'Legacy Scale Profile',
            version: 1,
            filaments: [{ id: 'f-uncal', color: '#ffffff', td: 4.0 }],
        }),
    ];

    const result = importProfiles([], incoming);
    assert.equal(result.imported.length, 1);
    assert.equal(result.imported[0].version, CURRENT_PROFILE_VERSION);
    assert.ok(Math.abs(result.imported[0].filaments[0].td - 0.4) < 1e-12);
});

test('v1 profile imports re-sync calibrated tds to the measured scalar', () => {
    const calibration = makeFrontlitCalibration([0.4, 0.45, 0.5], {
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
        tdSingleValue: 0.5,
        confidence: 0.9,
        calibrationDate: '2026-07-01T00:00:00.000Z',
    });
    const incoming = [
        makeProfile({
            id: 'profile-v1-cal',
            name: 'Legacy Calibrated Profile',
            version: 1,
            filaments: [{ id: 'f-cal', color: '#ffffff', td: 0.5, calibration }],
        }),
    ];

    const result = importProfiles([], incoming);
    assert.equal(result.imported.length, 1);
    // Calibrated filaments never get the ×0.1 conversion; td stays the measured scalar.
    assert.equal(result.imported[0].filaments[0].td, 0.5);
    assert.ok(result.imported[0].filaments[0].calibration);
});

test('v2 profile imports are not re-scaled (double-import idempotence)', async () => {
    const incoming = [
        makeProfile({
            id: 'profile-v2',
            name: 'HD Profile',
            version: CURRENT_PROFILE_VERSION,
            filaments: [{ id: 'f-hd', color: '#ffffff', td: 0.4 }],
        }),
    ];

    const first = importProfiles([], incoming);
    assert.equal(first.imported[0].filaments[0].td, 0.4);

    // Export → parse → re-import must be a no-op on td values.
    const blob = exportProfileBlob(first.imported[0]);
    const json = await blob.text();
    const reparsed = parseProfileFile(json);
    assert.ok(reparsed);
    const second = importProfiles([], reparsed!);
    // Same id → overwrite path; td unchanged.
    assert.equal(second.profiles.length, 1);
    const stored = second.profiles.find((p) => p.id === 'profile-v2');
    assert.ok(stored);
    assert.equal(stored!.filaments[0].td, 0.4);
});

test('calibrated frontlit fixture imports without rescaling measured hiding distances', () => {
    const raw = readFileSync(
        resolve(process.cwd(), 'tests/assets/filament-profiles/8_Colors_Calibrated_Frontlit.kfil'),
        'utf8'
    );
    const parsed = parseProfileFile(raw);

    assert.ok(parsed);
    assert.equal(parsed.length, 1);

    const source = parsed[0];
    assert.equal(source.name, '8 Colors Calibrated Frontlit');
    assert.equal(source.version, 2);
    assert.equal(source.filaments.length, 8);

    const sourceTds = source.filaments.map((filament) => filament.td);
    const result = importProfiles([], parsed);

    assert.equal(result.imported.length, 1);
    assert.equal(result.imported[0].version, CURRENT_PROFILE_VERSION);
    assert.deepEqual(
        result.imported[0].filaments.map((filament) => filament.td),
        sourceTds
    );

    for (const filament of result.imported[0].filaments) {
        assert.ok(filament.calibration);
        assert.equal(filament.calibration.basis, 'frontlit');
        assert.equal(filament.calibration.tdSingleValue, filament.td);
        assert.equal(filament.calibration.filamentColor, filament.color);
    }
});

testWithStorage(
    'stored v1/v2 profiles migrate to v3 without re-scaling v2 hiding distances',
    (storage) => {
        storage.setItem(
            PROFILES_KEY,
            JSON.stringify([
                makeProfile({
                    id: 'stored-v1',
                    name: 'Stored Legacy Scale',
                    version: 1,
                    filaments: [{ id: 'f1', color: '#f7d000', td: 6.3 }],
                }),
                makeProfile({
                    id: 'stored-v2',
                    name: 'Stored HD',
                    version: 2,
                    filaments: [{ id: 'f2', color: '#f7d000', td: 0.63 }],
                }),
            ])
        );

        const loaded = loadProfiles();
        assert.equal(loaded.length, 2);
        const v1 = loaded.find((p) => p.id === 'stored-v1');
        const v2 = loaded.find((p) => p.id === 'stored-v2');
        assert.ok(v1 && v2);
        assert.ok(Math.abs(v1!.filaments[0].td - 0.63) < 1e-12, 'v1 td migrates ×0.1');
        assert.equal(v2!.filaments[0].td, 0.63, 'v2 td untouched');
        assert.equal(v1!.version, CURRENT_PROFILE_VERSION);
        assert.equal(v2!.version, CURRENT_PROFILE_VERSION);
    }
);

test('loading a calibrated filament backfills the calibrated swatch color', () => {
    const frontlitCalibration = makeFrontlitCalibration([0.49, 0.51, 0.5], {
        opacityLayers: 7,
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
        confidence: 0.9,
        calibrationDate: '2026-07-02T00:00:00.000Z',
    });
    // Legacy record (no filamentColor) → backfilled with the current color.
    const legacy = sanitizeProfileFilament({
        id: 'f',
        color: '#ffffff',
        td: 0.51,
        calibration: frontlitCalibration,
    });
    assert.ok(legacy?.calibration);
    assert.equal(legacy!.calibration!.filamentColor, '#ffffff');

    // Existing filamentColor is preserved, not overwritten by the current color.
    const stamped = sanitizeProfileFilament({
        id: 'g',
        color: '#111111',
        td: 0.51,
        calibration: { ...frontlitCalibration, filamentColor: '#ffffff' },
    });
    assert.equal(stamped!.calibration!.filamentColor, '#ffffff');
});

test('loading a filament rejects non-positive hiding distances', () => {
    assert.equal(sanitizeProfileFilament({ id: 'zero', color: '#ffffff', td: 0 }), null);
    assert.equal(sanitizeProfileFilament({ id: 'negative', color: '#ffffff', td: -0.1 }), null);
});

test('profile import re-assigns ids that collide with reserved template ids', () => {
    // Ids the built-in templates used stay reserved for user data.
    const template = { id: 'tpl_bambu-pla-basic' };
    const incoming = [
        makeProfile({
            id: template.id,
            name: 'Sneaky Template Impersonator',
            version: 2,
            filaments: [{ id: 'filament-1', color: '#123456', td: 0.15 }],
        }),
    ];

    const reserved = new Set(['tpl_bambu-pla-basic']);
    const result = importProfiles([], incoming, reserved);

    assert.equal(result.imported.length, 1);
    assert.notEqual(result.imported[0].id, template.id);
});

test('profile import re-assigns any tpl_-prefixed id even without an explicit reserved set', () => {
    const incoming = [
        makeProfile({
            id: 'tpl_future-template',
            name: 'Future Template Impersonator',
            version: 2,
            filaments: [{ id: 'filament-1', color: '#123456', td: 0.15 }],
        }),
    ];

    const result = importProfiles([], incoming);

    assert.equal(result.imported.length, 1);
    assert.notEqual(result.imported[0].id, 'tpl_future-template');
});

test('profile import keeps non-reserved ids unchanged', () => {
    const incoming = [
        makeProfile({
            id: 'user-profile-1',
            name: 'User Profile',
            version: 2,
            filaments: [{ id: 'filament-1', color: '#123456', td: 0.15 }],
        }),
    ];

    const reserved = new Set(['tpl_bambu-pla-basic']);
    const result = importProfiles([], incoming, reserved);

    assert.equal(result.imported[0].id, 'user-profile-1');
});

test('profile imports preserve profiles that differ only by filament brand', () => {
    const makeBrandProfile = (id: string, brand: string) =>
        makeProfile({
            id,
            name: `Profile ${brand}`,
            version: 2,
            filaments: [{ id: 'filament-1', color: '#FFFFFF', td: 0.7, name: 'White', brand }],
        });

    const result = importProfiles(
        [makeBrandProfile('profile-a', 'Brand A')],
        [makeBrandProfile('profile-b', 'Brand B')]
    );

    assert.equal(result.imported.length, 1);
    assert.equal(result.skipped.length, 0);
    assert.deepEqual(
        result.profiles.map((profile) => profile.filaments[0].brand),
        ['Brand A', 'Brand B']
    );
});

testWithStorage(
    'profiles written by a newer build are saved back unchanged unless edited here',
    (storage) => {
        const newer = {
            ...makeProfile({
                id: 'from-newer-build',
                name: 'Newer',
                filaments: [{ id: 'n1', color: '#ffffff', td: 0.4 }],
            }),
            version: CURRENT_PROFILE_VERSION + 1,
            futureField: { kept: true },
        };
        const newerAppearance = makeProfile({
            id: 'newer-appearance',
            name: 'Newer appearance',
            filaments: [{ id: 'a1', color: '#000000', td: 0.1 }],
            appearance: { ...makeAppearance('proof'), schemaVersion: 2 } as never,
        });
        const current = makeProfile({
            id: 'current',
            name: 'Current',
            filaments: [{ id: 'c1', color: '#ff0000', td: 0.3 }],
        });
        storage.setItem(PROFILES_KEY, JSON.stringify([newer, newerAppearance, current]));

        const loaded = loadProfiles();
        assert.equal(loaded.length, 3);
        // Renaming another profile saves the whole list; the newer records stay as stored.
        assert.equal(saveProfilesToStorage(renameProfile(loaded, 'current', 'Renamed')), true);
        const saved = JSON.parse(storage.getItem(PROFILES_KEY)!);
        assert.deepEqual(saved[0], newer);
        assert.deepEqual(saved[1], newerAppearance);
        assert.equal(saved[2].name, 'Renamed');

        // A profile edited in this build is saved in this build's format.
        const reloaded = loadProfiles();
        assert.equal(
            saveProfilesToStorage(renameProfile(reloaded, 'from-newer-build', 'Edited')),
            true
        );
        const edited = JSON.parse(storage.getItem(PROFILES_KEY)!)[0];
        assert.equal(edited.name, 'Edited');
        assert.equal(edited.version, CURRENT_PROFILE_VERSION);
        assert.equal(edited.futureField, undefined);
    }
);

testWithStorage(
    "a newer build's imported profile is saved and exported as the file had it until edited",
    (storage) => {
        const newerFile = {
            ...makeProfile({
                id: 'from-newer-file',
                name: 'Shared',
                filaments: [{ id: 'n1', color: '#000000', td: 0.1 }],
                appearance: { ...makeAppearance('proof'), schemaVersion: 2 } as never,
            }),
            version: CURRENT_PROFILE_VERSION + 1,
            futureField: { kept: true },
        };
        const existing = makeProfile({
            id: 'existing',
            name: 'Shared',
            filaments: [{ id: 'e1', color: '#ffffff', td: 0.3 }],
        });
        const result = importProfiles([existing], parseProfileFile(JSON.stringify(newerFile))!);
        const [imported] = result.imported;
        assert.equal(imported.name, 'Shared (2)', 'the name clash renames the import');

        // Saving and exporting it unchanged keep the newer file, under its imported name.
        assert.equal(saveProfilesToStorage(result.profiles), true);
        const expected = { ...newerFile, name: imported.name };
        assert.deepEqual(JSON.parse(storage.getItem(PROFILES_KEY)!)[1], expected);
        const exported = buildProfileExportSnapshot(imported, imported.filaments, false);
        assert.deepEqual(JSON.parse(JSON.stringify(exported)), expected);

        // Editing it here saves this build's format.
        const edited = renameProfile(result.profiles, imported.id, 'Edited');
        assert.equal(saveProfilesToStorage(edited), true);
        assert.equal(
            JSON.parse(storage.getItem(PROFILES_KEY)!)[1].version,
            CURRENT_PROFILE_VERSION
        );
    }
);

test("an updated newer build's file is not mistaken for the one already imported", () => {
    const newerFile = (proofId: string) => ({
        ...makeProfile({
            id: 'from-newer-file',
            name: 'Newer',
            filaments: [{ id: 'n1', color: '#000000', td: 0.1 }],
            appearance: { ...makeAppearance(proofId), schemaVersion: 2 } as never,
        }),
        version: CURRENT_PROFILE_VERSION + 1,
    });
    const first = importProfiles([], [newerFile('first-proof')]);
    // The same file again matches what is saved.
    const again = importProfiles(first.profiles, [newerFile('first-proof')]);
    assert.equal(again.imported.length, 0);
    assert.equal(again.resolved[0], first.imported[0]);
    // Newer evidence this build cannot read is imported beside it, not skipped as a match.
    const updated = importProfiles(first.profiles, [newerFile('updated-proof')]);
    assert.equal(updated.imported.length, 1);
    assert.equal(updated.profiles.length, 2);
    const [copy] = updated.imported;
    const exported = buildProfileExportSnapshot(copy, copy.filaments, false);
    assert.match(JSON.stringify(exported), /updated-proof/);
});

testWithStorage(
    "a newer build's unchanged profile exports as stored and is not overwritten by a same-id import",
    (storage) => {
        const newerAppearance = makeProfile({
            id: 'newer-appearance',
            name: 'Newer appearance',
            filaments: [{ id: 'a1', color: '#000000', td: 0.1 }],
            appearance: { ...makeAppearance('proof'), schemaVersion: 2 } as never,
        });
        storage.setItem(PROFILES_KEY, JSON.stringify([newerAppearance]));
        const [loaded] = loadProfiles();
        assert.equal(loaded.appearance, undefined, 'this build cannot read the evidence');

        // Exporting it unchanged keeps the newer evidence in the backup.
        const exported = buildProfileExportSnapshot(loaded, loaded.filaments, false);
        assert.deepEqual(JSON.parse(JSON.stringify(exported)), newerAppearance);

        // An older file with the same id is imported as a copy beside it.
        const legacy = makeProfile({
            id: 'newer-appearance',
            name: 'Newer appearance',
            filaments: [{ id: 'a1', color: '#000000', td: 0.2 }],
        });
        const result = importProfiles([loaded], [legacy]);
        assert.equal(result.profiles.length, 2);
        assert.equal(result.profiles[0], loaded);
        assert.notEqual(result.profiles[1].id, 'newer-appearance');
    }
);

testWithStorage('saving keeps stored entries this build cannot read', (storage) => {
    const good = makeProfile({
        id: 'good',
        name: 'Good',
        filaments: [{ id: 'a', color: '#ffffff', td: 0.4 }],
    });
    const unreadable = [{ id: 'tpl_odd', version: 99, title: 'From a newer build' }, null, 'text'];
    const raw = JSON.stringify([unreadable[0], good, ...unreadable.slice(1)]);
    storage.setItem(PROFILES_KEY, raw);
    const stored = () => JSON.parse(storage.getItem(PROFILES_KEY)!);

    const loaded = loadProfiles();
    assert.equal(storage.getItem(PROFILES_KEY), raw, 'loading has nothing to repair');
    assert.deepEqual(
        loaded.map(({ id }) => id),
        ['good']
    );
    assert.ok(saveProfilesToStorage(renameProfile(loaded, 'good', 'Renamed')));
    assert.equal(stored()[0].name, 'Renamed');
    assert.deepEqual(stored().slice(1), unreadable);
    // Once each, however often it saves, and also when every profile is deleted.
    assert.ok(saveProfilesToStorage([]));
    assert.deepEqual(stored(), unreadable);
});

testWithStorage('a library this build cannot read is kept beside the one it saves', (storage) => {
    const library = { id: 'library:filaments', version: 99, shelves: ['From a newer build'] };
    storage.setItem(PROFILES_KEY, JSON.stringify([library]));
    const filament = { id: 'a', color: '#ffffff', td: 0.4 };
    assert.ok(saveFilamentLibrary([filament]));
    assert.ok(saveProfilesToStorage([]));
    storage.setItem(PROFILES_KEY, `${storage.getItem(PROFILES_KEY)} `);
    assert.deepEqual(loadFilamentLibrary(), [filament]);
    const stored = JSON.parse(storage.getItem(PROFILES_KEY)!);
    assert.deepEqual(JSON.parse(stored[0]), library);
    assert.equal(stored.length, 2);
});

testWithStorage('saving over a damaged profile list keeps its text', (storage) => {
    const damaged = '[{"id":"half","name":"Half writ';
    storage.setItem(PROFILES_KEY, damaged);
    assert.deepEqual(loadProfiles(), []);
    const profile = makeProfile({ id: 'new', name: 'New', filaments: [] });
    assert.ok(saveProfilesToStorage([profile]));
    assert.deepEqual(
        loadProfiles().map(({ id }) => id),
        ['new']
    );
    const stored = JSON.parse(storage.getItem(PROFILES_KEY)!);
    assert.equal(stored.at(-1), damaged);
});
