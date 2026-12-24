import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { toHex6 } from '../src/lib/colorUtils.ts';
import { importSummaryMessage } from '../src/lib/importSummary.ts';
import { messageCode } from '../src/lib/messageCode.ts';
import { kromacutDataFileKind } from '../src/lib/imageFile.ts';
import { importCustomPalettes, MAX_IMPORTED_PALETTE_COLORS } from '../src/lib/paletteManager.ts';
import {
    buildProfileExportSnapshot,
    importProfiles,
    MAX_IMPORTED_PROFILE_FILAMENTS,
    type AutoPaintProfile,
} from '../src/lib/profileManager.ts';
import { decodeProject } from '../src/lib/projectFile.ts';
import type { CustomPalette } from '../src/types/index.ts';

// A 1×1 PNG, enough for a project to open.
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ3YAAAAASUVORK5CYII=',
    'base64'
);

const profile = (filaments: unknown[], extra: Record<string, unknown> = {}) =>
    ({ name: 'File', version: 3, filaments, ...extra }) as unknown as AutoPaintProfile;
const filament = (id: string, color = '#FF0000', td = 0.5) => ({ id, color, td });

test('toHex6 refuses broken hsl() numbers instead of returning NaN hex', () => {
    assert.equal(toHex6('hsl(-- 50% 50%)'), null);
    assert.equal(toHex6('hsl(1.2.3 50% 50%)'), null);
    assert.equal(toHex6('hsl(0 100% 50%)'), '#FF0000');
    // Saturation and lightness clamp like CSS.
    assert.equal(toHex6('hsl(0 150% 50%)'), '#FF0000');
});

test('profile import leaves out filaments with unreadable colors or absurd hiding distances', () => {
    const result = importProfiles(
        [],
        [
            profile([
                filament('ok'),
                filament('fruit', 'banana'),
                filament('short', '#12'),
                filament('huge', '#00FF00', 1e308),
            ]),
        ]
    );
    assert.equal(result.imported.length, 1);
    assert.deepEqual(
        result.imported[0].filaments.map((f) => f.id),
        ['ok']
    );
});

test('an hsl() filament color is imported as the hex color planning reads', () => {
    const result = importProfiles(
        [],
        [
            profile([
                filament('a', 'hsl(0 100% 50%)'),
                filament('b', 'hsl(210, 50%, 40%)'),
                // Hex stays as written.
                filament('c', '#Fc0'),
                filament('d', '#AABBcc'),
            ]),
        ]
    );
    assert.deepEqual(
        result.imported[0].filaments.map((f) => f.color),
        ['#FF0000', '#336699', '#Fc0', '#AABBcc']
    );
});

test('a profile with no usable filaments is skipped, not imported empty', () => {
    const result = importProfiles(
        [],
        [profile([filament('a', 'banana'), { id: 'b', color: '#fff', td: '0.5' }])]
    );
    assert.equal(result.imported.length, 0);
    assert.deepEqual(result.skipped, []);
    assert.deepEqual(result.rejected, ['File (no usable filaments)']);

    // A profile saved without filaments still round-trips.
    const empty = importProfiles([], [profile([])]);
    assert.equal(empty.imported.length, 1);
});

test('a profile with more filaments than projects keep is skipped', () => {
    const many = Array.from({ length: MAX_IMPORTED_PROFILE_FILAMENTS + 1 }, (_, i) =>
        filament(`f${i}`)
    );
    const result = importProfiles([], [profile(many)]);
    assert.equal(result.imported.length, 0);
    assert.deepEqual(result.rejected, ['File (too many filaments)']);
    assert.equal(
        importProfiles([], [profile(many.slice(0, MAX_IMPORTED_PROFILE_FILAMENTS))]).imported
            .length,
        1
    );
});

test('a palette larger than projects keep is skipped', () => {
    const colors = Array.from({ length: MAX_IMPORTED_PALETTE_COLORS + 1 }, () => '#123456');
    const result = importCustomPalettes([], [{ name: 'Huge', colors } as unknown as CustomPalette]);
    assert.equal(result.imported.length, 0);
    assert.deepEqual(result.rejected, ['Huge (too many colors)']);
    // The summary says they were not imported, not that they were duplicates.
    assert.deepEqual(importSummaryMessage(result, messageCode('messages:palettes.none')), {
        list: [messageCode('messages:import.rejected', { count: 1 })],
        separator: ', ',
    });
});

test("a newer build's palette keeps the fields this build cannot read", () => {
    const result = importCustomPalettes(
        [],
        [
            {
                id: 'p1',
                name: 'Later',
                version: 3,
                colors: ['#112233', '#445566'],
                colorTd: [0.4, 0.6],
            } as unknown as CustomPalette,
        ]
    );
    const saved = result.imported[0] as CustomPalette & { colorTd?: number[] };
    assert.equal(saved.version, 3);
    assert.deepEqual(saved.colorTd, [0.4, 0.6]);
    assert.deepEqual(saved.colors, ['#112233', '#445566']);
});

async function project(files: Record<string, string | Buffer>): Promise<Blob> {
    const archive = new JSZip();
    for (const [name, content] of Object.entries(files)) archive.file(name, content);
    return archive.generateAsync({ type: 'blob' });
}

const manifest = (version: unknown) =>
    JSON.stringify({ format: 'kromacut-project', version, state: { name: 'P' } });

test('a damaged project manifest reports invalid, and only a later version reports version', async () => {
    await assert.rejects(decodeProject(await project({ 'project.json': '{not json' })), {
        message: 'invalid',
    });
    await assert.rejects(decodeProject(await project({ 'project.json': manifest(0) })), {
        message: 'invalid',
    });
    await assert.rejects(decodeProject(await project({ 'project.json': manifest('2') })), {
        message: 'invalid',
    });
    await assert.rejects(decodeProject(await project({ 'project.json': manifest(2) })), {
        message: 'version',
    });
});

test('an undo history this build cannot read opens the project and reports the steps', async () => {
    const newer = await decodeProject(
        await project({
            'project.json': manifest(1),
            'image.png': PNG,
            'history.json': JSON.stringify({
                format: 'kromacut-history',
                version: 99,
                past: [{}, {}],
                future: [{}],
            }),
        })
    );
    assert.equal(newer.history?.unreadable, 3);
    assert.deepEqual(newer.history?.past, []);

    const damaged = await decodeProject(
        await project({ 'project.json': manifest(1), 'image.png': PNG, 'history.json': '{' })
    );
    assert.equal(damaged.history?.unreadable, 1);
});

test('Kromacut data files are told apart from images by extension', () => {
    assert.equal(kromacutDataFileKind('poster.KPROJ'), 'project');
    assert.equal(kromacutDataFileKind('pla.kfil'), 'profile');
    assert.equal(kromacutDataFileKind('old.kapp'), 'profile');
    assert.equal(kromacutDataFileKind('swatches.kpal'), 'palette');
    assert.equal(kromacutDataFileKind('photo.png'), null);
    assert.equal(kromacutDataFileKind('kproj'), null);
});

test("a newer build's profile keeps unknown fields only for the filaments it accepted", () => {
    const result = importProfiles(
        [],
        [
            profile([{ ...filament('ok'), later: 1 }, filament('fruit', 'banana')], {
                version: 99,
                laterField: true,
            }),
        ]
    );
    const imported = result.imported[0];
    const exported = buildProfileExportSnapshot(imported, imported.filaments, false) as unknown as {
        laterField?: boolean;
        filaments: Array<{ id: string; later?: number }>;
    };
    assert.equal(exported.laterField, true);
    assert.deepEqual(
        exported.filaments.map((f) => [f.id, f.later]),
        [['ok', 1]]
    );
});

test('the same newer profile imported again is a duplicate, not a renamed copy', () => {
    const file = () =>
        profile([filament('ok'), filament('fruit', 'banana')], { version: 99, laterField: true });
    const first = importProfiles([], [file()]);
    const again = importProfiles(first.profiles, [{ ...file(), id: 'other-id' }]);
    assert.equal(again.imported.length, 0);
    assert.equal(again.profiles.length, 1);
});

test('a newer palette is not merged into a saved one that lacks its newer fields', () => {
    const saved = importCustomPalettes(
        [],
        [{ id: 'old', name: 'Same', version: 2, colors: ['#112233'] } as unknown as CustomPalette]
    ).palettes;
    const result = importCustomPalettes(saved, [
        {
            id: 'new',
            name: 'Same',
            version: 3,
            colors: ['#112233'],
            colorTd: [0.4],
        } as unknown as CustomPalette,
    ]);
    assert.equal(result.imported.length, 1);
    assert.deepEqual((result.imported[0] as CustomPalette & { colorTd?: number[] }).colorTd, [0.4]);
    // The same newer palette again is a duplicate.
    const again = importCustomPalettes(result.palettes, [
        {
            id: 'again',
            name: 'Same',
            version: 3,
            colors: ['#112233'],
            colorTd: [0.4],
        } as unknown as CustomPalette,
    ]);
    assert.equal(again.imported.length, 0);
});
