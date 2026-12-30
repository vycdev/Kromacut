/**
 * The check that reads exported models back (cli/meshReport.ts): fast on large models, but it has
 * to find what a plain count finds, in whole files and in damaged ones.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import { CliError } from '../cli/errors.ts';
import { encodePng } from '../cli/image.ts';
import { runCli } from '../cli/main.ts';
import { inspect3mf, inspectStl, inspectTopology, ModelXmlScanner } from '../cli/meshReport.ts';
import { loadWasmKernels } from '../cli/wasmKernels.ts';
import { readZipDirectory, readZipEntry, readZipEntryNative } from '../cli/zipReader.ts';
import { seededRandom } from './helpers/randomShapes.ts';
import { slowTest } from './helpers/slowTest.ts';
import { loadExportKernel, skipWithoutWasm } from './helpers/wasmPackage.ts';

const MODEL = '3D/3dmodel.model';
const dir = mkdtempSync(join(tmpdir(), 'kromacut-check-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** The same counts from maps of strings, for indices that are all numbers of vertices. */
function plainCounts(indices: number[]) {
    const edges = new Map<string, number>();
    const directed = new Map<string, number>();
    const triangles = new Set<string>();
    const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
    let degenerateTriangles = 0;
    let duplicateTriangles = 0;
    for (let i = 0; i < indices.length; i += 3) {
        const corners = indices.slice(i, i + 3);
        if (new Set(corners).size < 3) {
            degenerateTriangles++;
            continue;
        }
        const name = corners.toSorted((a, b) => a - b).join();
        if (triangles.has(name)) duplicateTriangles++;
        triangles.add(name);
        corners.forEach((from, at) => {
            const to = corners[(at + 1) % 3];
            add(directed, `${from},${to}`);
            add(edges, `${Math.min(from, to)},${Math.max(from, to)}`);
        });
    }
    const count = (map: Map<string, number>, test: (uses: number) => boolean) =>
        [...map.values()].filter(test).length;
    return {
        boundaryEdges: count(edges, (uses) => uses === 1),
        nonManifoldEdges: count(edges, (uses) => uses > 2),
        inconsistentWindingEdges: count(directed, (uses) => uses > 1),
        degenerateTriangles,
        duplicateTriangles,
    };
}

function countsOf(report: ReturnType<typeof inspectTopology>) {
    const { boundaryEdges, nonManifoldEdges, inconsistentWindingEdges } = report;
    const { degenerateTriangles, duplicateTriangles } = report;
    return {
        boundaryEdges,
        nonManifoldEdges,
        inconsistentWindingEdges,
        degenerateTriangles,
        duplicateTriangles,
    };
}

const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1, (i >> 1) & 1, i >> 2]);
const CUBE = [
    [0, 2, 1],
    [1, 2, 3],
    [4, 5, 6],
    [5, 7, 6],
    [0, 1, 4],
    [1, 5, 4],
    [2, 6, 3],
    [3, 6, 7],
    [0, 4, 2],
    [2, 4, 6],
    [1, 3, 5],
    [3, 7, 5],
];

const vertexRow = ([x, y, z]: number[]) => `   <vertex x="${x}" y="${y}" z="${z}" />\n`;
const triangleRow = ([a, b, c]: number[]) => `   <triangle v1="${a}" v2="${b}" v3="${c}" />\n`;
const modelXml = (vertices: string, triangles: string) =>
    `<?xml version="1.0"?>\n<model><resources><object id="2" name="Cube"><mesh><vertices>\n${vertices}</vertices><triangles>\n${triangles}</triangles></mesh></object></resources><build><item objectid="2"/></build></model>`;
const cube3mf = (triangles = CUBE) =>
    zipSync({
        [MODEL]: strToU8(
            modelXml(CORNERS.map(vertexRow).join(''), triangles.map(triangleRow).join(''))
        ),
    });

describe('cli topology counts', () => {
    test('match a plain count on random triangles', () => {
        const random = seededRandom(5);
        for (let round = 0; round < 400; round++) {
            // Few vertices share most edges; one in four rounds gives a vertex a long list.
            const vertices = 3 + random.below(round % 4 === 0 ? 300 : 12);
            const indices = Array.from({ length: 3 * random.below(120) }, (_, i) =>
                round % 4 === 0 && i % 3 === 0 ? 0 : random.below(vertices)
            );
            const report = inspectTopology(new Float64Array(vertices * 3), indices);
            assert.deepEqual(countsOf(report), plainCounts(indices), `round ${round}`);
        }
    });

    test('damaged cubes in a 3MF and an STL', async () => {
        const [first, second, ...rest] = CUBE;
        const cases: Array<[string, number[][], Partial<ReturnType<typeof plainCounts>>]> = [
            ['whole', CUBE, {}],
            ['missing triangle', [second, ...rest], { boundaryEdges: 3 }],
            [
                'duplicate triangle',
                [...CUBE, first],
                { nonManifoldEdges: 3, inconsistentWindingEdges: 3, duplicateTriangles: 1 },
            ],
            [
                'flipped triangle',
                [first.toReversed(), second, ...rest],
                { inconsistentWindingEdges: 3 },
            ],
            ['triangle without area', [...CUBE, [0, 0, 1]], { degenerateTriangles: 1 }],
        ];
        for (const [label, triangles, found] of cases) {
            const expected = { ...plainCounts([]), ...found };
            const watertight = label === 'whole';
            const report = await inspect3mf(cube3mf(triangles), label);
            assert.deepEqual(countsOf(report.objects[0]), expected, label);
            assert.equal(report.allWatertight, watertight, label);

            const stl = new DataView(new ArrayBuffer(84 + 50 * triangles.length));
            stl.setUint32(80, triangles.length, true);
            triangles.flat().forEach((vertex, corner) => {
                const at = 96 + 50 * Math.floor(corner / 3) + 12 * (corner % 3);
                // -0 is the same place as 0.
                CORNERS[vertex].forEach((value, axis) =>
                    stl.setFloat32(at + 4 * axis, value || (corner % 2 ? -0 : 0), true)
                );
            });
            const solid = inspectStl(new Uint8Array(stl.buffer), label);
            assert.deepEqual(countsOf(solid), expected, label);
            assert.equal(solid.vertexCount, 8, label);
            assert.equal(solid.watertight, watertight, label);
            assert.deepEqual(solid.bounds, { min: [0, 0, 0], max: [1, 1, 1] });
        }
    });

    test('an index past the vertices is a hole, not a crash', async () => {
        const [first, ...rest] = CUBE;
        const report = await inspect3mf(cube3mf([[first[0], first[1], 8], ...rest]), 'bad index');
        assert.equal(report.allWatertight, false);
        // Two sides of the triangle lead to the missing vertex, and leave two of the cube's open.
        assert.equal(report.objects[0].boundaryEdges, 4);
    });
});

describe('cli topology counts of very large objects', () => {
    test('take more triangles than a Map has room for', slowTest, () => {
        // A strip of triangles, each its own entry in the old count, which stopped at 2^24.
        const triangles = 2 ** 24 + 10;
        const indices = new Uint32Array(3 * triangles);
        for (let i = 0; i < triangles; i++) {
            const odd = i & 1;
            indices[3 * i] = i;
            indices[3 * i + 1] = i + 1 + odd;
            indices[3 * i + 2] = i + 2 - odd;
        }
        const report = inspectTopology(new Float32Array(3 * (triangles + 2)), indices);
        assert.deepEqual(countsOf(report), { ...plainCounts([]), boundaryEdges: triangles + 2 });
    });
});

describe('cli 3MF reading', () => {
    test('rows as Kromacut writes them are read without making text of them', () => {
        const scanner = new ModelXmlScanner();
        const names: string[] = [];
        const tag = scanner['tag'].bind(scanner);
        scanner['tag'] = (inner: string) => {
            names.push(inner.split(' ')[0]);
            tag(inner);
        };
        const xml = modelXml(CORNERS.map(vertexRow).join(''), CUBE.map(triangleRow).join(''));
        // Rows near the end of a chunk may wait for the next one.
        scanner.push(strToU8(xml + ' '.repeat(200)));
        assert.equal(scanner.finish().objects[0].watertight, true);
        assert.deepEqual(
            names.filter((name) => name === 'vertex' || name === 'triangle'),
            []
        );
    });

    test('numbers and rows written in other ways mean the same', () => {
        const read = (xml: string, step = xml.length * 3) => {
            const scanner = new ModelXmlScanner();
            const bytes = strToU8(xml);
            for (let at = 0; at < bytes.length; at += step) {
                scanner.push(bytes.subarray(at, at + step));
            }
            return scanner.finish();
        };
        const numbers = [
            '-0.00001',
            '12.34567',
            '1e-3',
            '.5',
            '5.',
            '+7',
            ' 8 ',
            '-12345678.12345',
        ];
        const long = ['0.1234567890123456789', '123456789012345678', '999999999999999', '00012.50'];
        for (const text of [...numbers, ...long]) {
            const [object] = read(modelXml(`<vertex x="${text}" y="0" z="0" />`, '')).objects;
            assert.equal(object.bounds!.min[0], Number(text), text);
        }
        const usual = read(
            modelXml(CORNERS.map(vertexRow).join(''), CUBE.map(triangleRow).join(''))
        );
        const other = modelXml(
            CORNERS.map(([x, y, z]) => `<vertex\n z="${z}"\ty="${y}" x="${x}"></vertex>`).join(''),
            CUBE.map(
                ([a, b, c], i) =>
                    `<!-- <triangle v1="0" v2="1" v3="2" /> --><triangle v1="${a}" v2="${b}" v3="${c}" ${i % 2 ? 'note="é > />"' : 'pid="3" p1="4"'}/>`
            ).join('')
        );
        for (const step of [other.length * 3, 200, 7, 1])
            assert.deepEqual(read(other, step), usual);
    });

    test('Node and fflate inflate the same bytes, in chunks of a bounded size', async () => {
        const random = seededRandom(9);
        const contents = strToU8(
            Array.from({ length: 60_000 }, (_, i) => triangleRow([i, i + 1, random.below(9)])).join(
                ''
            )
        );
        const bytes = zipSync({ [MODEL]: contents });
        const [entry] = readZipDirectory(bytes);
        const native: Uint8Array[] = [];
        await readZipEntryNative(bytes, entry, (chunk) => native.push(chunk), 4096);
        assert.ok(native.length > 1 && native.every((chunk) => chunk.length <= 4096));
        assert.deepEqual(new Uint8Array(Buffer.concat(native)), contents);
        const plain: Uint8Array[] = [];
        readZipEntry(bytes, entry, (chunk) => plain.push(chunk), 4096);
        assert.deepEqual(new Uint8Array(Buffer.concat(plain)), contents);
    });

    test('a broken archive says what fflate finds wrong; checksums are not compared', async () => {
        const bytes = cube3mf();
        const [entry] = readZipDirectory(bytes);
        const start = 30 + MODEL.length;
        const broken = bytes.slice();
        broken[start] = 0xff;
        const reason = (() => {
            try {
                readZipEntry(broken, entry, () => {});
            } catch (error) {
                return (error as Error).message;
            }
        })();
        assert.ok(reason);
        await assert.rejects(inspect3mf(broken, 'broken.3mf'), (error: unknown) => {
            assert.ok(error instanceof CliError);
            assert.equal(error.message, `broken.3mf: not a readable 3MF (${reason})`);
            return true;
        });
        await assert.rejects(inspect3mf(bytes.subarray(0, -30), 'cut.3mf'), CliError);

        const crc = bytes.slice();
        crc[14] ^= 1;
        const central = new DataView(crc.buffer).getUint32(crc.length - 6, true);
        crc[central + 16] ^= 1;
        assert.deepEqual(await inspect3mf(crc, 'crc'), await inspect3mf(bytes, 'crc'));
    });
});

describe('cli WebAssembly kernels', () => {
    const logs: string[] = [];
    const context = { log: (message: string) => logs.push(message) };

    test('a missing package means JavaScript, and a broken one says so', async () => {
        const folder = (name: string) => pathToFileURL(join(dir, name) + '/');
        assert.equal(await loadWasmKernels(context, folder('missing')), null);
        assert.deepEqual(logs, []);
        mkdirSync(join(dir, 'broken'));
        writeFileSync(join(dir, 'broken/package.json'), '{"type":"module"}');
        writeFileSync(
            join(dir, 'broken/kromacut_wasm.js'),
            'export function initSync({ module }) { new WebAssembly.Module(module); }'
        );
        writeFileSync(join(dir, 'broken/kromacut_wasm_bg.wasm'), 'not wasm');
        assert.equal(await loadWasmKernels(context, folder('broken')), null);
        assert.match(logs[0], /^Continuing without WebAssembly: /);
    });

    test('export writes its rows with the kernel', { skip: skipWithoutWasm }, async () => {
        // Noise, for more rows than the exporter writes as text.
        const random = seededRandom(2);
        const data = new Uint8ClampedArray(40 * 40 * 4).fill(255);
        for (let i = 0; i < data.length; i += 4) {
            if (random.below(2)) data.set([200, 16, 46], i);
        }
        writeFileSync(join(dir, 'two.png'), encodePng({ width: 40, height: 40, data }));
        // The same class the command line gets, as Node loads a module once.
        const { ZipEntry } = await loadExportKernel();
        const triangles = ZipEntry.prototype.triangles;
        let calls = 0;
        ZipEntry.prototype.triangles = function (count: number) {
            calls++;
            return triangles.call(this, count);
        };
        try {
            const streams = { stdout: () => {}, stderr: () => {} };
            const code = await runCli(['export', 'two.png', '-o', 'two.3mf'], {
                cwd: dir,
                streams,
            });
            assert.equal(code, 0);
        } finally {
            ZipEntry.prototype.triangles = triangles;
        }
        assert.ok(calls > 0);
    });
});
