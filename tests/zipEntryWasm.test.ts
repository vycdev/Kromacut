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

function writeSample(rows: MeshRows[], entry: ZipEntryWriter) {
    entry.write(text('<mesh>\n'));
    for (const part of rows) {
        entry.writeRows(part);
        entry.write(text('<é/>\n'));
    }
    entry.write(new Uint8Array(0));
    // Larger than one kernel call takes, and a little more.
    entry.write(text('0123456789'.repeat(ZIP_INPUT_BYTES / 4)));
}
const sampleText = (rows: MeshRows[]) =>
    ['<mesh>\n', ...rows.flatMap((part) => [meshRowsXml(part), '<é/>\n'])].join('') +
    '0123456789'.repeat(ZIP_INPUT_BYTES / 4);

test('the export kernel writes the same model text as JavaScript', { skip }, async () => {
    const rows = sampleRows();
    const expected = sampleText(rows);
    const js = await written(null, (entry) => writeSample(rows, entry));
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
    const wasm = await written({ memory: real.memory, ZipEntry: CountingEntry }, (entry) =>
        writeSample(rows, entry)
    );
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

test('rows of any numbers read the same as JavaScript writes them', { skip }, async () => {
    const random = seededRandom(17);
    const wasm = await loadExportKernel();
    // Whole coordinates of every size and sign, near the limit too, some of them round.
    const coordinate = () => {
        const units = Math.floor(random.next() * 10 ** (1 + random.below(15)));
        const round = random.next() < 0.3 ? 10 ** random.below(8) : 1;
        const value = Math.min(Math.round(units / round) * round, 1e15 - 1);
        return random.next() < 0.4 ? -value : value;
    };
    const index = () => Math.floor(random.next() * 2 ** (1 + random.below(32)));
    for (let run = 0; run < 6; run++) {
        const rows: MeshRows[] = [
            { kind: 'vertices', values: Float64Array.from({ length: 180_000 }, coordinate) },
            { kind: 'triangles', values: Uint32Array.from({ length: 180_000 }, index) },
        ];
        const { contents, reasons } = await written(wasm, (entry) => rows.forEach(entry.writeRows));
        assert.deepEqual(reasons, []);
        assert.ok(contents === rows.map(meshRowsXml).join(''));
    }
});

type Random = ReturnType<typeof seededRandom>;

/** A slab with a bumpy top, a cloud of loose triangles, or a run of small boxes. */
function randomMesh(random: Random): ExportMesh {
    const positions: number[] = [];
    const indices: number[] = [];
    const size = random.next() < 0.5 ? 0.1 : random.next() * 10 ** (random.below(9) - 4);
    const shape = random.below(3);
    const cells = random.below(random.next() < 0.3 ? 3 : 90);
    if (shape === 0) {
        for (let y = 0; y <= cells; y++) {
            for (let x = 0; x <= cells; x++) {
                positions.push(x * size - 3, y * size, random.below(4) * 0.08);
                const at = y * (cells + 1) + x;
                if (x < cells && y < cells) {
                    indices.push(
                        at,
                        at + 1,
                        at + cells + 1,
                        at + 1,
                        at + cells + 2,
                        at + cells + 1
                    );
                }
            }
        }
    } else {
        for (let i = 0; i < cells * 40; i++) {
            const corner = [random.next(), random.next(), random.next()].map((v) => v * size);
            const step = shape === 1 ? () => random.next() - 0.5 : () => random.below(2) * 0.2;
            for (let j = 0; j < 3; j++) positions.push(...corner.map((v) => v + step()));
            indices.push(3 * i, 3 * i + 1, 3 * i + 2);
        }
    }
    if (random.next() < 0.3 && positions.length > 0)
        positions[random.below(positions.length)] = NaN;
    const group = random.next() < 0.5 ? `part ${random.below(3)}` : undefined;
    return {
        positions: random.next() < 0.7 ? Float32Array.from(positions) : positions,
        indices: Uint32Array.from(indices),
        preserveVertexIndices: random.next() < 0.5,
        ...(group && { exportGroup: group, filamentHex: '#112233' }),
        ...(random.next() < 0.3 && {
            matrix: [
                0,
                -2,
                0,
                0,
                1.5,
                0,
                0,
                0,
                0,
                0,
                random.next() * 10 ** random.below(8),
                0,
                7,
                0,
                0,
                1,
            ],
        }),
    } as unknown as ExportMesh;
}

async function exported(meshes: ExportMesh[], wasm: ZipEntryWasm | null) {
    const reasons: string[] = [];
    const onWasmFailure = (reason: string) => reasons.push(reason);
    const blob = await exportModelTo3MFBlob({ meshes }, { wasm, onWasmFailure });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await JSZip.loadAsync(bytes, { checkCRC32: true });
    const files = Object.entries(unzipSync(bytes)).map(([name, data]) => [
        name,
        new TextDecoder().decode(data).replace(/p:UUID="[^"]*"/g, ''),
    ]);
    return { files: Object.fromEntries(files) as Record<string, string>, reasons };
}

test('exports with and without the kernel hold the same files', { skip }, async () => {
    const random = seededRandom(23);
    const wasm = await loadExportKernel();
    for (let run = 0; run < 60; run++) {
        const meshes = Array.from({ length: 1 + random.below(5) }, () => randomMesh(random));
        const expected = await exported(meshes, null);
        const actual = await exported(meshes, wasm);
        assert.deepEqual(actual.reasons, []);
        assert.deepEqual(Object.keys(actual.files), Object.keys(expected.files));
        for (const [name, contents] of Object.entries(actual.files)) {
            assert.ok(contents === expected.files[name], `${name}, run ${run}`);
        }
    }
});

/** A bumpy slab of `cells` by `cells` squares, with a vertex per corner. */
function slab(cells: number): ExportMesh {
    const side = cells + 1;
    const positions = Float32Array.from({ length: 3 * side * side }, (_, i) => {
        const at = Math.floor(i / 3);
        const point = [(at % side) * 0.1, Math.floor(at / side) * 0.1, ((at * 7919) % 5) * 0.08];
        return point[i % 3];
    });
    const indices = new Uint32Array(6 * cells * cells);
    for (let i = 0; i < cells * cells; i++) {
        const at = i + Math.floor(i / cells);
        indices.set([at, at + 1, at + side, at + 1, at + side + 1, at + side], 6 * i);
    }
    return { positions, indices } as unknown as ExportMesh;
}

/** A copy of the numbers that starts and ends inside a larger buffer full of other numbers. */
function viewInLargerBuffer<T extends Float32Array | Float64Array | Uint32Array | Uint8Array>(
    values: T
): T {
    const Values = values.constructor as new (length: number) => T;
    const packed = new Values(values.length + 12).fill(7);
    packed.set(values, 5);
    return packed.subarray(5, 5 + values.length) as T;
}

test('meshes and rows packed into larger buffers export the same', { skip }, async () => {
    const wasm = await loadExportKernel();
    const random = seededRandom(31);
    const meshes = [slab(40), ...Array.from({ length: 12 }, () => randomMesh(random))];
    const packed = meshes.map((mesh) => {
        const positions = viewInLargerBuffer(Float32Array.from(mesh.positions!));
        const indices = viewInLargerBuffer(Uint32Array.from(mesh.indices!));
        assert.ok(positions.byteOffset > 0 && indices.byteOffset > 0);
        return { ...mesh, positions, indices };
    });
    const alone = packed.map((mesh) => ({
        ...mesh,
        positions: mesh.positions.slice(),
        indices: mesh.indices.slice(),
    }));
    const rows = sampleRows();
    const packedRows = rows.map(
        ({ kind, values }) => ({ kind, values: viewInLargerBuffer(values) }) as MeshRows
    );
    const packedText = viewInLargerBuffer(text('<packed/>'));
    for (const kernel of [null, wasm]) {
        const actual = await exported(packed, kernel);
        assert.deepEqual(actual.reasons, []);
        assert.deepEqual(actual.files, (await exported(alone, kernel)).files);

        const { contents, reasons } = await written(kernel, (entry) => {
            packedRows.forEach(entry.writeRows);
            entry.write(packedText);
        });
        assert.deepEqual(reasons, []);
        assert.ok(contents === rows.map(meshRowsXml).join('') + '<packed/>');
    }
});

test('an export compresses its rows from the numbers, not from text', { skip }, async () => {
    const real = await loadExportKernel();
    const counts = { vertices: 0, triangles: 0, text: 0, rowBytes: 0 };
    class CountingEntry extends real.ZipEntry {
        write(length: number) {
            counts.text += length;
            return super.write(length);
        }
        vertices(count: number) {
            counts.vertices += count;
            const length = super.vertices(count);
            counts.rowBytes += length;
            return length;
        }
        triangles(count: number) {
            counts.triangles += count;
            const length = super.triangles(count);
            counts.rowBytes += length;
            return length;
        }
    }
    const wasm = { memory: real.memory, ZipEntry: CountingEntry };
    const { files } = await exported([slab(200)], wasm);
    assert.equal(counts.vertices, 201 * 201);
    assert.equal(counts.triangles, 2 * 200 * 200);
    assert.ok(counts.text < 4000, 'only the text around the rows is compressed as text');

    // The general compressor, given the same model as text, makes more of it.
    const model = new TextEncoder().encode(files[NAME]);
    const entry = new real.ZipEntry(ZIP_INPUT_BYTES);
    let asText = 0;
    for (let at = 0; at < model.length; at += ZIP_INPUT_BYTES) {
        const part = model.subarray(at, at + ZIP_INPUT_BYTES);
        new Uint8Array(real.memory.buffer, entry.inputPtr(), part.length).set(part);
        asText += entry.write(part.length);
    }
    entry.free();
    assert.ok(counts.rowBytes < asText, `${counts.rowBytes} bytes, ${asText} as text`);
});

test('rows compress the same whatever was written before them', { skip }, async () => {
    // A compressor that searches the text before it would make less of rows it has just seen.
    const { memory, ZipEntry } = await loadExportKernel();
    const entry = new ZipEntry(ZIP_INPUT_BYTES);
    const { indices } = slab(30) as { indices: Uint32Array };
    const compress = () => {
        new Uint32Array(memory.buffer, entry.inputPtr(), indices.length).set(indices);
        const length = entry.triangles(indices.length / 3);
        return new Uint8Array(memory.buffer, entry.outputPtr(), length).slice();
    };
    const first = compress();
    entry.write(3);
    assert.deepEqual(compress(), first);
    entry.free();
});
