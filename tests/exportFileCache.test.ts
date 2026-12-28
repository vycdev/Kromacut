/**
 * Downloading a model that has not changed reuses the last file, and only then: a stale file would
 * be a wrong print. The app's exporter runs here against a mesh worker client whose "file" is the
 * text of everything it was asked to write, so a reused file can be compared with a fresh one.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Export3MFOptions } from '../src/lib/export3mf.ts';
import { createExportFileCache, exportFileKey } from '../src/lib/exportFileCache.ts';
import { saveWasmEnabled } from '../src/lib/experimentalFeatures.ts';
import type { MeshWorkerExport } from '../src/lib/meshBuildClient.ts';
import type { MeshWorker3mfOptions } from '../src/lib/meshWorkerProtocol.ts';
import { loadViteModule } from './helpers/viteModule.ts';
import { seededRandom } from './helpers/randomShapes.ts';

// Typed by hand: the module's imports have no file extensions, which these types would need.
interface ModelExporter {
    stl(onProgress?: (progress: number) => void): Promise<Blob>;
    threeMf(options?: Export3MFOptions): Promise<Blob>;
    dropFile(): void;
    release(): void;
}
interface ExporterModule {
    workerModelExporter: (
        client: object,
        build: { buildId: number; exportsSolids: boolean },
        parts: [],
        modelGroup: object,
        canvas: { width: number; height: number }
    ) => ModelExporter;
}

let workerModelExporter: ExporterModule['workerModelExporter'];
const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

before(async () => {
    const stored = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: (key: string) => stored.get(key) ?? null,
            setItem: (key: string, value: string) => stored.set(key, value),
        },
    });
    ({ workerModelExporter } = await loadViteModule<ExporterModule>(
        '/src/lib/workerModelExporter.ts'
    ));
});

after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
});

const isFunction = (value: unknown) => typeof value === 'function';

/** Everything an export was asked to write, callbacks aside. */
function requestText({ format, options, wasm, sourceImage }: MeshWorkerExport) {
    const inputs = Object.entries(options ?? {}).filter(([, value]) => !isFunction(value));
    return JSON.stringify([format, wasm, sourceImage === null, inputs.sort()]);
}

function createExporter(write?: (job: MeshWorkerExport) => Promise<Blob>) {
    const jobs: MeshWorkerExport[] = [];
    const client = {
        async export(job: MeshWorkerExport) {
            jobs.push(job);
            return write ? write(job) : new Blob([requestText(job)]);
        },
        release() {},
    };
    const build = { buildId: 7, exportsSolids: true };
    const exporter = workerModelExporter(client, build, [], {}, { width: 4, height: 4 });
    return { exporter, jobs };
}

/** Exports begun with `start` finish when told to; any other writes "at once". */
function heldExporter() {
    let hold: ((finish: (name: string) => void) => void) | null = null;
    const created = createExporter(async () => {
        const started = hold;
        hold = null;
        const name = started ? await new Promise<string>((resolve) => started(resolve)) : 'at once';
        return new Blob([name]);
    });
    const start = async (options?: Export3MFOptions) => {
        const started = new Promise<(name: string) => void>((resolve) => (hold = resolve));
        const file = created.exporter.threeMf(options);
        return { file, finish: await Promise.race([started, file.then(() => null)]) };
    };
    return { ...created, start };
}

/** The app makes new callbacks and options for every export. */
const appOptions = (options: Export3MFOptions): Export3MFOptions => ({
    ...structuredClone(options),
    onProgress: () => {},
    onZipProgress: () => {},
});

/**
 * Two values of every option a 3MF is written from. Its type makes the type check fail for a new
 * option until it is listed, and the first test then proves that changing it writes a new file.
 */
const values: { [K in keyof Required<MeshWorker3mfOptions>]: Export3MFOptions[K][] } = {
    printProfile: [
        { walls: 2, slicer: undefined },
        {
            walls: 2,
            slicer: {
                printer: { name: 'U1', values: { machine_pause_gcode: 'M600' } },
                process: { name: '0.08', values: {} },
                nozzles: [0.4],
            },
        },
    ],
    layerHeight: [0.08, 0.12],
    firstLayerHeight: [0.16, 0.2],
    smoothMeshingStrength: ['none', 'medium'],
    layerFilamentColors: [
        ['#111111', '#ffffff'],
        ['#ffffff', '#111111'],
    ],
    filaments: [
        [{ id: 'a', color: '#111111', slicer: { nozzleTemp: 210 } }],
        [{ id: 'a', color: '#111111', slicer: { nozzleTemp: 215 } }],
    ],
    extruderCount: [undefined, 4],
    headFilamentIds: [
        ['a', 'b'],
        ['b', 'a'],
    ],
    swapLayers: [[{ layer: 3 }], [{ layer: 4 }]],
    swapPauses: [undefined, { startHex: '#111111', swaps: [{ layer: 3, color: '#ffffff' }] }],
    metadataFiles: [[], [{ name: 'a.json', content: '{}', contentType: 'application/json' }]],
};
const names = Object.keys(values) as (keyof typeof values)[];
const optionsFrom = (pick: (name: string) => number): Export3MFOptions =>
    Object.fromEntries(names.map((name) => [name, values[name][pick(name)]]));
const base = optionsFrom(() => 0);

describe('downloading a model again', () => {
    test('the same export is written once, and every changed input writes a new file', async () => {
        const { exporter, jobs } = createExporter();
        const first = await exporter.threeMf(appOptions(base));
        assert.equal(await exporter.threeMf(appOptions(base)), first);
        assert.equal(jobs.length, 1);

        const changes: [string, Export3MFOptions][] = [
            ...names.map((name): [string, Export3MFOptions] => [
                name,
                optionsFrom((other) => (other === name ? 1 : 0)),
            ]),
            ['no image', { ...base, sourceImage: null }],
            // An option this test has never heard of, as a later version may add one.
            ['a new option', { ...base, later: 1 } as Export3MFOptions],
            ['another new option', { ...base, later: { nested: [2] } } as Export3MFOptions],
        ];
        for (const [name, options] of changes) {
            await exporter.threeMf(appOptions(base));
            const written: number = jobs.length;
            const changed = await exporter.threeMf(appOptions(options));
            assert.equal(jobs.length, written + 1, name);
            assert.equal(await changed.text(), requestText(jobs.at(-1)!), name);
            assert.equal(await exporter.threeMf(appOptions(options)), changed, name);
            assert.equal(jobs.length, written + 1, name);
        }
    });

    test('turning WebAssembly off writes the file again', async () => {
        const { exporter, jobs } = createExporter();
        await exporter.threeMf(appOptions(base));
        saveWasmEnabled(false);
        try {
            await exporter.threeMf(appOptions(base));
        } finally {
            saveWasmEnabled(true);
        }
        assert.deepEqual(
            jobs.map((job) => job.wasm),
            [true, false]
        );
    });

    test('any order of exports gives the files that writing each one would', async () => {
        const random = seededRandom(20261228);
        const { exporter, jobs } = createExporter();
        let requests = 0;
        for (let step = 0; step < 600; step++) {
            const roll = random.next();
            if (roll < 0.03) exporter.dropFile();
            const stl = roll > 0.85;
            // Mostly the same options, so some of the exports can reuse a file.
            const changed = names[random.below(2 * names.length)];
            const options = appOptions(optionsFrom((name) => (name === changed ? 1 : 0)));
            const file = await (stl ? exporter.stl(() => {}) : exporter.threeMf(options));
            const fresh = { buildId: 7, parts: [], wasm: stl ? undefined : true };
            const expected = stl
                ? requestText({ ...fresh, format: 'stl' })
                : requestText({ ...fresh, format: '3mf', options });
            assert.equal(await file.text(), expected);
            requests++;
        }
        assert.ok(jobs.length < requests * 0.8, `${jobs.length} of ${requests} were written`);
    });

    test('an STL and a 3MF never stand in for each other', async () => {
        const { exporter, jobs } = createExporter();
        await exporter.stl();
        await exporter.stl();
        await exporter.threeMf();
        await exporter.stl();
        assert.deepEqual(
            jobs.map((job) => job.format),
            ['stl', '3mf', 'stl']
        );
    });

    test('a failed export leaves nothing behind, and the next one starts afresh', async () => {
        let fail = false;
        const { exporter, jobs } = createExporter(async (job) => {
            if (fail) throw new Error('Out of memory');
            return new Blob([requestText(job)]);
        });
        await exporter.threeMf(base);
        fail = true;
        await assert.rejects(exporter.threeMf({ ...base, layerHeight: 0.2 }), /Out of memory/);
        await assert.rejects(exporter.threeMf(base), /Out of memory/);
        fail = false;
        const file = await exporter.threeMf(base);
        assert.equal(await file.text(), requestText(jobs.at(-1)!));
        assert.equal(jobs.length, 4);
    });

    for (const how of ['dropFile', 'release'] as const) {
        test(`${how} forgets the file, also one still being written`, async () => {
            const { exporter, jobs, start } = heldExporter();
            const running = await start();
            exporter[how]();
            running.finish!('before');
            assert.equal(await (await running.file).text(), 'before');

            const next = await start();
            next.finish!('after');
            const file = await next.file;
            assert.equal(await file.text(), 'after');
            assert.equal(await exporter.threeMf(), file);
            assert.equal(jobs.length, 2);

            exporter[how]();
            assert.equal(await (await exporter.threeMf()).text(), 'at once');
            assert.equal(jobs.length, 3);
        });
    }

    test('two exports at once each get their own file, and the newer one is kept', async () => {
        const { exporter, jobs, start } = heldExporter();
        const thin = await start({ layerHeight: 0.08 });
        const thick = await start({ layerHeight: 0.2 });
        thick.finish!('thick');
        thin.finish!('thin');
        assert.equal(await (await thin.file).text(), 'thin');
        assert.equal(await (await thick.file).text(), 'thick');
        assert.equal(await (await exporter.threeMf({ layerHeight: 0.2 })).text(), 'thick');
        assert.equal(jobs.length, 2);
        assert.equal(await (await exporter.threeMf({ layerHeight: 0.08 })).text(), 'at once');
        assert.equal(jobs.length, 3);
    });
});

describe('the kept file', () => {
    test('has no key when an input cannot be compared as text', () => {
        const plain = { a: [1, 'x', null, true, { b: undefined }] };
        assert.equal(typeof exportFileKey(plain), 'string');
        class Settings {
            layer = 1;
        }
        const odd: unknown[] = [NaN, Infinity, new Map([[1, 2]]), new Set([1]), new Date(0)];
        odd.push(new Uint8Array(2), new Settings(), () => 1, Symbol('x'), [undefined], 1n);
        for (const value of odd) {
            assert.equal(exportFileKey({ value }), null, String(value));
            assert.equal(exportFileKey({ nested: [{ value }] }), null, String(value));
        }
    });

    test('is never reused without a key', async () => {
        const cache = createExportFileCache();
        const first = await cache.file(null, async () => new Blob(['1']));
        assert.notEqual(await cache.file(null, async () => new Blob(['2'])), first);
    });

    test('is not kept above the size limit', async () => {
        const cache = createExportFileCache(3);
        let writes = 0;
        const write = (text: string) => async () => {
            writes++;
            return new Blob([text]);
        };
        await cache.file('fits', write('123'));
        await cache.file('fits', write('123'));
        assert.equal(writes, 1);
        await cache.file('too large', write('1234'));
        await cache.file('too large', write('1234'));
        assert.equal(writes, 3);
    });

    test('is written again when the browser can no longer read it', async () => {
        const cache = createExportFileCache();
        const lost = new Blob(['lost']);
        lost.slice = () => {
            throw new DOMException('The file could not be read', 'NotReadableError');
        };
        assert.equal(await cache.file('a', async () => lost), lost);
        const again = await cache.file('a', async () => new Blob(['new']));
        assert.equal(await again.text(), 'new');
        assert.equal(await cache.file('a', async () => lost), again);
    });
});
