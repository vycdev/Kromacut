/**
 * The mesh worker's side of {@link MeshWorkerRequest}: builds the model's part buffers and
 * writes STL/3MF exports, posting progress, finished parts and results. Kept out of the worker
 * file so tests can drive it in Node.
 */
import { yieldToEventLoop } from './yield.ts';
import type { ExportMesh, ExportModel, ModelMeshPart } from '../types/modelMesh.ts';
import { exportModelTo3MFBlob } from './export3mf.ts';
import { exportModelToStlBlob, type CompactStlStats } from './exportStl.ts';
import { buildModelParts, type ModelBuildStep } from './modelBuild.ts';
import { workerErrorFields } from './messageError.ts';
import { exportMeshFromPart } from './modelPartMesh.ts';
import {
    ObjectWriterError,
    writeObjectsInWorkers,
    type ObjectWritersOptions,
} from './objectWriters.ts';
import {
    modelBuildSettings,
    type MeshImagePort,
    type MeshWorkerRequest,
    type MeshWorkerResponse,
} from './meshWorkerProtocol.ts';
import type { RgbaRowSource } from './png.ts';
import type { ZipEntryWasm } from './zipEntryWasm.ts';

/** PNG passes read sequentially, so there is at most one outstanding request on this port. */
function remoteImage({ width, height, port }: MeshImagePort): RgbaRowSource {
    return {
        width,
        height,
        readRows(y, rows) {
            return new Promise<Uint8ClampedArray>((resolve, reject) => {
                const fail = () => reject(new Error('Could not read the model image'));
                port.onmessageerror = fail;
                port.onmessage = ({ data }) => (data ? resolve(data) : fail());
                port.postMessage({ y, rows });
            });
        },
    };
}

export type MeshWorkerPost = (message: MeshWorkerResponse, transfer?: Transferable[]) => void;

export interface MeshBuildHostOptions {
    /** Lets queued messages (a newer build, a cancel) run; the worker posts to itself. */
    yieldToEvents?: () => Promise<void>;
    /** How long meshers run between yields; 16 ms by default. */
    yieldIntervalMs?: number;
    /** Shortest time between progress messages. */
    progressIntervalMs?: number;
    now?: () => number;
    /** Loads the WebAssembly kernels, or null when this build has none. */
    loadWasm?: () => Promise<ZipEntryWasm | null>;
    /** Stops `loadWasm` from handing out kernels that failed while running. */
    retireWasm?: (reason: string) => void;
    /** Models with fewer triangles than this are written in JavaScript. */
    wasmMinTriangles?: number;
    /** How long an export waits for kernels that are still loading. */
    wasmWaitMs?: number;
    /** Workers that write a large 3MF's objects at once; none without this. */
    objectWriters?: ObjectWritersOptions;
    /** Gets the workers' script ready once a build large enough for them is finished. */
    preloadObjectWriter?: () => void;
    /** Models with fewer triangles than this are written in this worker alone. */
    writersMinTriangles?: number;
}

/**
 * Loading the WebAssembly module takes longer than it saves on a smaller model: about 10 ms, once,
 * while JavaScript needs about 1 ms per 1,000 triangles and the kernel half of that.
 */
const WASM_MIN_TRIANGLES = 50_000;

/**
 * The kernels start loading when a build finishes, so they are nearly always there by the time it
 * is downloaded. On a stalled connection the export starts in JavaScript instead of waiting.
 */
const WASM_WAIT_MS = 100;

/**
 * Starting more workers takes as long as it saves on a model of 50,000 triangles. From here on it is
 * faster even with one extra worker, which needs no pauses for messages.
 */
const WRITERS_MIN_TRIANGLES = 150_000;

/**
 * A part with buffers of its own to transfer. Meshers may share index arrays between parts,
 * and slab masks stay with the worker for the export solids, so everything is copied; the copy
 * costs the worker, not the page.
 */
function transferablePart(part: ModelMeshPart): { part: ModelMeshPart; transfer: Transferable[] } {
    const positions = new Float32Array(part.positions);
    const indices = Uint32Array.from(part.indices);
    const transfer: Transferable[] = [positions.buffer, indices.buffer];
    let exportLayer = part.exportLayer;
    if (exportLayer) {
        const { activePixels, ...layer } = exportLayer;
        exportLayer = layer;
        // Only relief layers' STL reads the mask: compact or smoothed solids.
        if (activePixels && (layer.compactHeightfield !== false || layer.smoothReliefStrength)) {
            const mask =
                activePixels instanceof Uint8Array
                    ? activePixels.slice()
                    : Uint8Array.from(activePixels, (value) => (value ? 1 : 0));
            exportLayer.activePixels = mask;
            transfer.push(mask.buffer);
        }
    }
    return {
        part: {
            positions,
            indices,
            ...(exportLayer ? { exportLayer } : {}),
            material: part.material,
            userData: part.userData,
        },
        transfer,
    };
}

export function createMeshBuildHost(post: MeshWorkerPost, options: MeshBuildHostOptions = {}) {
    const yieldToEvents = options.yieldToEvents ?? yieldToEventLoop;
    const progressIntervalMs = options.progressIntervalMs ?? 33;
    const now = options.now ?? (() => performance.now());
    let currentBuild = 0;
    /**
     * What each slab build keeps for its 3MF export solids, until the page releases it. The page
     * goes back to an older model when the build replacing it is canceled.
     */
    const retained = new Map<
        number,
        {
            buildExportMeshes: ExportModel['buildExportMeshes'];
            /** In the preview parts, about as many as the export solids will have. */
            triangles: number;
        }
    >();

    /** One export at a time has writers, so a second one cannot double their memory. */
    let writersBusy = false;

    const largeEnoughForWasm = (triangles: number) =>
        triangles >= (options.wasmMinTriangles ?? WASM_MIN_TRIANGLES);

    const largeEnoughForWriters = (triangles: number) =>
        triangles >= (options.writersMinTriangles ?? WRITERS_MIN_TRIANGLES);

    /** The kernels, null when this build has none, or undefined while they are still loading. */
    async function promptWasm(loadWasm: () => Promise<ZipEntryWasm | null>) {
        let giveUp = () => {};
        const late = new Promise<undefined>((resolve) => (giveUp = () => resolve(undefined)));
        const timer = setTimeout(giveUp, options.wasmWaitMs ?? WASM_WAIT_MS);
        try {
            return await Promise.race([loadWasm(), late]);
        } finally {
            clearTimeout(timer);
        }
    }

    const throttled = <T>(send: (value: T) => void) => {
        let last = -Infinity;
        let pending: T | undefined;
        return {
            push(value: T) {
                pending = value;
                if (now() - last < progressIntervalMs) return;
                last = now();
                send(value);
                pending = undefined;
            },
            flush() {
                if (pending === undefined) return;
                send(pending);
                pending = undefined;
            },
        };
    };

    async function build(request: Extract<MeshWorkerRequest, { type: 'build' }>) {
        const { id } = request;
        currentBuild = id;
        const isCurrent = () => currentBuild === id;
        let step: ModelBuildStep | undefined;
        let progress: number | undefined;
        let triangles = 0;
        const report = throttled<true>(() => post({ type: 'progress', id, progress, step }));
        try {
            const result = await buildModelParts(
                request.image,
                request.bounds,
                modelBuildSettings(request.settings),
                {
                    isCurrent,
                    yieldFrame: yieldToEvents,
                    meshYield: {
                        yieldIntervalMs: options.yieldIntervalMs ?? 16,
                        onYield: yieldToEvents,
                    },
                    exportYield: { yieldIntervalMs: 50, onYield: yieldToEvents },
                    onStep: (next) => {
                        step = next;
                        report.push(true);
                    },
                    onProgress: (next) => {
                        progress = next;
                        report.push(true);
                    },
                    onPart: (part) => {
                        report.flush();
                        triangles += part.indices.length / 3;
                        const message = transferablePart(part);
                        post({ type: 'part', id, part: message.part }, message.transfer);
                    },
                }
            );
            if (!result || !isCurrent()) {
                post({ type: 'cancelled', id });
                return;
            }
            report.flush();
            if (result.buildExportMeshes) {
                retained.set(id, { buildExportMeshes: result.buildExportMeshes, triangles });
            }
            post({
                type: 'built',
                id,
                summary: {
                    slabHeight: result.slabHeight,
                    layerMetrics: result.layerMetrics,
                    fillerSummary: result.fillerSummary,
                    exportsSolids: !!result.buildExportMeshes,
                },
            });
            if (request.wasm && largeEnoughForWasm(triangles)) {
                // An export reports a failure; until then nothing needs the kernels.
                options.loadWasm?.().catch(() => {});
                if (largeEnoughForWriters(triangles) && !result.buildExportMeshes) {
                    options.preloadObjectWriter?.();
                }
            }
        } catch (error) {
            post({ type: 'error', id, ...workerErrorFields(error) });
        } finally {
            if (currentBuild === id) currentBuild = 0;
        }
    }

    async function exportModel(request: Extract<MeshWorkerRequest, { type: 'export' }>) {
        const { id, sourceImage } = request;
        const progress = throttled<number>((value) =>
            post({ type: 'exportProgress', id, progress: value })
        );
        const zip = throttled<{ percent: number; currentFile?: string | null }>((value) =>
            post({ type: 'exportProgress', id, zip: value })
        );
        try {
            const meshes: ExportMesh[] = request.parts.map(exportMeshFromPart);
            let blob: Blob;
            let stlStats: CompactStlStats | undefined;
            let fallbackReason: string | undefined;
            if (request.format === 'stl') {
                blob = await exportModelToStlBlob({ meshes }, (value) => progress.push(value), {
                    onStats: (stats) => (stlStats = stats),
                });
            } else {
                const model: ExportModel = {
                    meshes,
                    sourceImage:
                        sourceImage && 'port' in sourceImage
                            ? remoteImage(sourceImage)
                            : (sourceImage ?? undefined),
                };
                const slabBuild = retained.get(request.buildId);
                if (slabBuild) {
                    model.buildExportMeshes = slabBuild.buildExportMeshes;
                } else if (meshes.length === 0) {
                    throw new Error('The model to export is no longer available');
                }
                let wasm: ZipEntryWasm | null = null;
                const triangles =
                    slabBuild?.triangles ??
                    request.parts.reduce((sum, part) => sum + part.indices.length / 3, 0);
                if (request.wasm && largeEnoughForWasm(triangles) && options.loadWasm) {
                    try {
                        const loaded = await promptWasm(options.loadWasm);
                        if (loaded === null) {
                            fallbackReason = 'this build has no WebAssembly kernels';
                        }
                        wasm = loaded ?? null;
                    } catch (error) {
                        fallbackReason = error instanceof Error ? error.message : String(error);
                    }
                }
                const { objectWriters } = options;
                const useWriters = request.writers && wasm && largeEnoughForWriters(triangles);
                blob = await exportModelTo3MFBlob(model, {
                    ...request.options,
                    wasm,
                    writeObjects:
                        objectWriters && useWriters
                            ? async (objects, onProgress) => {
                                  if (writersBusy) return null;
                                  writersBusy = true;
                                  try {
                                      return await writeObjectsInWorkers(
                                          objects,
                                          objectWriters,
                                          onProgress
                                      );
                                  } finally {
                                      writersBusy = false;
                                  }
                              }
                            : undefined,
                    onWasmFailure: (reason) => {
                        fallbackReason = reason;
                        options.retireWasm?.(reason);
                    },
                    ...(sourceImage === null ? { sourceImage: null } : {}),
                    onProgress: (value) => progress.push(value),
                    onZipProgress: (value) => zip.push(value),
                });
            }
            progress.flush();
            zip.flush();
            post({
                type: 'exported',
                id,
                blob,
                ...(stlStats ? { stlStats } : {}),
                ...(fallbackReason ? { fallbackReason } : {}),
            });
        } catch (error) {
            if (error instanceof ObjectWriterError) {
                post({ type: 'writersFailed', id, reason: error.message });
                return;
            }
            post({ type: 'error', id, ...workerErrorFields(error) });
        } finally {
            if (sourceImage && 'port' in sourceImage) sourceImage.port.close();
        }
    }

    /** An export that asked for this finds its kernels loaded; without them it would be slow. */
    async function warm(id: number) {
        try {
            if (!(await options.loadWasm?.())) throw new Error('this build has no kernels');
            post({ type: 'warm', id });
        } catch (error) {
            post({ type: 'error', id, ...workerErrorFields(error) });
        }
    }

    return {
        handle(request: MeshWorkerRequest): Promise<void> {
            switch (request.type) {
                case 'build':
                    return build(request);
                case 'cancel':
                    if (currentBuild === request.id) currentBuild = 0;
                    // It may have finished just before, unseen by the page.
                    retained.delete(request.id);
                    return Promise.resolve();
                case 'export':
                    return exportModel(request);
                case 'release':
                    retained.delete(request.buildId);
                    return Promise.resolve();
                case 'warm':
                    return warm(request.id);
            }
        },
    };
}
