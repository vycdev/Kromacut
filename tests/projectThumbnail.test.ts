import assert from 'node:assert/strict';
import test from 'node:test';
import { browserProjects } from '../src/lib/browserShelf.ts';
import { THUMBNAIL_HEAD_BYTES } from '../src/lib/projectFile.ts';
import type { ProjectShelf } from '../src/lib/projectShelf.ts';
import { loadThumbnail } from '../src/lib/projectThumbnail.ts';
import { StreamingZipWriter } from '../src/lib/zipWriter.ts';

/** The start of a project file whose thumbnail holds `text`. */
async function projectWith(text: string): Promise<Blob> {
    const archive = new StreamingZipWriter();
    archive.addFile('thumbnail.png', new TextEncoder().encode(text), { store: true });
    archive.addFile('image.png', new Uint8Array(100), { store: true });
    return archive.finish();
}

/** Counts the reads of `shelf`, whose projects show their name and `version`. */
function countReads(shelf: ProjectShelf, version = { current: 1 }) {
    const reads: string[] = [];
    shelf.read = async (name, limit) => {
        assert.equal(limit, THUMBNAIL_HEAD_BYTES);
        reads.push(name);
        return projectWith(`${name} ${version.current}`);
    };
    return reads;
}

test('a browser copy is loaded for its thumbnail once, until it changes', async () => {
    const { shelf } = browserProjects;
    const version = { current: 1 };
    const reads = countReads(shelf, version);
    const show = async (name: string, modified: number, size = 5) =>
        (await loadThumbnail(shelf, { name, modified, size }))?.text();

    assert.equal(await show('Fox', 1), 'Fox 1');
    // The page lists its projects anew each time, so equal entries are other objects.
    assert.equal(await show('Fox', 1), 'Fox 1');
    assert.deepEqual(reads, ['Fox']);

    version.current = 2;
    assert.equal(await show('Fox', 2), 'Fox 2');
    version.current = 3;
    assert.equal(await show('Fox', 2, 6), 'Fox 3');
    assert.equal(await show('Owl', 2, 6), 'Owl 3');
    assert.deepEqual(reads, ['Fox', 'Fox', 'Fox', 'Owl']);

    // Only the last 50 stay in memory.
    for (let index = 0; index < 50; index++) await show(`Project ${index}`, 1);
    reads.length = 0;
    for (let index = 0; index < 50; index++) await show(`Project ${index}`, 1);
    assert.deepEqual(reads, []);
    await show('Owl', 2, 6);
    assert.deepEqual(reads, ['Owl']);
});

test('a folder is read for each thumbnail, as only the start of its files is', async () => {
    const shelf = { ...browserProjects.shelf };
    const reads = countReads(shelf);
    for (let visit = 0; visit < 2; visit++) {
        const thumbnail = await loadThumbnail(shelf, { name: 'Elk', modified: 1, size: 5 });
        assert.equal(await thumbnail?.text(), 'Elk 1');
    }
    assert.deepEqual(reads, ['Elk', 'Elk']);
});
