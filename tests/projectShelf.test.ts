import assert from 'node:assert/strict';
import test from 'node:test';
import {
    duplicateOnShelf,
    folderHandleShelf,
    freeFileName,
    openedProjectName,
    renameOnShelf,
    saveToShelf,
    shelfEntryFor,
    shelfError,
    ShelfError,
    type FolderHandle,
    type ShelfEntry,
} from '../src/lib/projectShelf.ts';
import { projectProblem } from '../src/lib/projectProblem.ts';

const notFound = () => new DOMException('gone', 'NotFoundError');

/** A folder handle over a map, with the parts of the File System Access API the shelf uses. */
function memoryFolder({ move = true } = {}) {
    const files = new Map<string, File>();
    const state = { gone: false, writable: true, clock: 1000, duringWrite: () => {} };
    const add = (name: string, text: string) =>
        files.set(name, new File([text], name, { lastModified: ++state.clock }));
    const fileHandle = (name: string) => ({
        kind: 'file',
        name,
        getFile: () =>
            files.has(name) ? Promise.resolve(files.get(name)!) : Promise.reject(notFound()),
        createWritable: () => {
            if (!state.writable) {
                return Promise.reject(new DOMException('no', 'NoModificationAllowedError'));
            }
            let text = '';
            return Promise.resolve({
                write: async (blob: Blob) => {
                    text = await blob.text();
                    state.duringWrite();
                },
                close: () => Promise.resolve(void add(name, text)),
                abort: () => Promise.resolve(),
            });
        },
        ...(move
            ? {
                  move: (to: string) => {
                      const file = files.get(name)!;
                      files.delete(name);
                      files.set(to, new File([file], to, { lastModified: file.lastModified }));
                      return Promise.resolve();
                  },
              }
            : {}),
    });
    const handle = {
        kind: 'directory',
        name: 'Projects',
        async *values() {
            await Promise.resolve();
            if (state.gone) throw notFound();
            for (const name of [...files.keys()]) yield fileHandle(name);
        },
        getFileHandle: (name: string, options?: { create?: boolean }) => {
            if (state.gone) return Promise.reject(notFound());
            if (!files.has(name)) {
                if (!options?.create) return Promise.reject(notFound());
                add(name, '');
            }
            return Promise.resolve(fileHandle(name));
        },
        removeEntry: (name: string) =>
            files.delete(name) ? Promise.resolve() : Promise.reject(notFound()),
    };
    const texts = async () =>
        Object.fromEntries(
            await Promise.all([...files].map(async ([name, file]) => [name, await file.text()]))
        ) as Record<string, string>;
    return {
        shelf: folderHandleShelf(handle as unknown as FolderHandle),
        files,
        add,
        state,
        texts,
    };
}

const blob = (text: string) => new Blob([text]);
const rejectsWith = (problem: string) => (error: unknown) =>
    error instanceof ShelfError && error.problem === problem;

test('a new project gets a free name and never replaces another file', async () => {
    const { shelf, add, texts } = memoryFolder();
    add('Fox.kproj', 'someone else');
    // The same file on macOS and Windows.
    add('OWL.kproj', 'owl');
    const fox = await saveToShelf(shelf, {
        blob: blob('new'),
        projectName: 'Fox',
        untitled: 'Untitled',
        file: null,
    });
    assert.equal(fox.entry.name, 'Fox (2).kproj');
    // The project takes the numbered name, so both show the same.
    assert.equal(fox.projectName, 'Fox (2)');
    const owl = await saveToShelf(shelf, {
        blob: blob('new owl'),
        projectName: 'owl',
        untitled: 'Untitled',
        file: null,
    });
    assert.equal(owl.entry.name, 'owl (2).kproj');
    assert.deepEqual(await texts(), {
        'Fox.kproj': 'someone else',
        'OWL.kproj': 'owl',
        'Fox (2).kproj': 'new',
        'owl (2).kproj': 'new owl',
    });
});

test('an unnamed project saves as Untitled and stays unnamed', async () => {
    const { shelf } = memoryFolder();
    const save = { blob: blob('a'), projectName: '', untitled: 'Untitled', file: null };
    const first = await saveToShelf(shelf, save);
    assert.deepEqual([first.entry.name, first.projectName], ['Untitled.kproj', '']);
    const second = await saveToShelf(shelf, save);
    assert.deepEqual([second.entry.name, second.projectName], ['Untitled (2).kproj', '']);
});

for (const move of [true, false]) {
    test(`saving again replaces the project's own file, and a new name renames it (move: ${move})`, async () => {
        const { shelf, texts, add } = memoryFolder({ move });
        add('Owl.kproj', 'owl');
        let file = await saveToShelf(shelf, {
            blob: blob('1'),
            projectName: 'Fox',
            untitled: 'Untitled',
            file: null,
        });
        file = await saveToShelf(shelf, {
            blob: blob('2'),
            projectName: 'Fox',
            untitled: 'Untitled',
            file,
        });
        assert.deepEqual(await texts(), { 'Owl.kproj': 'owl', 'Fox.kproj': '2' });
        file = await saveToShelf(shelf, {
            blob: blob('3'),
            projectName: 'Owl',
            untitled: 'Untitled',
            file,
        });
        assert.equal(file.entry.name, 'Owl (2).kproj');
        assert.deepEqual(await texts(), { 'Owl.kproj': 'owl', 'Owl (2).kproj': '3' });
    });
}

test('a file something else changed is kept until the user chooses', async () => {
    const { shelf, add, texts } = memoryFolder();
    const save = { projectName: 'Fox', untitled: 'Untitled' };
    const file = await saveToShelf(shelf, { ...save, blob: blob('mine'), file: null });
    add('Fox.kproj', 'theirs');
    await assert.rejects(
        saveToShelf(shelf, { ...save, blob: blob('mine 2'), file }),
        rejectsWith('changed')
    );
    assert.deepEqual(await texts(), { 'Fox.kproj': 'theirs' });
    const copy = await saveToShelf(shelf, {
        ...save,
        blob: blob('mine 2'),
        file: null,
    });
    assert.equal(copy.entry.name, 'Fox (2).kproj');
    // Replacing covers only the version that was seen.
    const theirs = { ...file, entry: (await shelf.list())[0] };
    add('Fox.kproj', 'newer');
    await assert.rejects(
        saveToShelf(shelf, { ...save, blob: blob('mine 3'), file: theirs }),
        rejectsWith('changed')
    );
    const newer = { ...file, entry: (await shelf.list())[0] };
    await saveToShelf(shelf, { ...save, blob: blob('mine 3'), file: newer });
    assert.deepEqual(await texts(), { 'Fox.kproj': 'mine 3', 'Fox (2).kproj': 'mine 2' });
});

test('a project whose file was deleted saves as a new file', async () => {
    const { shelf, files, texts } = memoryFolder();
    const save = { projectName: 'Fox', untitled: 'Untitled' };
    const file = await saveToShelf(shelf, { ...save, blob: blob('1'), file: null });
    files.clear();
    await saveToShelf(shelf, { ...save, blob: blob('2'), file });
    assert.deepEqual(await texts(), { 'Fox.kproj': '2' });
});

test('a missing or read-only folder says so and leaves nothing behind', async () => {
    const { shelf, state, texts } = memoryFolder();
    const save = {
        blob: blob('1'),
        projectName: 'Fox',
        untitled: 'Untitled',
        file: null,
    };
    state.writable = false;
    await assert.rejects(saveToShelf(shelf, save), rejectsWith('readOnly'));
    assert.deepEqual(await texts(), {});
    state.gone = true;
    await assert.rejects(saveToShelf(shelf, save), rejectsWith('missing'));
    await assert.rejects(shelf.read('Fox.kproj'), rejectsWith('missing'));
});

test('writes and renames check the file they replace', async () => {
    const { shelf, add } = memoryFolder();
    add('Fox.kproj', 'fox');
    add('Owl.kproj', 'owl');
    add('notes.txt', 'x');
    add('.hidden.kproj', 'x');
    const entries = await shelf.list();
    assert.deepEqual(entries.map(({ name }) => name).sort(), ['Fox.kproj', 'Owl.kproj']);
    await assert.rejects(shelf.write('Fox.kproj', blob('x'), null), rejectsWith('exists'));
    await assert.rejects(shelf.write('Gone.kproj', blob('x'), entries[0]), rejectsWith('notFound'));
    const fox = entries.find(({ name }) => name === 'Fox.kproj')!;
    await assert.rejects(shelf.rename({ ...fox, size: 1 }, 'Den.kproj'), rejectsWith('changed'));
    await assert.rejects(shelf.rename(fox, 'Owl.kproj'), rejectsWith('exists'));
    assert.equal(await (await shelf.read('Owl.kproj')).text(), 'owl');
    // Changing only the case is the same file.
    assert.equal((await shelf.rename(fox, 'fox.kproj')).name, 'fox.kproj');
});

test('a file another program writes during a save is not replaced', async () => {
    const { shelf, add, state, texts } = memoryFolder();
    add('Fox.kproj', 'fox');
    const [fox] = await shelf.list();
    state.duringWrite = () => add('Fox.kproj', 'theirs');
    await assert.rejects(shelf.write('Fox.kproj', blob('mine'), fox), rejectsWith('changed'));
    state.duringWrite = () => add('Owl.kproj', 'theirs');
    await assert.rejects(shelf.write('Owl.kproj', blob('mine'), null), rejectsWith('exists'));
    assert.deepEqual(await texts(), { 'Fox.kproj': 'theirs', 'Owl.kproj': 'theirs' });
});

test('a rename that failed is tried again by the next save', async () => {
    const { shelf, files, add } = memoryFolder({ move: false });
    const save = { blob: blob('fox'), projectName: 'Fox', untitled: 'Untitled' };
    const saved = await saveToShelf(shelf, { ...save, file: null });
    const busy = { ...shelf, rename: () => Promise.reject(new ShelfError('exists')) };
    const kept = await saveToShelf(busy, { ...save, projectName: 'Den', file: saved });
    assert.equal(kept.entry.name, 'Fox.kproj');
    await saveToShelf(shelf, { ...save, projectName: 'Den', file: kept });
    assert.deepEqual([...files.keys()], ['Den.kproj']);
    // Where names differ by case, copying can change it too.
    add('Owl.kproj', 'owl');
    const owl = (await shelf.list()).find(({ name }) => name === 'Owl.kproj')!;
    assert.equal((await shelf.rename(owl, 'owl.kproj')).name, 'owl.kproj');
});

test('a file written while it is renamed by copying stays', async () => {
    const { shelf, add, state, texts } = memoryFolder({ move: false });
    add('Fox.kproj', 'fox');
    const [fox] = await shelf.list();
    state.duringWrite = () => add('Fox.kproj', 'theirs');
    await assert.rejects(shelf.rename(fox, 'Den.kproj'), rejectsWith('changed'));
    assert.deepEqual(await texts(), { 'Fox.kproj': 'theirs' });

    // A save that also renames must not pass for done when its file was replaced meanwhile.
    const file = { entry: (await shelf.list())[0], projectName: 'Fox' };
    let writes = 0;
    state.duringWrite = () => void (++writes === 2 && add('Fox.kproj', 'theirs again'));
    const save = { blob: blob('mine'), projectName: 'Den', untitled: 'Untitled', file };
    await assert.rejects(saveToShelf(shelf, save), rejectsWith('changed'));
    assert.deepEqual(await texts(), { 'Fox.kproj': 'theirs again' });
});

test('a drive that stores accents another way still finds the project’s own file', async () => {
    const { shelf, files, texts } = memoryFolder();
    const save = { projectName: 'Café', untitled: 'Untitled' };
    const file = await saveToShelf(shelf, { ...save, blob: blob('1'), file: null });
    const stored = file.entry.name.normalize('NFD');
    const { modified } = file.entry;
    files.clear();
    files.set(stored, new File(['1'], stored, { lastModified: modified }));
    await saveToShelf(shelf, { ...save, blob: blob('2'), file });
    assert.deepEqual(await texts(), { [stored]: '2' });
});

test('an opened file is recognized as the one on the shelf', async () => {
    const { shelf, files, add } = memoryFolder();
    add('Fox.kproj', 'fox');
    const opened = files.get('Fox.kproj')!;
    assert.equal((await shelfEntryFor(shelf, opened))?.name, 'Fox.kproj');
    const elsewhere = new File(['fox'], 'Fox.kproj', { lastModified: 1 });
    assert.equal(await shelfEntryFor(shelf, elsewhere), null);
});

test('file names stay valid, unique and within the limit', () => {
    const entry = (name: string): ShelfEntry => ({ name, modified: 0, size: 0 });
    // "é" stored as one character or as two is the same name.
    assert.equal(freeFileName('Café', [entry('Café.kproj')]), 'Café (2).kproj');
    assert.equal(freeFileName('Fox', [entry('Fox.kproj')], 'Fox.kproj'), 'Fox.kproj');
    const long = freeFileName('狐'.repeat(200), []);
    assert.ok(new TextEncoder().encode(long).length <= 220);
    assert.equal(openedProjectName(entry('Fox.kproj'), 'Fox', 'Untitled'), 'Fox');
    assert.equal(openedProjectName(entry('a_b.kproj'), 'a/b', 'Untitled'), 'a/b');
    // Renamed in the file manager since it was saved.
    assert.equal(openedProjectName(entry('Den.kproj'), 'Fox', 'Untitled'), 'Den');
    assert.equal(openedProjectName(entry('Untitled (2).kproj'), '', 'Untitled'), '');
    assert.equal(openedProjectName(entry('Den.kproj'), '', 'Untitled'), 'Den');
});

test('backend errors become problems the app can explain', () => {
    assert.equal(shelfError('missing').problem, 'missing');
    assert.equal(shelfError('Failed to run the folder picker').problem, 'failed');
    assert.equal(shelfError('No space left on device (os error 28)').problem, 'full');
    assert.equal(shelfError(new DOMException('', 'NotAllowedError')).problem, 'denied');
    assert.equal(shelfError(new DOMException('', 'QuotaExceededError')).problem, 'full');
    assert.equal(projectProblem(new ShelfError('missing')), 'folderMissing');
    assert.equal(projectProblem(new ShelfError('failed')), null);
    assert.equal(projectProblem(new Error('version')), 'version');
    assert.equal(projectProblem(new Error('other')), null);
});

test('the Projects page renames, duplicates and deletes without touching other files', async () => {
    const { shelf, add, texts } = memoryFolder();
    add('Fox.kproj', 'fox');
    add('Fox (2).kproj', 'fox 2');
    add('Owl.kproj', 'owl');
    const seen = async (name: string) =>
        (await shelf.list()).find((entry) => entry.name === name) ?? { name, modified: 0, size: 0 };
    // A numbered copy is counted on, not numbered again.
    assert.equal((await duplicateOnShelf(shelf, 'Fox (2).kproj')).name, 'Fox (3).kproj');
    assert.equal(
        (await renameOnShelf(shelf, await seen('Fox.kproj'), 'Owl')).name,
        'Owl (2).kproj'
    );
    // Names a file cannot have, or that leave nothing, keep the file.
    assert.equal((await renameOnShelf(shelf, await seen('Owl.kproj'), '...')).name, 'Owl.kproj');
    assert.equal((await renameOnShelf(shelf, await seen('Owl.kproj'), 'a/b')).name, 'a_b.kproj');
    await assert.rejects(
        renameOnShelf(shelf, await seen('Gone.kproj'), 'x'),
        rejectsWith('notFound')
    );
    const fox2 = await seen('Fox (2).kproj');
    // Only the version the user saw is renamed or deleted.
    await assert.rejects(renameOnShelf(shelf, { ...fox2, size: 1 }, 'x'), rejectsWith('changed'));
    await assert.rejects(shelf.remove({ ...fox2, size: 1 }), rejectsWith('changed'));
    await shelf.remove(fox2);
    assert.deepEqual(await texts(), {
        'a_b.kproj': 'owl',
        'Owl (2).kproj': 'fox',
        'Fox (3).kproj': 'fox 2',
    });
});
