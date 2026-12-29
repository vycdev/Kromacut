import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOB_SLICE_BYTES } from '../src/lib/blobBytes.ts';
import { loadViteModule } from './helpers/viteModule.ts';
import { patternBytes, WebviewBlob } from './helpers/webviewBlob.ts';

type SaveBlobModule = typeof import('../src/hooks/saveBlobToFile.ts');
type NativeCall = {
    command: string;
    args: Record<string, unknown>;
    headers?: Record<string, string>;
};

let saveModule: Promise<SaveBlobModule> | null = null;

const palette = {
    version: 2,
    id: 'save-test',
    name: 'Culori 🌈',
    colors: ['#123456', '#ffffff'],
    disabledColors: [0],
    colorNames: ['Albastru', 'Alb'],
    createdAt: 1,
    updatedAt: 1,
};
const options = {
    defaultFileName: 'palette.kpal',
    extension: 'kpal',
    filterName: 'Color palette',
};

const tempPathFor = (path: string) => path.replace(/[^/]+$/, (name) => `.${name}.kromacut-tmp`);

/** Fakes the Tauri runtime over an in-memory file map, so tests can check what ends up on disk. */
async function withNativeSave(
    write: (data: Uint8Array) => void,
    run: (
        save: SaveBlobModule['saveBlobToFile'],
        calls: NativeCall[],
        files: Map<string, Buffer>
    ) => Promise<void>,
    path: string | null = 'C:/prints/palette.kpal',
    files = new Map<string, Buffer>(),
    finish: () => void = () => undefined
) {
    const { saveBlobToFile } = await (saveModule ??= loadViteModule<SaveBlobModule>(
        '/src/hooks/saveBlobToFile.ts'
    ));
    const calls: NativeCall[] = [];
    const pending = new Map<string, string>();
    const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const tauriDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'isTauri');
    Object.defineProperty(globalThis, 'isTauri', { configurable: true, value: true });
    Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
            __TAURI_INTERNALS__: {
                async invoke(
                    command: string,
                    args: Record<string, unknown>,
                    options?: { headers: Record<string, string> }
                ) {
                    calls.push({ command, args, headers: options?.headers });
                    if (command === 'plugin:dialog|save') return path;
                    if (command === 'begin_safe_file_save') {
                        const tempPath = tempPathFor(args.path as string);
                        pending.set(tempPath, args.path as string);
                        files.set(tempPath, Buffer.alloc(0));
                        return tempPath;
                    }
                    if (command === 'plugin:fs|write_file') {
                        // The bytes are the whole message, so they travel raw instead of as JSON.
                        assert.ok(args instanceof Uint8Array);
                        write(args);
                        const file = decodeURIComponent(options!.headers.path);
                        files.set(file, Buffer.concat([files.get(file)!, args]));
                        return;
                    }
                    if (command === 'finish_safe_file_save') {
                        const tempPath = args.tempPath as string;
                        const destination = pending.get(tempPath)!;
                        pending.delete(tempPath);
                        try {
                            finish();
                            files.set(destination, files.get(tempPath)!);
                        } finally {
                            files.delete(tempPath);
                        }
                        return;
                    }
                    if (command === 'discard_safe_file_save') {
                        pending.delete(args.tempPath as string);
                        files.delete(args.tempPath as string);
                        return;
                    }
                    if (command === 'plugin:dialog|message') return 'Ok';
                    throw new Error(`Unexpected native command: ${command}`);
                },
            },
        },
    });
    try {
        await run(saveBlobToFile, calls, files);
    } finally {
        if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor);
        else Reflect.deleteProperty(globalThis, 'window');
        if (tauriDescriptor) Object.defineProperty(globalThis, 'isTauri', tauriDescriptor);
        else Reflect.deleteProperty(globalThis, 'isTauri');
    }
}

test('native saves append every slice as raw bytes before reporting success', async () => {
    const bytes = patternBytes(2 * BLOB_SLICE_BYTES + 5);
    const writes: number[] = [];
    await withNativeSave(
        (data) => void writes.push(data.length),
        async (save, calls, files) => {
            // The Mac app's webview cannot read a large blob whole, and thousands of small pieces
            // are slow to send.
            const path = await save(new WebviewBlob([bytes], BLOB_SLICE_BYTES), options);
            assert.equal(path, 'C:/prints/Culori 🌈.kpal');
            assert.ok(files.get(path)!.equals(bytes));
            assert.deepEqual([...files.keys()], [path]);
            assert.deepEqual(writes, [BLOB_SLICE_BYTES, BLOB_SLICE_BYTES, 5]);
            const headers = calls.find(
                ({ command }) => command === 'plugin:fs|write_file'
            )!.headers!;
            assert.deepEqual(JSON.parse(headers.options), { append: true, create: false });
            assert.deepEqual(
                calls.slice(-3).map(({ command }) => command),
                ['plugin:fs|write_file', 'finish_safe_file_save', 'plugin:dialog|message']
            );
        },
        'C:/prints/Culori 🌈.kpal'
    );
});

test('an empty file is saved without sending anything', async () => {
    await withNativeSave(
        () => assert.fail('There is nothing to write'),
        async (save, _calls, files) => {
            const path = await save(new Blob([]), options);
            assert.deepEqual([...files], [[path, Buffer.alloc(0)]]);
        }
    );
});

test('a file that cannot be read to the end never replaces the existing one', async () => {
    const path = 'C:/prints/palette.kpal';
    const original = Buffer.from('original palette');
    for (const short of [true, false]) {
        const blob = new WebviewBlob([patternBytes(3 * BLOB_SLICE_BYTES)], BLOB_SLICE_BYTES, {
            index: 1,
            short,
        });
        let writes = 0;
        await withNativeSave(
            () => void writes++,
            async (save, calls, files) => {
                await assert.rejects(save(blob, options));
                assert.equal(writes, 1);
                assert.deepEqual([...files], [[path, original]]);
                assert.equal(calls.at(-1)!.command, 'discard_safe_file_save');
            },
            path,
            new Map([[path, original]])
        );
    }
});

test('a failed native overwrite keeps the existing file contents', async () => {
    const path = 'C:/prints/palette.kpal';
    const original = Buffer.from(JSON.stringify({ ...palette, name: 'Original' }));
    let writes = 0;
    await withNativeSave(
        () => {
            if (++writes > 1) throw new Error('Disk full');
        },
        async (save, calls, files) => {
            await assert.rejects(
                save(new Blob([patternBytes(BLOB_SLICE_BYTES + 1)]), options),
                /Disk full/
            );
            assert.deepEqual(files.get(path), original);
            assert.deepEqual([...files.keys()], [path]);
            assert.ok(calls.some(({ command }) => command === 'discard_safe_file_save'));
            assert.ok(!calls.some(({ command }) => command === 'finish_safe_file_save'));
            assert.ok(!calls.some(({ command }) => command === 'plugin:dialog|message'));
        },
        path,
        new Map([[path, original]])
    );
});

test('a failed native replace keeps the existing file without reporting success', async () => {
    const path = 'C:/prints/palette.kpal';
    const original = Buffer.from('original palette');
    await withNativeSave(
        () => undefined,
        async (save, calls, files) => {
            await assert.rejects(
                save(new Blob([JSON.stringify(palette)]), options),
                /Access denied/
            );
            assert.deepEqual(files.get(path), original);
            assert.deepEqual([...files.keys()], [path]);
            assert.ok(!calls.some(({ command }) => command === 'plugin:dialog|message'));
        },
        path,
        new Map([[path, original]]),
        () => {
            throw new Error('Access denied');
        }
    );
});

test('native save write failures discard the file without reporting success', async () => {
    await withNativeSave(
        () => {
            throw new Error('Disk full');
        },
        async (save, calls) => {
            await assert.rejects(save(new Blob([JSON.stringify(palette)]), options), /Disk full/);
            assert.deepEqual(
                calls.slice(-2).map(({ command }) => command),
                ['plugin:fs|write_file', 'discard_safe_file_save']
            );
            assert.ok(!calls.some(({ command }) => command === 'plugin:dialog|message'));
        }
    );
});

test('canceling a native palette save performs no filesystem operations', async () => {
    await withNativeSave(
        () => assert.fail('Cancellation must not write'),
        async (save, calls) => {
            assert.equal(await save(new Blob([JSON.stringify(palette)]), options), null);
            assert.deepEqual(
                calls.map(({ command }) => command),
                ['plugin:dialog|save']
            );
        },
        null
    );
});
