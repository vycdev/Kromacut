/** 3MF objects written in several workers: the same model as one thread writes, or a clean stop. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { exportModelTo3MFBlob, type Export3MFOptions } from '../src/lib/export3mf.ts';
import { createMeshBuildClient } from '../src/lib/meshBuildClient.ts';
import { createMeshBuildHost, type MeshBuildHostOptions } from '../src/lib/meshBuildHost.ts';
import {
    ObjectWriterError,
    objectWriterCount,
    writeObjectsInWorkers,
} from '../src/lib/objectWriters.ts';
import type { MeshWorkerRequest, MeshWorkerResponse } from '../src/lib/meshWorkerProtocol.ts';
import type { ExportMesh, ModelMeshPart } from '../src/types/modelMesh.ts';
import { objectWriters as writers, type Intercept } from './helpers/objectWriters.ts';
import { loadExportKernel, skipWithoutWasm } from './helpers/wasmPackage.ts';

const options = { skip: skipWithoutWasm };

/** A grid of small tiles, `size` a side, at height `z`. */
function layer(size: number, z: number): ExportMesh & ModelMeshPart {
    const positions = new Float32Array((size + 1) ** 2 * 3);
    const indices = new Uint32Array(size * size * 6);
    for (let y = 0; y <= size; y++) {
        for (let x = 0; x <= size; x++) {
            positions.set(
                [x * 0.1 - z, y * 0.1, z + ((x * y) % 5) * 0.01],
                (y * (size + 1) + x) * 3
            );
        }
    }
    let at = 0;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const a = y * (size + 1) + x;
            const b = a + size + 1;
            indices.set([a, a + 1, b, b, a + 1, b + 1], at);
            at += 6;
        }
    }
    const hex = `#${(0x10 + Math.round(z * 100)).toString(16).padStart(6, '0')}`;
    return {
        positions,
        indices,
        filamentHex: hex,
        partName: `Layer & ${z}`,
        material: { color: hex, roughness: 1 },
        userData: { baseZ: z, topZ: z + 1, kromacutFilamentHex: hex },
    };
}

// Tiles a side: some layers go to a writer together, others on their own.
const SIZES = [12, 80, 5, 1, 30, 95, 75, 20, 72];
const PIECES = 4;
const model = () => ({ meshes: SIZES.map((size, i) => layer(size, i * 0.2)) });
const image = { width: 40, height: 30, data: new Uint8ClampedArray(4800).fill(200) };

function entries(bytes: Uint8Array) {
    return Object.fromEntries(
        Object.entries(unzipSync(bytes)).map(([name, data]) => [
            name,
            name.endsWith('.png')
                ? Buffer.from(data).toString('base64')
                : new TextDecoder().decode(data).replace(/UUID="[^"]*"/g, ''),
        ])
    );
}

const read = async (blob: Blob) => entries(new Uint8Array(await blob.arrayBuffer()));

async function exportWith(extra: Partial<Export3MFOptions> = {}) {
    return exportModelTo3MFBlob(model(), {
        sourceImage: image,
        wasm: await loadExportKernel(),
        ...extra,
    });
}

test('several writers make the model one thread makes', options, async () => {
    const single = await exportWith();
    const expected = await read(single);
    for (const cores of [1, 2, 4, 16]) {
        const pool = writers();
        const progress: number[] = [];
        const shared = await exportWith({
            onProgress: (value) => progress.push(value),
            writeObjects: (objects, onProgress) =>
                writeObjectsInWorkers(objects, { ...pool, cores }, onProgress),
        });
        assert.deepEqual(await read(shared), expected, `${cores} cores`);
        assert.ok(Math.abs(shared.size / single.size - 1) < 0.02);
        assert.equal(pool.started.length, objectWriterCount(PIECES, cores));
        assert.ok(pool.started.every((worker) => worker.terminated));
        assert.deepEqual(
            pool.started.flatMap((worker) => worker.requests.map(({ id }) => id)).sort(),
            Array.from({ length: PIECES }, (_, i) => i),
            'each piece is written once'
        );
        assert.equal(pool.started[0].requests[0].id, 1, 'the largest piece goes first');
        assert.deepEqual(
            progress,
            [...progress].sort((a, b) => a - b)
        );
        assert.equal(progress.at(-1), 1);
    }
});

test('a core is left for the page, and a single object needs no writers', () => {
    assert.deepEqual(
        [undefined, 1, 2, 3, 4, 12].map((cores) => objectWriterCount(16, cores)),
        [1, 1, 1, 2, 3, 6]
    );
    assert.deepEqual(
        [0, 1, 3].map((objects) => objectWriterCount(objects, 12)),
        [0, 0, 3]
    );
});

test('little memory means fewer objects at a time', options, async () => {
    const expected = await read(await exportWith());
    let active = 0;
    let most = 0;
    const pool = writers(loadExportKernel, (message) => {
        if (message.type === 'written') active--;
        return false;
    });
    const createWorker = () => {
        const worker = pool.createWorker();
        const post = worker.postMessage.bind(worker);
        worker.postMessage = (message, transfer) => {
            most = Math.max(most, ++active);
            post(message, transfer);
        };
        return worker;
    };
    const blob = await exportWith({
        writeObjects: (objects) =>
            writeObjectsInWorkers(objects, { createWorker, cores: 12, memoryGiB: 1e-9 }),
    });
    assert.deepEqual(await read(blob), expected);
    assert.equal(most, 1);
});

test('meshes that share a buffer are copied, not moved twice', options, async () => {
    const shared = layer(20, 0);
    const second = { ...layer(20, 0), partName: 'Other', positions: shared.positions };
    const wasm = await loadExportKernel();
    const write = (writeObjects?: Export3MFOptions['writeObjects']) =>
        exportModelTo3MFBlob(
            { meshes: [{ ...shared }, { ...second, indices: shared.indices }] },
            { wasm, writeObjects }
        );
    const expected = await read(await write());
    const blob = await write((objects) =>
        writeObjectsInWorkers(objects, { ...writers(), cores: 4 })
    );
    assert.deepEqual(await read(blob), expected);
    assert.ok(shared.positions.length > 0, 'a shared buffer stays here');
});

test('without a writer that starts, this thread writes the model', options, async () => {
    const expected = await read(await exportWith());
    const cases: Record<string, ReturnType<typeof writers>> = {
        'no kernel': writers(async () => null),
        'no download': writers(() => Promise.reject(new Error('404'))),
        'crash at start': writers(loadExportKernel, (_, worker) => {
            worker.crash();
            return true;
        }),
        'no answer': writers(() => new Promise(() => {})),
        'no workers here': {
            started: [],
            createWorker: () => {
                throw new Error('Worker is not defined');
            },
        },
    };
    for (const [name, pool] of Object.entries(cases)) {
        const blob = await exportWith({
            writeObjects: (objects) =>
                writeObjectsInWorkers(objects, { ...pool, cores: 4, startWaitMs: 30 }),
        });
        assert.deepEqual(await read(blob), expected, name);
        assert.ok(
            pool.started.every((worker) => worker.terminated && worker.requests.length === 0),
            name
        );
    }
});

test('writers that start are enough when others do not', options, async () => {
    const expected = await read(await exportWith());
    let started = 0;
    const pool = writers(() =>
        started++ % 2 ? Promise.reject(new Error('404')) : loadExportKernel()
    );
    const blob = await exportWith({
        writeObjects: (objects) => writeObjectsInWorkers(objects, { ...pool, cores: 5 }),
    });
    assert.deepEqual(await read(blob), expected);
    assert.equal(pool.started.length, 4);
    assert.ok(pool.started.every((worker) => worker.terminated));
});

test('a writer that fails part-way stops them all', options, async () => {
    const failures: Record<string, Intercept> = {
        crash: (message, worker) => {
            if (message.type !== 'written') return false;
            worker.crash();
            return true;
        },
        'unreadable message': (message, worker) => {
            if (message.type !== 'written') return false;
            worker.onmessageerror?.({} as MessageEvent);
            return true;
        },
    };
    for (const [name, intercept] of Object.entries(failures)) {
        const pool = writers(loadExportKernel, intercept);
        await assert.rejects(
            exportWith({
                writeObjects: (objects) => writeObjectsInWorkers(objects, { ...pool, cores: 4 }),
            }),
            ObjectWriterError,
            name
        );
        assert.ok(pool.started.every((worker) => worker.terminated));
    }

    // A kernel that breaks while writing cannot leave a piece others can join.
    const kernel = await loadExportKernel();
    let calls = 0;
    class BrokenEntry extends kernel.ZipEntry {
        override triangles(count: number): number {
            if (++calls === 4) throw new Error('unreachable');
            return super.triangles(count);
        }
    }
    const broken = writers(async () => ({ ...kernel, ZipEntry: BrokenEntry }));
    await assert.rejects(
        exportWith({
            writeObjects: (objects) => writeObjectsInWorkers(objects, { ...broken, cores: 4 }),
        }),
        { name: 'ObjectWriterError', message: 'unreachable' }
    );
    assert.ok(broken.started.every((worker) => worker.terminated));
});

/** The page's client and the mesh worker, each message cloned on its way. */
function meshWorkerClient(hostOptions: MeshBuildHostOptions) {
    const requests: MeshWorkerRequest[] = [];
    const client = createMeshBuildClient(() => {
        const worker = {
            onmessage: null as ((event: MessageEvent) => void) | null,
            terminate() {},
            postMessage(message: MeshWorkerRequest, transfer: Transferable[]) {
                const data = structuredClone(message, { transfer: transfer as ArrayBuffer[] });
                requests.push(data);
                setImmediate(() => void host.handle(data));
            },
        };
        const host = createMeshBuildHost(
            (message: MeshWorkerResponse, transfer = []) => {
                const data = structuredClone(message, { transfer: transfer as ArrayBuffer[] });
                setImmediate(() => worker.onmessage?.({ data } as MessageEvent));
            },
            { loadWasm: loadExportKernel, wasmMinTriangles: 0, ...hostOptions }
        );
        return worker as unknown as Worker;
    });
    return { client, requests };
}

const rows = {
    width: image.width,
    height: image.height,
    readRows: (y: number, count: number) =>
        image.data.subarray(y * image.width * 4, (y + count) * image.width * 4),
};

test('a download whose writers fail starts again in one worker', options, async (t) => {
    const warnings: string[] = [];
    t.mock.method(console, 'warn', (text: string) => warnings.push(text));
    const pool = writers(loadExportKernel, (message, worker) => {
        if (message.type !== 'written' || message.id === 1) return false;
        worker.crash();
        return true;
    });
    const { client, requests } = meshWorkerClient({
        objectWriters: { ...pool, cores: 4 },
        writersMinTriangles: 0,
        progressIntervalMs: 0,
    });
    t.after(() => client.dispose());
    const parts: ModelMeshPart[] = model().meshes;
    const progress: number[] = [];
    const job = { buildId: 1, format: '3mf' as const, parts, wasm: true };
    const retried = await client.export({
        ...job,
        sourceImage: rows,
        onProgress: (value) => progress.push(value),
    });
    assert.deepEqual(
        requests.map((request) => request.type === 'export' && request.writers),
        [true, false]
    );
    assert.equal(pool.started.length, 3);
    assert.ok(pool.started.every((worker) => worker.terminated));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /starts again in one worker: crashed/);
    assert.deepEqual(
        progress,
        [...progress].sort((a, b) => a - b)
    );
    // Whole pixels move to the worker, so such an export never needs a second attempt.
    const single = await client.export({
        ...job,
        sourceImage: { ...image, data: image.data.slice() },
    });
    assert.deepEqual(await read(retried), await read(single));
    await client.export({ ...job, sourceImage: rows });
    assert.equal(pool.started.length, 3, 'later downloads do not try again');
});

test('two downloads at once share neither writers nor memory', options, async (t) => {
    const pool = writers();
    const { client } = meshWorkerClient({
        objectWriters: { ...pool, cores: 4 },
        writersMinTriangles: 0,
    });
    t.after(() => client.dispose());
    const job = {
        buildId: 1,
        format: '3mf' as const,
        parts: model().meshes,
        wasm: true,
        sourceImage: rows,
    };
    const [first, second] = await Promise.all([client.export(job), client.export(job)]);
    assert.equal(pool.started.length, 3, 'the second download is written in the mesh worker');
    assert.deepEqual(await read(first), await read(second));
    await client.export(job);
    assert.equal(pool.started.length, 6, 'the next one has writers again');
    assert.ok(pool.started.every((worker) => worker.terminated));
});

test('a small model is written without other workers', options, async (t) => {
    const pool = writers();
    const { client } = meshWorkerClient({ objectWriters: { ...pool, cores: 4 } });
    t.after(() => client.dispose());
    await client.export({ buildId: 1, format: '3mf', parts: model().meshes, wasm: true });
    assert.equal(pool.started.length, 0);
});
