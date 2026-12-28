import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
    browserProjects,
    dropPictures,
    keepPictures,
    keptPicture,
} from '../src/lib/browserShelf.ts';
import { encodeProject } from '../src/lib/projectFile.ts';
import type { ShelfEntry } from '../src/lib/projectShelf.ts';
import { loadThumbnail } from '../src/lib/projectThumbnail.ts';
import { createBuildSettings } from '../src/lib/buildSettings.ts';
import { DEFAULT_PRINT_SETTINGS } from '../src/lib/printSettingsStorage.ts';
import { installMemoryIndexedDb } from './helpers/memoryIndexedDb.ts';

const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGP4zwAE/wEHAAH/4iOeWQAAAABJRU5ErkJggg==',
    'base64'
);
const MB = 1024 * 1024;
const memory = installMemoryIndexedDb();
const { shelf } = browserProjects;

const isPicture = (key: unknown) => Array.isArray(key);
const wholeReads = () => memory.reads.filter((key) => !isPicture(key));
const pictures = () =>
    memory.stores.files
        .filter(({ key }) => isPicture(key))
        .map(({ key }) => (key as string[])[1])
        .sort();
/** Pictures are stored after the change that brought them. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

const project = (thumbnail?: Blob) =>
    encodeProject({
        state: {
            name: 'Fox',
            build: createBuildSettings(),
            print: DEFAULT_PRINT_SETTINGS,
        } as unknown as Parameters<typeof encodeProject>[0]['state'],
        image: new Blob([PNG], { type: 'image/png' }),
        ...(thumbnail ? { thumbnail } : {}),
    });
const withPicture = await project(new Blob([PNG], { type: 'image/png' }));

const pngOf = async (blob: Blob | null) => blob && Buffer.from(await blob.arrayBuffer());

beforeEach(async () => {
    for (const entry of await shelf.list()) await shelf.remove(entry);
    await dropPictures();
    memory.quota = Infinity;
    memory.reads.length = 0;
});

test('browser copies show their pictures without being read whole', async () => {
    const fox = await shelf.write('Fox.kproj', withPicture, null);
    await settled();
    assert.deepEqual(await pngOf(await loadThumbnail(shelf, fox)), PNG);
    assert.deepEqual(wholeReads(), []);

    // A renamed copy takes its picture along.
    const owl = await shelf.rename(fox, 'Owl.kproj');
    memory.reads.length = 0;
    assert.deepEqual(await pngOf(await loadThumbnail(shelf, owl)), PNG);
    assert.deepEqual(wholeReads(), []);
    assert.deepEqual(pictures(), ['Owl.kproj']);

    // A saved copy replaces its picture, and a deleted one takes it along.
    const saved = await shelf.write('Owl.kproj', withPicture, owl);
    await settled();
    assert.equal(await keptPicture(owl), null);
    assert.ok(await keptPicture(saved));
    await shelf.remove(saved);
    assert.deepEqual(memory.stores.files, []);
});

test('a copy without a kept picture, or with a damaged one, is read whole once', async () => {
    const fox = await shelf.write('Fox.kproj', withPicture, null);
    await settled();
    const damage: ((bytes: Uint8Array) => ArrayBuffer | string | null)[] = [
        () => null, // As an earlier version leaves it.
        () => 'not a picture',
        () => new ArrayBuffer(0),
        (bytes) => bytes.slice(0, 40).buffer as ArrayBuffer,
        (bytes) => bytes.map((byte, at) => (at === 45 ? byte ^ 1 : byte)).buffer as ArrayBuffer,
    ];
    for (const damaged of damage) {
        const row = memory.stores.files.find(({ key }) => isPicture(key))!;
        row.value = damaged(new Uint8Array(PNG));
        if (row.value === null) await dropPictures();
        memory.reads.length = 0;
        for (let visit = 0; visit < 2; visit++) {
            assert.deepEqual(await pngOf(await loadThumbnail(shelf, fox)), PNG);
            await settled();
        }
        assert.deepEqual(wholeReads(), ['Fox.kproj']);
        assert.deepEqual(pictures(), ['Fox.kproj']);
    }
});

test('a picture that arrives late never belongs to another version of the copy', async () => {
    const seen = await shelf.write('Fox.kproj', withPicture, null);
    await settled();
    const replaced = await shelf.write('Fox.kproj', withPicture, seen);
    await settled();
    const picture = new Blob([PNG]);
    await keepPictures([{ entry: seen, picture, isCopy: true }]);
    assert.equal(await keptPicture(seen), null);
    assert.ok(await keptPicture(replaced));
    await shelf.remove(replaced);
    await keepPictures([{ entry: replaced, picture, isCopy: true }]);
    assert.deepEqual(memory.stores.files, []);
});

test('kept pictures stay within their limit, newest projects first', async () => {
    const entries = Array.from(
        { length: 200 },
        (_, day): ShelfEntry => ({ name: `${day}.kproj`, modified: day, size: 1 })
    );
    const picture = new Blob([new Uint8Array(MB)]);
    const add = (added: ShelfEntry[], listed?: ShelfEntry[]) =>
        keepPictures(
            added.map((entry) => ({ entry, picture, isCopy: false })),
            listed
        );
    await add(entries.slice(50, 150));
    await add(entries.slice(150), entries);
    const newest = entries
        .slice(-128)
        .map(({ name }) => name)
        .sort();
    assert.deepEqual(pictures(), newest);
    // An older project's picture does not push out a newer one's.
    await add(entries.slice(0, 1), entries);
    assert.deepEqual(pictures(), newest);
    // Those of projects that are gone or changed make room.
    const listed = [entries[0], { ...entries[198], modified: 500 }, entries[199]];
    await add(entries.slice(0, 1), listed);
    assert.deepEqual(pictures(), ['0.kproj', '199.kproj']);
});

test('pictures make room for a project when storage is full', async () => {
    const keep = await shelf.write('Keep.kproj', new Blob([new Uint8Array(1000)]), null);
    const other: ShelfEntry = { name: 'Other.kproj', modified: 1, size: 1 };
    await keepPictures([{ entry: other, picture: new Blob([new Uint8Array(600)]), isCopy: false }]);
    memory.quota = 2000;
    await shelf.write('Fox.kproj', new Blob([new Uint8Array(900)]), null);
    assert.deepEqual(pictures(), []);
    // Without pictures to give up it fails as before, and the other copies stay.
    await assert.rejects(shelf.write('Big.kproj', new Blob([new Uint8Array(1500)]), null), {
        name: 'QuotaExceededError',
    });
    assert.deepEqual((await shelf.list()).map(({ name }) => name).sort(), [
        'Fox.kproj',
        'Keep.kproj',
    ]);
    assert.equal((await shelf.read(keep.name)).size, 1000);
});
