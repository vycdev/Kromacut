import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommunityFile, readCommunityFolder } from '../cli/communityFolder.ts';
import {
    formatCommunityProblems,
    serializeCommunityIndex,
    validateCommunityFolder,
    type CommunityFile,
} from '../src/lib/communityValidation.ts';
import {
    COMMUNITY_BASE_URL,
    communityFileUrl,
    communityPaletteFromFile,
    communityProfileFromFile,
    loadCommunityIndex,
    parseCommunityIndex,
    verifyCommunityFile,
} from '../src/lib/communityCatalog.ts';
import { importCustomPalettes } from '../src/lib/paletteManager.ts';

const FIXTURE_DIR = fileURLToPath(new URL('./fixtures/community/', import.meta.url));
const encoder = new TextEncoder();

// The gate every contribution pull request goes through.
test('every file in community/ is valid', () => {
    const { problems } = validateCommunityFolder(readCommunityFolder());
    assert.equal(
        problems.length,
        0,
        `Community files need fixing:\n\n${formatCommunityProblems(problems)}\n\nSee community/README.md.`
    );
});

test('community/index.json lists exactly the files in community/', () => {
    const { index } = validateCommunityFolder(readCommunityFolder());
    const committed = readCommunityFile('index.json');
    assert.ok(
        committed === serializeCommunityIndex(index),
        'community/index.json is out of date. Run `npm run community:index` and commit the result. (A maintainer can do this for you if you cannot run npm.)'
    );
});

test('the app reads the committed index without dropping entries', () => {
    const raw = JSON.parse(readCommunityFile('index.json'));
    const index = parseCommunityIndex(raw);
    assert.equal(index.profiles.length, raw.profiles.length);
    assert.equal(index.palettes.length, raw.palettes.length);
    assert.ok(index.profiles.some((entry) => entry.id === 'snapmaker/snapspeed-pla/u1-four-color'));
    assert.ok(index.palettes.some((entry) => entry.id === 'sup_bambu-pla-basic'));
    // Test data lives outside community/ and is never offered to users.
    assert.ok(!raw.profiles.some((entry: { id: string }) => entry.id.includes('example')));
});

function fixture(): CommunityFile[] {
    return readCommunityFolder(FIXTURE_DIR).filter((file) => file.path !== 'README.md');
}

function edit(
    files: CommunityFile[],
    path: string,
    change: (value: Record<string, unknown>) => void
) {
    return files.map((file) => {
        if (file.path !== path) return file;
        const value = JSON.parse(new TextDecoder().decode(file.bytes));
        change(value);
        return { path, bytes: encoder.encode(JSON.stringify(value, null, 2)) };
    });
}

const KFIL = 'profiles/example-brand/test-pla/example-measured.kfil';
const META = 'profiles/example-brand/test-pla/example-measured.meta.json';

function messages(files: CommunityFile[]) {
    return validateCommunityFolder(files).problems.map((p) => `${p.path}: ${p.message}`);
}

function assertProblem(files: CommunityFile[], pattern: RegExp) {
    const found = messages(files);
    assert.ok(
        found.some((message) => pattern.test(message)),
        `Expected a problem matching ${pattern}, got:\n${found.join('\n') || '(none)'}`
    );
}

test('the example fixture passes and produces a complete index entry', () => {
    const { problems, index } = validateCommunityFolder(fixture());
    assert.deepEqual(problems, []);
    const [entry] = index.profiles;
    assert.equal(entry.id, 'example-brand/test-pla/example-measured');
    assert.equal(entry.meta.printer, 'Example Printer');
    assert.equal(entry.meta.filaments[0].batch, 'TEST-0001');
    assert.deepEqual(entry.evidence, {
        calibratedFilaments: 2,
        stackMatrices: 0,
        paletteProofs: 0,
    });
    assert.deepEqual(
        entry.filaments.map((filament) => filament.name),
        ['White', 'Yellow']
    );
});

test('bad submissions get a message that says what to fix', () => {
    const files = fixture();
    assertProblem(
        files.filter((file) => file.path !== META),
        /Add the measurement details in example-measured\.meta\.json/
    );
    assertProblem(
        files.map((file) =>
            file.path === KFIL ? { path: KFIL, bytes: encoder.encode('{"name": ') } : file
        ),
        /not valid JSON/
    );
    assertProblem(
        edit(files, META, (meta) => delete meta.printer),
        /Add "printer"/
    );
    assertProblem(
        edit(files, META, (meta) => delete meta.lighting),
        /Add "lighting"/
    );
    assertProblem(
        edit(files, META, (meta) => (meta.nozzleMm = 4)),
        /"nozzleMm" is 4 mm; expected 0\.1–1\.2 mm/
    );
    assertProblem(
        edit(files, META, (meta) => (meta.layerHeightMm = 0.12)),
        /calibrated at 0\.08 mm layers, but "layerHeightMm" is 0\.12/
    );
    assertProblem(
        edit(files, META, (meta) => (meta.calibrationPrints = ['hiding-distance', 'stack-matrix'])),
        /lists "stack-matrix", but the profile has no completed Stack Matrix/
    );
    assertProblem(
        edit(files, META, (meta) => (meta.brand = 'Other Brand')),
        /brand folder is "example-brand"/
    );
    assertProblem(
        edit(files, META, (meta) => (meta.contributor = '@me')),
        /GitHub username/
    );
    assertProblem(
        edit(files, META, (meta) => (meta.layerHeight = 0.08)),
        /Unknown field "layerHeight"/
    );
    assertProblem(
        edit(files, META, (meta) => (meta.filaments = [{ id: 'example-white', color: 'White' }])),
        /Add filament "Yellow" \(id "example-yellow"\)/
    );
    assertProblem(
        edit(files, KFIL, (profile) => {
            (profile.filaments as { td: number; calibration?: unknown }[])[1].td = 4.2;
        }),
        /hiding distance of 4\.2 mm|conventional backlit TD/
    );
    assertProblem(
        edit(files, KFIL, (profile) => {
            const filaments = profile.filaments as Record<string, unknown>[];
            for (const filament of filaments) delete filament.calibration;
        }),
        /needs calibrated filaments or a completed Stack Matrix/
    );
    assertProblem(
        files.map((file) => ({ ...file, path: file.path.replace('test-pla', 'Test_PLA') })),
        /lower-case words joined with hyphens/
    );
    assertProblem(
        [...files, { path: 'profiles/example.kfil', bytes: files[0].bytes }],
        /not in a place the catalog reads/
    );
    assertProblem(
        [
            ...files,
            {
                path: 'profiles/example-brand/test-pla/orphan.meta.json',
                bytes: encoder.encode('{}'),
            },
        ],
        /no matching \.kfil or \.kpal/
    );
});

test('symbolic links are reported and never followed', () => {
    const root = mkdtempSync(join(tmpdir(), 'kromacut-community-'));
    try {
        const outside = join(root, 'outside.kfil');
        writeFileSync(outside, 'SECRET-OUTSIDE-THE-FOLDER');
        const dir = join(root, 'community');
        cpSync(FIXTURE_DIR, dir, { recursive: true });
        symlinkSync(outside, join(dir, 'profiles/example-brand/test-pla/linked.kfil'));
        symlinkSync(root, join(dir, 'profiles/example-brand/linked-folder'));
        const files = readCommunityFolder(dir);
        const links = files.filter((file) => file.link).map((file) => file.path);
        assert.deepEqual(links.sort(), [
            'profiles/example-brand/linked-folder',
            'profiles/example-brand/test-pla/linked.kfil',
        ]);
        assert.ok(files.every((file) => !new TextDecoder().decode(file.bytes).includes('SECRET')));
        const { problems, index } = validateCommunityFolder(files);
        assert.deepEqual(
            problems.map((problem) => problem.message),
            [
                'Symbolic links are not allowed. Add the file itself.',
                'Symbolic links are not allowed. Add the file itself.',
            ]
        );
        assert.equal(index.profiles.length, 1);
        for (const path of links) {
            assert.throws(() => readCommunityFile(path, dir), /symbolic links are not allowed/);
        }
        assert.throws(
            () => readCommunityFile('profiles/example-brand/linked-folder/outside.kfil', dir),
            /symbolic links are not allowed/
        );
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('duplicates are rejected', () => {
    const files = fixture();
    const copy = files.map((file) => ({
        ...file,
        path: file.path.replace('example-measured', 'example-copy'),
    }));
    assertProblem(
        [...files, ...copy],
        /This file is identical to profiles\/example-brand\/test-pla\/example-/
    );
    const renamed = edit(
        copy,
        copy[0].path.endsWith('.kfil') ? copy[0].path : copy[1].path,
        (profile) => {
            profile.name = 'Another name';
        }
    );
    assertProblem([...files, ...renamed], /These filaments and measurements are already in/);
    // An invalid submission never reaches the index.
    const { index } = validateCommunityFolder([...files, ...copy]);
    assert.equal(index.profiles.length, 1);
});

test('palettes are validated like profiles', () => {
    const real = readCommunityFolder().filter((file) =>
        file.path.startsWith('palettes/bambu-lab/')
    );
    assert.deepEqual(messages(real), []);
    const kpal = 'palettes/bambu-lab/pla-basic.kpal';
    assertProblem(
        edit(real, kpal, (palette) => (palette.id = 'bambu')),
        /Set "id" to "sup_bambu-lab-pla-basic"/
    );
    assertProblem(
        edit(real, kpal, (palette) => (palette.colors as string[]).push('red')),
        /use #RRGGBB/
    );
    assertProblem(
        edit(real, kpal, (palette) => delete palette.colorNames),
        /Add "colorNames"/
    );
    assertProblem(
        edit(real, kpal, (palette) => (palette.name = 'Bambu')),
        /Name the palette "Bambu Lab PLA Basic"/
    );
    assertProblem(
        edit(real, 'palettes/bambu-lab/pla-basic.meta.json', (meta) => delete meta.source),
        /Add "source"/
    );
    // A day that doesn't exist gets the same message as any other wrong date.
    for (const checkedOn of ['2026-13-01', '2026-02-30', '2026-1-1']) {
        assertProblem(
            edit(real, 'palettes/bambu-lab/pla-basic.meta.json', (meta) => {
                (meta.source as Record<string, unknown>).checkedOn = checkedOn;
            }),
            /"source.checkedOn" must be the date/
        );
    }
});

test('downloads are checked against the index and saved as ordinary copies', async () => {
    const { index } = validateCommunityFolder(readCommunityFolder());
    const paletteEntry = index.palettes.find((entry) => entry.id === 'sup_bambu-pla-basic')!;
    const bytes = encoder.encode(readCommunityFile(paletteEntry.path));
    assert.equal(
        communityFileUrl(paletteEntry),
        `${COMMUNITY_BASE_URL}palettes/bambu-lab/pla-basic.kpal`
    );
    const text = await verifyCommunityFile(paletteEntry, bytes);
    const tampered = new Uint8Array(bytes);
    tampered[10] ^= 1;
    await assert.rejects(verifyCommunityFile(paletteEntry, tampered), /changed/);

    // Supplier palettes keep their id (saved projects refer to it) and carry matcher info.
    const palette = communityPaletteFromFile(text, paletteEntry);
    assert.equal(palette.id, 'sup_bambu-pla-basic');
    assert.deepEqual(palette.supplier, { brand: 'Bambu Lab', line: 'PLA Basic', material: 'PLA' });
    assert.equal(palette.colors.length, 30);
    // Reloading or re-importing keeps both.
    const reimported = importCustomPalettes([], [JSON.parse(JSON.stringify(palette))]).imported[0];
    assert.equal(reimported.id, 'sup_bambu-pla-basic');
    assert.deepEqual(reimported.supplier, palette.supplier);

    const profileEntry = index.profiles.find(
        (entry) => entry.id === 'snapmaker/snapspeed-pla/u1-four-color'
    )!;
    const profileText = await verifyCommunityFile(
        profileEntry,
        encoder.encode(readCommunityFile(profileEntry.path))
    );
    const first = communityProfileFromFile(profileText);
    const second = communityProfileFromFile(profileText);
    assert.notEqual(
        first.id,
        second.id,
        'each download gets its own id, never overwriting an edited copy'
    );
    assert.equal(first.appearance?.stackMatrices?.length, 4);
    assert.equal(first.filaments.length, 4);
});

test('entries from a newer app are skipped, not fatal', () => {
    const raw = JSON.parse(readCommunityFile('index.json'));
    raw.profiles[0].profileVersion = 99;
    raw.palettes[0].path = '../../etc/passwd';
    const index = parseCommunityIndex(raw);
    assert.equal(index.profiles.length, raw.profiles.length - 1);
    assert.equal(index.palettes.length, raw.palettes.length - 1);
    assert.throws(() => parseCommunityIndex({ schemaVersion: 2, profiles: [], palettes: [] }));
    // The dialog draws and searches each filament, so one without a name or color would crash it.
    raw.profiles[0].profileVersion = 3;
    raw.profiles[0].filaments[0] = { name: 'No color' };
    assert.equal(parseCommunityIndex(raw).profiles.length, raw.profiles.length - 1);
});

test('a community list that never answers fails, and the next try asks again', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const index = readCommunityFile('index.json');
    let requests = 0;
    t.mock.method(globalThis, 'fetch', (_url: string, init?: RequestInit) => {
        requests++;
        if (requests > 1) return Promise.resolve(new Response(index));
        return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        });
    });
    let outcome = 'waiting';
    const stalled = loadCommunityIndex().then(
        () => (outcome = 'loaded'),
        () => (outcome = 'failed')
    );
    t.mock.timers.tick(60_000);
    await Promise.race([stalled, new Promise((resolve) => setImmediate(resolve))]);
    assert.equal(outcome, 'failed');
    assert.ok((await loadCommunityIndex()).profiles.length > 0);
    assert.equal(requests, 2);
});
