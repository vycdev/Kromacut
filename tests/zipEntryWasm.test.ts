import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync } from 'fflate';
import JSZip from 'jszip';

import { exportModelTo3MFBlob } from '../src/lib/export3mf.ts';
import { meshRowsXml, type MeshRows } from '../src/lib/meshRows.ts';
import { ZIP_INPUT_BYTES, type ZipEntryWasm } from '../src/lib/zipEntryWasm.ts';
import { StreamingZipWriter, type ZipEntryWriter } from '../src/lib/zipWriter.ts';
import type { ExportMesh } from '../src/types/modelMesh.ts';
import { seededRandom } from './helpers/randomShapes.ts';
import { loadExportKernel, skipWithoutWasm as skip } from './helpers/wasmPackage.ts';

type Kernels = Awaited<ReturnType<typeof loadExportKernel>>;

const text = (value: string) => new TextEncoder().encode(value);
const NAME = '3D/3dmodel.model';

/** The entry's contents after a round trip, with its CRC checked, and why the kernel failed. */
async function written(wasm: ZipEntryWasm | null, write: (entry: ZipEntryWriter) => void) {
    const reasons: string[] = [];
    const zip = new StreamingZipWriter({ wasm, onWasmFailure: (reason) => reasons.push(reason) });
    const entry = zip.beginFile(NAME, { large: true });
    write(entry);
    entry.close();
    zip.addFile('after.txt', 'after');
    const bytes = new Uint8Array(await zip.finish().arrayBuffer());
    const checked = await JSZip.loadAsync(bytes, { checkCRC32: true });
    assert.equal(await checked.file('after.txt')!.async('string'), 'after');
    return { contents: new TextDecoder().decode(unzipSync(bytes)[NAME]), reasons };
}

/** Rows of every size, with coordinates a model has and ones only JavaScript can write. */
function sampleRows(): MeshRows[] {
    const random = seededRandom(3);
    const coordinate = () => {
        const units = Math.round((random.next() - 0.3) * 10 ** (1 + random.below(9)));
        return random.next() < 0.1 ? units * 100_000 : units;
    };
    const vertices = (count: number) => Float64Array.from({ length: count * 3 }, coordinate);
    const odd = [0.5, NaN, 1e15, -1e21, 123456789012345680, 1e-7].map((value) => {
        const values = vertices(4);
        values[7] = value;
        return values;
    });
    return [
        ...[vertices(1), vertices(5000), vertices(60_000), ...odd].map(
            (values): MeshRows => ({ kind: 'vertices', values })
        ),
        { kind: 'vertices', values: new Float64Array([0, -0, -1, 1, 10, -99999, 1e14, 5, 7]) },
        {
            kind: 'triangles',
            values: Uint32Array.from({ length: 300_000 }, () => random.below(4_294_967_296)),
        },
        { kind: 'triangles', values: new Uint32Array([0, 1, 4_294_967_295]) },
    ];
}

function writeSample(entry: ZipEntryWriter) {
    entry.write(text('<mesh>\n'));
    for (const rows of sampleRows()) {
        entry.writeRows(rows);
        entry.write(text('<é/>\n'));
    }
    entry.write(new Uint8Array(0));
    // Larger than one kernel call takes, and a little more.
    entry.write(text('0123456789'.repeat(ZIP_INPUT_BYTES / 4)));
}
const sampleText = () =>
    ['<mesh>\n', ...sampleRows().flatMap((rows) => [meshRowsXml(rows), '<é/>\n'])].join('') +
    '0123456789'.repeat(ZIP_INPUT_BYTES / 4);

test('the export kernel writes the same model text as JavaScript', { skip }, async () => {
    const expected = sampleText();
    const js = await written(null, writeSample);
    assert.ok(js.contents === expected);
    const real = await loadExportKernel();
    let refused = 0;
    class CountingEntry extends real.ZipEntry {
        vertices(count: number) {
            const length = super.vertices(count);
            if (length < 0) refused++;
            return length;
        }
    }
    const wasm = await written({ memory: real.memory, ZipEntry: CountingEntry }, writeSample);
    assert.deepEqual(wasm.reasons, []);
    assert.ok(wasm.contents === expected);
    assert.equal(refused, 6, 'only the odd coordinates go back to JavaScript');
});

type Method = 'write' | 'vertices' | 'triangles' | 'finish';

/** The kernel, with one method failing from its `call`-th use on. */
function failingKernel(real: Kernels, failing: Method | 'constructor', call: number) {
    const counts = { calls: 0, made: 0, freed: 0 };
    const fail = (method: string) => {
        if (method === failing && ++counts.calls >= call) throw new Error(`${method} failed`);
    };
    class FailingEntry extends real.ZipEntry {
        constructor(maxBytes: number) {
            fail('constructor');
            super(maxBytes);
            counts.made++;
        }
        write(length: number) {
            fail('write');
            return super.write(length);
        }
        vertices(count: number) {
            fail('vertices');
            return super.vertices(count);
        }
        triangles(count: number) {
            fail('triangles');
            return super.triangles(count);
        }
        finish() {
            fail('finish');
            return super.finish();
        }
        free() {
            counts.freed++;
            super.free();
        }
    }
    return { wasm: { memory: real.memory, ZipEntry: FailingEntry }, counts };
}

test('an entry whose kernel fails part-way is finished in JavaScript', { skip }, async () => {
    const real = await loadExportKernel();
    const random = seededRandom(9);
    const vertices = Float64Array.from({ length: 900 }, () => random.below(1e7));
    const triangles = Uint32Array.from({ length: 900 }, () => random.below(300));
    // Compresses to more than the compressor holds at once.
    const noise = Uint8Array.from({ length: 95_335 }, () => 32 + random.below(90));
    const write = (entry: ZipEntryWriter) => {
        for (let i = 0; i < 2; i++) {
            entry.write(noise);
            entry.writeRows({ kind: 'vertices', values: vertices });
            entry.writeRows({ kind: 'triangles', values: triangles });
        }
    };
    const expected = (await written(null, write)).contents;
    for (const failing of ['constructor', 'write', 'vertices', 'triangles', 'finish'] as const) {
        for (const call of failing === 'constructor' || failing === 'finish' ? [1] : [1, 2]) {
            const { wasm, counts } = failingKernel(real, failing, call);
            const { contents, reasons } = await written(wasm, write);
            assert.deepEqual(reasons, [`${failing} failed`]);
            assert.ok(contents === expected, `${failing}, call ${call}`);
            assert.equal(counts.freed, counts.made, 'the kernel entry is freed once');
        }
    }
});

test('a failed export frees the kernel', { skip }, async () => {
    const { wasm, counts } = failingKernel(await loadExportKernel(), 'finish', 1);
    const mesh = {
        loadGeometry: () => Promise.reject(new Error('no geometry')),
    } as unknown as ExportMesh;
    await assert.rejects(exportModelTo3MFBlob({ meshes: [mesh] }, { wasm }), /no geometry/);
    assert.deepEqual([counts.made, counts.freed], [1, 1]);
});

test('a package from before the export kernel leaves the entry to JavaScript', async () => {
    const { contents, reasons } = await written({ memory: {} as WebAssembly.Memory }, (entry) =>
        entry.write(text('hello'))
    );
    assert.equal(contents, 'hello');
    assert.match(reasons[0], /no export kernel/);
});

test('small and stored files do not use the kernel', async () => {
    const wasm: ZipEntryWasm = {
        memory: {} as WebAssembly.Memory,
        ZipEntry: class {
            constructor() {
                throw new Error('used');
            }
        } as unknown as ZipEntryWasm['ZipEntry'],
    };
    const reasons: string[] = [];
    const zip = new StreamingZipWriter({ wasm, onWasmFailure: (reason) => reasons.push(reason) });
    zip.addFile('small.txt', 'small');
    zip.addFile('stored.png', text('stored'), { store: true, large: true });
    const files = unzipSync(new Uint8Array(await zip.finish().arrayBuffer()));
    assert.equal(new TextDecoder().decode(files['small.txt']), 'small');
    assert.equal(new TextDecoder().decode(files['stored.png']), 'stored');
    assert.deepEqual(reasons, []);
});

test('an aborted entry leaves the archive usable', { skip }, async () => {
    const zip = new StreamingZipWriter({ wasm: await loadExportKernel() });
    const aborted = zip.beginFile(NAME, { large: true });
    aborted.write(text('dropped'));
    aborted.abort();
    const entry = zip.beginFile(NAME, { large: true });
    entry.write(text('kept'));
    entry.close();
    const files = unzipSync(new Uint8Array(await zip.finish().arrayBuffer()));
    assert.equal(new TextDecoder().decode(files[NAME]), 'kept');
});
