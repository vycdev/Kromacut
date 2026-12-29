/**
 * The mesh worker builds and exports the same model the page does: its parts match the
 * page-built meshes, and its STL and 3MF files match the page's exports. Messages go through
 * structuredClone with their transfer lists, as postMessage sends them.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import * as THREE from 'three';
import { unzipSync } from 'fflate';
import { parseArgs } from '../cli/args.ts';
import { exportSpec } from '../cli/commands/export.ts';
import { createContext } from '../cli/context.ts';
import { encodePng, type RgbaImage } from '../cli/image.ts';
import { prepareBuild, type PreparedBuild } from '../cli/pipeline.ts';
import { encodeProject, readProjectState } from '../src/lib/projectFile.ts';
import {
    export3mfOptionsFromState,
    modelBuildSettingsFromState,
} from '../src/lib/headlessBuild.ts';
import {
    exportObjectTo3MFBlob,
    KROMACUT_BUILD_EXPORT_MESHES,
    KROMACUT_SOURCE_IMAGE,
} from '../src/lib/export3mf.ts';
import { exportObjectToStlBlob } from '../src/lib/exportStl.ts';
import { buildModelMeshes, type ModelBuildResult } from '../src/lib/modelBuild.ts';
import { createMeshBuildHost } from '../src/lib/meshBuildHost.ts';
import { createMeshBuildClient, MeshWorkerUnavailableError } from '../src/lib/meshBuildClient.ts';
import { isOutOfMemoryError } from '../src/lib/failureMessage.ts';
import {
    meshWorkerSettings,
    type MeshWorkerRequest,
    type MeshWorkerResponse,
} from '../src/lib/meshWorkerProtocol.ts';
import { modelPartMesh } from '../src/lib/modelPartMesh.ts';
import { isMessageCode } from '../src/lib/messageCode.ts';
import { MessageError } from '../src/lib/messageError.ts';
import { formatEnglishMessage } from '../src/lib/i18n.ts';
import type { ModelMeshPart } from '../src/types/modelMesh.ts';
import type { ModelBuildStep } from '../src/lib/modelBuild.ts';
import type { ZipEntryWasm } from '../src/lib/zipEntryWasm.ts';
import { objectWriters } from './helpers/objectWriters.ts';
import { loadExportKernel, skipWithoutWasm } from './helpers/wasmPackage.ts';

let dir = '';

/** A 48×36 image: four color blocks, a ring and a transparent corner. */
function blocks(): RgbaImage {
    const width = 48;
    const height = 36;
    const data = new Uint8ClampedArray(width * height * 4);
    const colors = [
        [30, 40, 120],
        [220, 200, 60],
        [200, 60, 50],
        [240, 240, 235],
    ];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const ring = Math.abs(Math.hypot(x - 24, y - 18) - 9) < 2;
            const [r, g, b] = ring ? colors[3] : colors[Math.min(2, Math.floor(x / 16))];
            data.set([r, g, b, x + y < 5 ? 0 : 255], i);
        }
    }
    return { width, height, data };
}

const filaments = [
    { id: 'black', name: 'Black', color: '#111111', td: 0.06 },
    { id: 'white', name: 'White', color: '#F5F5F5', td: 0.3 },
    { id: 'yellow', name: 'Yellow', color: '#F2C400', td: 0.25 },
    { id: 'red', name: 'Red', color: '#C8102E', td: 0.15 },
    { id: 'blue', name: 'Blue', color: '#1E3C8C', td: 0.1 },
];
const print = { layerHeight: 0.08, slicerFirstLayerHeight: 0.16, pixelSize: 0.2 };

before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'kromacut-mesh-worker-'));
    writeFileSync(join(dir, 'blocks.png'), encodePng(blocks()));
    const image = new Blob([encodePng(blocks())], { type: 'image/png' });
    const projects = {
        'auto.kproj': { paintMode: 'autopaint', filaments },
        'filler.kproj': { paintMode: 'autopaint', filaments, fillerFilamentId: 'red' },
        'base.kproj': {
            paintMode: 'autopaint',
            filaments,
            baseFilamentId: 'white',
            fillerFilamentId: 'red',
        },
    };
    for (const [name, working3D] of Object.entries(projects)) {
        const state = readProjectState({ name, print, working3D });
        const blob = await encodeProject({ state, image });
        writeFileSync(join(dir, name), new Uint8Array(await blob.arrayBuffer()));
    }
});

after(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
});

async function prepare(input: string, ...argv: string[]): Promise<PreparedBuild> {
    const context = createContext({ json: true, quiet: true, cwd: dir });
    const { options } = parseArgs(
        [input, '-o', 'unused.3mf', ...argv],
        exportSpec.options,
        exportSpec.positionals
    );
    return prepareBuild(context, input, options);
}

/** Sends a message as postMessage would: cloned, its transfer list detached. */
function send<T>(message: T, transfer: Transferable[] = []): T {
    return structuredClone(message, { transfer: transfer as Transferable[] });
}

/** A worker host driven in-process. */
function workerHost(options: Parameters<typeof createMeshBuildHost>[1] = {}) {
    const received: MeshWorkerResponse[] = [];
    const host = createMeshBuildHost(
        (message, transfer) => received.push(send(message, transfer)),
        options
    );
    return {
        received,
        handle: (request: MeshWorkerRequest) => host.handle(send(request)),
    };
}

const noYield = { yieldIntervalMs: Infinity, onYield: async () => undefined };

/** The page's build: meshes under a root, as the 3D view's fallback and the CLI make it. */
async function pageBuild(build: PreparedBuild) {
    const result = (await buildModelMeshes(
        {
            data: build.buildPixels,
            width: build.source.image.width,
            height: build.source.image.height,
        },
        build.bounds,
        modelBuildSettingsFromState(build.state),
        { yieldFrame: async () => undefined, meshYield: noYield, exportYield: noYield }
    )) as ModelBuildResult;
    const root = new THREE.Group();
    for (const mesh of result.meshes) root.add(mesh);
    if (result.buildExportMeshes)
        root.userData[KROMACUT_BUILD_EXPORT_MESHES] = result.buildExportMeshes;
    root.userData[KROMACUT_SOURCE_IMAGE] = build.source.image;
    return { root, result };
}

/** The worker's build of the same model. */
async function workerBuild(build: PreparedBuild, worker = workerHost(), id = 1) {
    const settings = meshWorkerSettings(modelBuildSettingsFromState(build.state));
    assert.ok(settings, 'build settings reach the worker');
    await worker.handle({
        type: 'build',
        id,
        image: {
            data: build.buildPixels,
            width: build.source.image.width,
            height: build.source.image.height,
        },
        bounds: build.bounds,
        settings,
    });
    const parts = worker.received.flatMap((message) =>
        message.type === 'part' && message.id === id ? [message.part] : []
    );
    const done = worker.received.find(
        (message) => message.id === id && message.type !== 'part' && message.type !== 'progress'
    );
    return { worker, parts, done };
}

/** Seeded Math.random, so both exports draw the same 3MF UUIDs. */
async function seeded<T>(run: () => Promise<T>): Promise<T> {
    const random = Math.random;
    let state = 0x2545f491;
    Math.random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    try {
        return await run();
    } finally {
        Math.random = random;
    }
}

/** 3MF entries with their random UUIDs blanked; ZIP timestamps are left out. */
async function threeMfEntries(blob: Blob) {
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const decoder = new TextDecoder();
    return Object.fromEntries(
        Object.entries(files).map(([name, bytes]) => [
            name,
            name.endsWith('.png')
                ? Buffer.from(bytes).toString('base64')
                : decoder.decode(bytes).replace(/UUID="[^"]*"/g, 'UUID=""'),
        ])
    );
}

function assertPartsMatchMeshes(parts: ModelMeshPart[], meshes: THREE.Mesh[]) {
    assert.equal(parts.length, meshes.length);
    parts.forEach((part, index) => {
        const mesh = meshes[index];
        const workerMesh = modelPartMesh(part);
        const source = mesh.geometry.userData.kromacutExportGeometry;
        assert.deepEqual(Array.from(part.positions), Array.from(source.positions));
        assert.deepEqual(Array.from(part.indices), Array.from(source.indices));
        assert.deepEqual(workerMesh.userData, mesh.userData);
        const material = mesh.material as THREE.MeshStandardMaterial;
        const workerMaterial = workerMesh.material as THREE.MeshStandardMaterial;
        assert.equal(workerMaterial.color.getHex(), material.color.getHex());
        assert.equal(workerMaterial.opacity, material.opacity);
        assert.equal(workerMaterial.transparent, material.transparent);
        assert.equal(workerMaterial.roughness, material.roughness);
    });
}

async function workerExport(
    worker: ReturnType<typeof workerHost>,
    request: Omit<Extract<MeshWorkerRequest, { type: 'export' }>, 'type'>
) {
    await worker.handle({ type: 'export', ...request });
    const done = worker.received.find(
        (message) =>
            message.id === request.id && (message.type === 'exported' || message.type === 'error')
    );
    if (done?.type === 'error') assert.fail(done.error);
    assert.equal(done?.type, 'exported');
    return done.type === 'exported' ? done : assert.fail();
}

const CASES: Array<{ name: string; input: string; argv: string[]; stl: boolean }> = [
    { name: 'manual relief', input: 'blocks.png', argv: [], stl: true },
    {
        name: 'manual smoothed relief',
        input: 'blocks.png',
        argv: ['--smoothing', 'medium'],
        stl: true,
    },
    { name: 'Auto-paint relief', input: 'auto.kproj', argv: [], stl: true },
    {
        name: 'Auto-paint height dithering',
        input: 'auto.kproj',
        argv: ['--enhanced-match', '--optimizer', 'fast', '--height-dithering'],
        stl: true,
    },
    { name: 'base layer and filler relief', input: 'base.kproj', argv: [], stl: true },
    {
        name: 'relief with swap pauses',
        input: 'base.kproj',
        argv: ['--filament-swaps', 'by-hand'],
        stl: false,
    },
    {
        name: 'Flat Paint with a filler',
        input: 'filler.kproj',
        argv: ['--mode', 'flat-paint'],
        stl: false,
    },
    {
        name: 'per-region Flat Paint, smoothed',
        input: 'auto.kproj',
        argv: ['--mode', 'per-region-flat', '--smoothing', 'minimal'],
        stl: false,
    },
    {
        name: 'multi-head',
        input: 'blocks.png',
        argv: ['-p', 'tpl_bambu-pla-basic', '--mode', 'multi-head', '--heads', '2'],
        stl: false,
    },
    {
        name: 'multi-head with a base layer and filler, smoothed',
        input: 'base.kproj',
        argv: ['--mode', 'multi-head', '--heads', '3', '--smoothing', 'medium'],
        stl: false,
    },
];

describe('mesh worker matches the page', () => {
    for (const { name, input, argv, stl } of CASES) {
        test(`${name}: same parts, same STL and 3MF`, async () => {
            const build = await prepare(input, ...argv);
            if (argv.includes('multi-head')) {
                assert.ok(modelBuildSettingsFromState(build.state).multiHeadPlan, 'routed');
            }
            const page = await pageBuild(build);
            const writers = objectWriters();
            const { worker, parts, done } = await workerBuild(
                build,
                workerHost({
                    loadWasm: loadExportKernel,
                    wasmMinTriangles: 0,
                    wasmWaitMs: 60_000,
                    objectWriters: { ...writers, cores: 4, pieceTriangles: 1 },
                    writersMinTriangles: 0,
                })
            );
            assert.equal(done?.type, 'built');
            if (done?.type !== 'built') return;
            assertPartsMatchMeshes(parts, page.result.meshes);
            assert.deepEqual(done.summary.layerMetrics.length, page.result.layerMetrics.length);
            assert.deepEqual(done.summary.fillerSummary, page.result.fillerSummary);
            assert.equal(done.summary.slabHeight, page.result.slabHeight);
            assert.equal(done.summary.exportsSolids, !!page.result.buildExportMeshes);

            const options = export3mfOptionsFromState(build.state);
            const image = build.source.image;
            const pageThreeMf = await seeded(() => exportObjectTo3MFBlob(page.root, options));
            const pageEntries = await threeMfEntries(pageThreeMf);
            const ways = [{ wasm: false }, { wasm: true }, { wasm: true, writers: true }];
            for (const [i, way] of (skipWithoutWasm ? ways.slice(0, 1) : ways).entries()) {
                const exported: Awaited<ReturnType<typeof workerExport>> = await seeded(() =>
                    workerExport(worker, {
                        id: 4 + i,
                        buildId: 1,
                        format: '3mf',
                        parts: done.summary.exportsSolids ? [] : parts,
                        options,
                        sourceImage: {
                            width: image.width,
                            height: image.height,
                            data: image.data.slice(),
                        },
                        ...way,
                    })
                );
                assert.equal(exported.fallbackReason, undefined);
                assert.deepEqual(await threeMfEntries(exported.blob), pageEntries);
            }
            if (!skipWithoutWasm) {
                // Export solids are made while they are written, and swap pauses need one object.
                const shared = !done.summary.exportsSolids && !argv.includes('by-hand');
                assert.equal(writers.started.length > 0, shared);
            }

            if (stl) {
                const pageStl = await exportObjectToStlBlob(page.root);
                const exported = await workerExport(worker, {
                    id: 3,
                    buildId: 1,
                    format: 'stl',
                    parts,
                });
                assert.deepEqual(
                    new Uint8Array(await exported.blob.arrayBuffer()),
                    new Uint8Array(await pageStl.arrayBuffer())
                );
                if (!argv.includes('--smoothing'))
                    assert.ok(exported.stlStats, 'compact STL stats come back');
            }
        });
    }
});

describe('mesh worker builds', () => {
    test('a 3MF is still written when the WebAssembly kernel fails to load', async () => {
        const retired: string[] = [];
        for (const [loadWasm, reason] of [
            [async () => null, /no WebAssembly kernels/],
            [() => Promise.reject(new Error('404')), /404/],
            [async () => ({ memory: {} as WebAssembly.Memory }), /no export kernel/],
        ] as const) {
            const build = await prepare('blocks.png');
            const { worker, parts } = await workerBuild(
                build,
                workerHost({
                    loadWasm,
                    retireWasm: (why) => retired.push(why),
                    wasmMinTriangles: 0,
                })
            );
            const request = { buildId: 1, format: '3mf', parts, sourceImage: null } as const;
            const js = await seeded(() => workerExport(worker, { ...request, id: 2 }));
            const wasm = await seeded(() =>
                workerExport(worker, { ...request, id: 3, wasm: true })
            );
            assert.equal(js.fallbackReason, undefined);
            assert.match(wasm.fallbackReason!, reason);
            assert.deepEqual(await threeMfEntries(wasm.blob), await threeMfEntries(js.blob));
        }
        assert.equal(retired.length, 1, 'only kernels that ran are retired');
    });

    test('a small 3MF does not load the kernel, in any layout', async () => {
        let loads = 0;
        const loadWasm = async () => {
            loads++;
            return null;
        };
        for (const argv of [[], ['--mode', 'flat-paint']]) {
            const { worker, parts, done } = await workerBuild(
                await prepare('auto.kproj', ...argv),
                workerHost({ loadWasm })
            );
            assert.ok(done?.type === 'built' && done.summary.exportsSolids === argv.length > 0);
            const { fallbackReason } = await workerExport(worker, {
                id: 2,
                buildId: 1,
                format: '3mf',
                parts: argv.length > 0 ? [] : parts,
                sourceImage: null,
                wasm: true,
            });
            assert.deepEqual([loads, fallbackReason], [0, undefined]);
        }
    });

    test('an export does not wait for a kernel that is still loading', async () => {
        const build = await prepare('base.kproj', '--mode', 'per-region-flat');
        const { worker, done } = await workerBuild(
            build,
            workerHost({ loadWasm: () => new Promise(() => {}), wasmMinTriangles: 0 })
        );
        assert.ok(done?.type === 'built' && done.summary.exportsSolids);
        const threeMf = (id: number, wasm: boolean) =>
            seeded(() =>
                workerExport(worker, {
                    id,
                    buildId: 1,
                    format: '3mf',
                    parts: [],
                    sourceImage: null,
                    wasm,
                })
            );
        const js = await threeMf(2, false);
        const wasm = await threeMf(3, true);
        assert.equal(wasm.fallbackReason, undefined);
        assert.deepEqual(await threeMfEntries(wasm.blob), await threeMfEntries(js.blob));
    });

    test('a build gets the kernel ready only when an export could use it', async () => {
        const build = await prepare('blocks.png');
        const settings = meshWorkerSettings(modelBuildSettingsFromState(build.state))!;
        const loadsFor = async (wasm: boolean, wasmMinTriangles: number) => {
            let loads = 0;
            const worker = workerHost({
                wasmMinTriangles,
                loadWasm: () => {
                    loads++;
                    return Promise.reject(new Error('offline'));
                },
            });
            await worker.handle({
                type: 'build',
                id: 1,
                image: {
                    data: build.buildPixels,
                    width: build.source.image.width,
                    height: build.source.image.height,
                },
                bounds: build.bounds,
                settings,
                wasm,
            });
            assert.equal(worker.received.at(-1)?.type, 'built', 'a failed load is not reported');
            return loads;
        };
        assert.equal(await loadsFor(true, 1), 1);
        assert.equal(await loadsFor(false, 1), 0);
        assert.equal(await loadsFor(true, Infinity), 0);
    });

    test('a newer build stops the one before it', async () => {
        const build = await prepare('auto.kproj', '--smoothing', 'medium');
        const settings = meshWorkerSettings(modelBuildSettingsFromState(build.state))!;
        const worker = workerHost({ yieldIntervalMs: 0 });
        const request = (id: number): MeshWorkerRequest => ({
            type: 'build',
            id,
            image: {
                data: build.buildPixels,
                width: build.source.image.width,
                height: build.source.image.height,
            },
            bounds: build.bounds,
            settings,
        });
        const first = worker.handle(request(1));
        const second = worker.handle(request(2));
        await Promise.all([first, second]);
        const outcome = (id: number) =>
            worker.received.find((m) => m.id === id && m.type !== 'part' && m.type !== 'progress')
                ?.type;
        assert.equal(outcome(1), 'cancelled');
        assert.equal(outcome(2), 'built');
    });

    test('a slab 3MF fails clearly once its build is released', async () => {
        const build = await prepare('auto.kproj', '--mode', 'flat-paint');
        const { worker } = await workerBuild(build);
        await worker.handle({ type: 'release', buildId: 1 });
        await worker.handle({ type: 'export', id: 2, buildId: 1, format: '3mf', parts: [] });
        const done = worker.received.find((m) => m.id === 2);
        assert.equal(done?.type, 'error');
        assert.match(done?.type === 'error' ? done.error : '', /no longer available/);
    });

    test('a slab 3MF still exports after the build meant to replace it is canceled', async () => {
        const build = await prepare('auto.kproj', '--mode', 'flat-paint');
        const { worker } = await workerBuild(build);
        const next = worker.handle({
            type: 'build',
            id: 2,
            image: {
                data: build.buildPixels,
                width: build.source.image.width,
                height: build.source.image.height,
            },
            bounds: build.bounds,
            settings: meshWorkerSettings(modelBuildSettingsFromState(build.state))!,
        });
        await worker.handle({ type: 'cancel', id: 2 });
        await next;
        assert.ok(worker.received.some((m) => m.id === 2 && m.type === 'cancelled'));
        await workerExport(worker, { id: 3, buildId: 1, format: '3mf', parts: [] });

        // Also when the new model was done and only its wireframe was still being drawn.
        await workerBuild(build, worker, 4);
        await worker.handle({ type: 'release', buildId: 4 });
        await workerExport(worker, { id: 5, buildId: 1, format: '3mf', parts: [] });
    });

    test('build errors come back as errors', async () => {
        const build = await prepare('base.kproj', '--mode', 'multi-head', '--heads', '3');
        const settings = modelBuildSettingsFromState(build.state);
        // A plan that does not cover the image's colors.
        settings.multiHeadPlan!.colorLayerFilaments.clear();
        const worker = workerHost();
        await worker.handle({
            type: 'build',
            id: 1,
            image: {
                data: build.buildPixels,
                width: build.source.image.width,
                height: build.source.image.height,
            },
            bounds: build.bounds,
            settings: meshWorkerSettings(settings)!,
        });
        assert.equal(worker.received.at(-1)?.type, 'error');
    });

    test('an error with a message code keeps its code', async () => {
        const worker = workerHost();
        await worker.handle({ type: 'export', id: 1, buildId: 0, format: 'stl', parts: [] });
        assert.deepEqual(worker.received.at(-1), {
            type: 'error',
            id: 1,
            error: 'No meshes found to export',
            errorCode: { key: 'messages:files.noStlMeshes' },
        });
    });
});

/** Kernels that are never asked to write such a small model. */
const loadStub = async (): Promise<ZipEntryWasm> => ({
    memory: new WebAssembly.Memory({ initial: 1 }),
});

/** A Worker stand-in that runs the host in-process, cloning messages both ways. */
class FakeWorker {
    onmessage: ((event: MessageEvent<MeshWorkerResponse>) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    terminated = false;
    readonly received: string[] = [];
    private readonly host: ReturnType<typeof createMeshBuildHost>;
    constructor(options: Parameters<typeof createMeshBuildHost>[1] = {}) {
        this.host = createMeshBuildHost((message, transfer) => {
            const data = send(message, transfer);
            queueMicrotask(() => {
                if (!this.terminated) {
                    this.onmessage?.({ data } as MessageEvent<MeshWorkerResponse>);
                }
            });
        }, options);
    }
    postMessage(message: MeshWorkerRequest, transfer: Transferable[] = []) {
        this.received.push(message.type);
        void this.host.handle(send(message, transfer));
    }
    terminate() {
        this.terminated = true;
    }
}

describe('mesh build client', () => {
    test('builds, hands over parts and exports through a worker', async () => {
        const build = await prepare('blocks.png');
        const client = createMeshBuildClient(() => new FakeWorker() as unknown as Worker);
        const parts: ModelMeshPart[] = [];
        const progress: number[] = [];
        const result = await client.build(
            {
                data: build.buildPixels,
                width: build.source.image.width,
                height: build.source.image.height,
            },
            build.bounds,
            modelBuildSettingsFromState(build.state),
            { onPart: (part) => parts.push(part), onProgress: (value) => progress.push(value) }
        );
        assert.ok(result);
        assert.ok(parts.length > 0);
        assert.ok(parts.every((part) => part.positions.length > 0 && part.indices.length > 0));
        const stl = await client.export({ buildId: result.buildId, format: 'stl', parts });
        const page = await pageBuild(build);
        assert.deepEqual(
            new Uint8Array(await stl.arrayBuffer()),
            new Uint8Array(await (await exportObjectToStlBlob(page.root)).arrayBuffer())
        );
        // The preview keeps its buffers after the export copied them.
        assert.ok(parts.every((part) => part.positions.length > 0));
        client.dispose();
    });

    test('an index list that parts share goes to the worker once', async (t) => {
        const { parts } = await workerBuild(await prepare('blocks.png'));
        const [part] = parts;
        const above = {
            ...part,
            positions: part.positions.map((v, i) => (i % 3 === 2 ? v + 9 : v)),
        };
        const transfers: number[] = [];
        const received: ModelMeshPart[][] = [];
        class RecordingWorker extends FakeWorker {
            postMessage(message: MeshWorkerRequest, transfer: Transferable[] = []) {
                transfers.push(transfer.length);
                const data = send(message, transfer);
                if (data.type === 'export') received.push(data.parts);
                super.postMessage(data);
            }
        }
        const client = createMeshBuildClient(() => new RecordingWorker() as unknown as Worker);
        t.after(() => client.dispose());
        const write = async (indices: ModelMeshPart['indices']) =>
            threeMfEntries(
                await client.export({
                    buildId: 1,
                    format: '3mf',
                    parts: [part, { ...above, indices }],
                })
            );
        const shared = await write(part.indices);
        assert.deepEqual(shared, await write(Uint32Array.from(part.indices)));
        assert.deepEqual(transfers, [3, 4]);
        assert.equal(received[0][0].indices, received[0][1].indices);
        assert.ok(part.indices.length > 0, 'the preview keeps its list');
    });

    /** A client that takes a new worker for every 3MF after a build, and the workers it started. */
    function replacingClient(loadWasm: () => Promise<ZipEntryWasm | null>) {
        const workers: FakeWorker[] = [];
        const client = createMeshBuildClient(
            () => {
                const worker = new FakeWorker({ loadWasm });
                workers.push(worker);
                return worker as unknown as Worker;
            },
            { freshWorkerTriangles: 0, freshWorkerWaitMs: 50 }
        );
        const build = async (input: string, ...argv: string[]) => {
            const prepared = await prepare(input, ...argv);
            const parts: ModelMeshPart[] = [];
            const result = await client.build(
                {
                    data: prepared.buildPixels,
                    width: prepared.source.image.width,
                    height: prepared.source.image.height,
                },
                prepared.bounds,
                modelBuildSettingsFromState(prepared.state),
                { onPart: (part) => parts.push(part) }
            );
            assert.ok(result);
            return { buildId: result.buildId, parts: result.exportsSolids ? [] : parts };
        };
        const threeMf = async (job: Awaited<ReturnType<typeof build>>) =>
            threeMfEntries(await client.export({ ...job, format: '3mf', wasm: true }));
        return { client, workers, build, threeMf };
    }

    test('a large 3MF moves to a new worker, which frees what the build used', async (t) => {
        const { client, workers, build, threeMf } = replacingClient(loadStub);
        t.after(() => client.dispose());
        const model = await build('blocks.png');
        const first = await threeMf(model);
        assert.deepEqual(
            workers.map((worker) => [worker.terminated, worker.received]),
            [
                [true, ['build']],
                [false, ['warm', 'export']],
            ]
        );
        assert.deepEqual(await threeMf(model), first);
        assert.equal(workers.length, 2, 'that worker has built nothing');

        // A slab build keeps its export solids in the worker, so its worker stays.
        const slab = await build('auto.kproj', '--mode', 'flat-paint');
        assert.notEqual(slab.buildId, model.buildId);
        await threeMf(slab);
        assert.deepEqual(await threeMf(model), first);
        assert.equal(workers.length, 2);
        client.release(slab.buildId);
        assert.deepEqual(await threeMf(model), first);
        assert.deepEqual(
            workers.map((worker) => worker.terminated),
            [true, true, false]
        );
    });

    test('the old worker writes a large 3MF when a new one is not ready', async (t) => {
        for (const loadWasm of [
            () => new Promise<null>(() => {}),
            () => Promise.reject(new Error('404')),
            async () => null,
        ]) {
            const { client, workers, build, threeMf } = replacingClient(loadWasm);
            t.after(() => client.dispose());
            assert.ok((await threeMf(await build('blocks.png')))['3D/3dmodel.model']);
            assert.deepEqual(
                workers.map((worker) => worker.terminated),
                [false, true]
            );
            assert.ok(workers[0].received.includes('export'));
        }
    });

    test('closing the client leaves no new worker behind', async () => {
        const { client, workers, build, threeMf } = replacingClient(() => new Promise(() => {}));
        const model = await build('blocks.png');
        const exported = threeMf(model);
        client.dispose();
        await assert.rejects(exported, MeshWorkerUnavailableError);
        assert.deepEqual(
            workers.map((worker) => worker.terminated),
            [true, true]
        );
    });

    test('3MF requests bounded canvas bands and survives a read failure on either pass', async (t) => {
        const { parts } = await workerBuild(await prepare('blocks.png'));
        const client = createMeshBuildClient(() => new FakeWorker() as unknown as Worker);
        t.after(() => client.dispose());
        const width = 16384;
        const height = 65;
        const data = new Uint8ClampedArray(width * height * 4).fill(255);
        data[width * 64 * 4] = 33;
        const job = { buildId: 1, format: '3mf' as const, parts };
        const expected = await threeMfEntries(
            await client.export({
                ...job,
                // A kernel cannot be sent to a worker, so the client leaves it out.
                options: { wasm: { memory: new WebAssembly.Memory({ initial: 1 }) } },
                sourceImage: { width, height, data: data.slice() },
            })
        );
        const requests: [number, number][] = [];
        const exportRows = async (failAt?: number) => {
            requests.length = 0;
            return threeMfEntries(
                await client.export({
                    ...job,
                    sourceImage: {
                        width,
                        height,
                        readRows(y, rows) {
                            requests.push([y, rows]);
                            if (requests.length === failAt)
                                throw new RangeError('canvas read failed');
                            return data.subarray(y * width * 4, (y + rows) * width * 4);
                        },
                    },
                })
            );
        };
        assert.deepEqual(await exportRows(), expected);
        assert.deepEqual(requests, [
            [0, 64],
            [64, 1],
            [0, 64],
            [64, 1],
        ]);
        t.mock.method(console, 'warn', () => {});
        const withoutImage = await threeMfEntries(
            await client.export({ ...job, sourceImage: null })
        );
        assert.deepEqual(await exportRows(1), withoutImage);
        const partial = await exportRows(4);
        assert.ok(expected['Metadata/kromacut-source.png']);
        delete expected['Metadata/kromacut-source.png'];
        assert.deepEqual(partial, expected, 'a late failure keeps the thumbnails and the model');
    });

    test('build steps arrive as message codes', async () => {
        const build = await prepare('blocks.png');
        const client = createMeshBuildClient(() => new FakeWorker() as unknown as Worker);
        const steps: ModelBuildStep[] = [];
        const result = await client.build(
            {
                data: build.buildPixels,
                width: build.source.image.width,
                height: build.source.image.height,
            },
            build.bounds,
            modelBuildSettingsFromState(build.state),
            { onStep: (step) => steps.push(step) }
        );
        assert.ok(result);
        assert.ok(steps.length > 0);
        for (const step of steps) {
            assert.ok(isMessageCode(step.stepLabel), JSON.stringify(step));
            assert.doesNotMatch(
                formatEnglishMessage(step.stepLabel),
                /\{\{|:runtime\.|:progress\./
            );
        }
        // The worker sends the latest step every 33 ms and the last one when a part is done.
        assert.equal(
            formatEnglishMessage(steps.at(-1)!.stepLabel),
            'Layer 4 of 4: Layer mesh complete'
        );
        client.dispose();
    });

    test('a failed job keeps its message code and is not a worker failure', async () => {
        const client = createMeshBuildClient(() => new FakeWorker() as unknown as Worker);
        await assert.rejects(client.export({ buildId: 0, format: 'stl', parts: [] }), (error) => {
            assert.ok(error instanceof MessageError);
            assert.ok(!(error instanceof MeshWorkerUnavailableError));
            assert.equal(error.message, 'No meshes found to export');
            assert.deepEqual(error.code, { key: 'messages:files.noStlMeshes' });
            return true;
        });
        client.dispose();
    });

    test('a newer build resolves the older one with null', async () => {
        const build = await prepare('blocks.png');
        const client = createMeshBuildClient(() => new FakeWorker() as unknown as Worker);
        const image = {
            data: build.buildPixels,
            width: build.source.image.width,
            height: build.source.image.height,
        };
        const settings = modelBuildSettingsFromState(build.state);
        const first = client.build(image, build.bounds, settings);
        const second = client.build(image, build.bounds, settings);
        assert.equal(await first, null);
        assert.ok(await second);
        client.cancel();
        client.dispose();
    });

    test('settings a worker cannot rebuild are refused, so the page builds instead', async () => {
        const build = await prepare('blocks.png');
        const client = createMeshBuildClient(() => new FakeWorker() as unknown as Worker);
        const settings = {
            ...modelBuildSettingsFromState(build.state),
            filler: { filamentId: 'red', hex: '#C8102E', hiddenLayers: () => 0 },
        };
        await assert.rejects(
            client.build(
                {
                    data: build.buildPixels,
                    width: build.source.image.width,
                    height: build.source.image.height,
                },
                build.bounds,
                settings as never
            ),
            MeshWorkerUnavailableError
        );
        client.dispose();
    });

    test('a part the page cannot show fails the build', async () => {
        const build = await prepare('blocks.png');
        const client = createMeshBuildClient(() => new FakeWorker() as unknown as Worker);
        await assert.rejects(
            client.build(
                {
                    data: build.buildPixels,
                    width: build.source.image.width,
                    height: build.source.image.height,
                },
                build.bounds,
                modelBuildSettingsFromState(build.state),
                {
                    onPart: () => {
                        throw new Error('Injected preview failure');
                    },
                }
            ),
            /Injected preview failure/
        );
        client.dispose();
    });

    test('a worker that cannot start is reported as unavailable', async () => {
        const build = await prepare('blocks.png');
        const client = createMeshBuildClient(() => {
            throw new Error('no workers here');
        });
        await assert.rejects(
            client.build(
                {
                    data: build.buildPixels,
                    width: build.source.image.width,
                    height: build.source.image.height,
                },
                build.bounds,
                modelBuildSettingsFromState(build.state)
            ),
            MeshWorkerUnavailableError
        );
    });

    test('a worker out of memory fails the job instead of moving it onto the page', async () => {
        class OutOfMemoryWorker extends FakeWorker {
            postMessage() {
                queueMicrotask(() =>
                    this.onerror?.({
                        message: 'Uncaught RangeError: Array buffer allocation failed',
                        preventDefault() {},
                    } as ErrorEvent)
                );
            }
        }
        const client = createMeshBuildClient(() => new OutOfMemoryWorker() as unknown as Worker);
        await assert.rejects(client.export({ buildId: 0, format: 'stl', parts: [] }), (error) => {
            assert.ok(!(error instanceof MeshWorkerUnavailableError));
            assert.ok(isOutOfMemoryError(error));
            return true;
        });
        client.dispose();
    });
});
