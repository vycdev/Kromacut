/**
 * The page's side of the mesh worker: starts builds (a newer one cancels the one before it),
 * forwards their progress and finished parts, and runs STL/3MF exports in the worker.
 */
import type { ModelMeshPart } from '../types/modelMesh.ts';
import { publishStlStats } from './exportStl.ts';
import type { Export3MFOptions } from './export3mf.ts';
import type {
    ModelBuildBounds,
    ModelBuildImage,
    ModelBuildSettings,
    ModelBuildStep,
} from './modelBuild.ts';
import {
    meshWorkerSettings,
    type MeshImagePort,
    type MeshWorker3mfOptions,
    type MeshWorkerBuildSummary,
    type MeshWorkerRequest,
    type MeshWorkerResponse,
} from './meshWorkerProtocol.ts';
import { errorFromWorker } from './messageError.ts';
import type { RgbaImage, RgbaPixels, RgbaRowSource } from './png.ts';
import { createWorkerClient } from './workerClient.ts';
import { isOutOfMemoryError } from './failureMessage.ts';

let warnedFallback = false;

/** The worker could not run this job; the caller can do it on the page instead. */
export class MeshWorkerUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'MeshWorkerUnavailableError';
    }
}

export interface MeshWorkerBuildCallbacks {
    onStep?: (step: ModelBuildStep) => void;
    onProgress?: (progress: number) => void;
    /** Each finished part, in the order the 3D view adds it to the scene. */
    onPart?: (part: ModelMeshPart) => void;
}

export interface MeshWorkerBuild extends MeshWorkerBuildSummary {
    buildId: number;
}

export interface MeshWorkerExport {
    buildId: number;
    format: 'stl' | '3mf';
    /** The preview parts to write; a slab 3MF writes the build's own solids. */
    parts: ModelMeshPart[];
    options?: Export3MFOptions;
    /** The image a 3MF stores and makes thumbnails from; null leaves it out. */
    sourceImage?: RgbaPixels | null;
    /** Write a 3MF with the WebAssembly kernel if it loads. */
    wasm?: boolean;
    onProgress?: (progress: number) => void;
    onZipProgress?: (progress: { percent: number; currentFile?: string | null }) => void;
}

export interface MeshBuildClient {
    /** Resolves null when a newer build or {@link cancel} replaced it. */
    build(
        image: ModelBuildImage,
        bounds: ModelBuildBounds,
        settings: ModelBuildSettings,
        callbacks?: MeshWorkerBuildCallbacks,
        /** A 3MF export of this build will ask for WebAssembly. */
        wasm?: boolean
    ): Promise<MeshWorkerBuild | null>;
    /** Stops the build in flight, if any. */
    cancel(): void;
    export(job: MeshWorkerExport): Promise<Blob>;
    /** Lets the worker drop what it keeps for a build's export. */
    release(buildId: number): void;
    dispose(): void;
}

/**
 * The parts with copies of their arrays to transfer: the preview keeps showing its own. Cloned with
 * the message instead, they would be in memory twice more, in the message and unpacked from it. An
 * array that several parts share, as layers with the same outline can, is copied once for all.
 */
function copyParts(parts: readonly ModelMeshPart[]): {
    parts: ModelMeshPart[];
    transfer: Transferable[];
} {
    const copies = new Map<object, Float32Array | Uint32Array>();
    const copyOf = <T extends Float32Array | Uint32Array>(values: T, copy: () => T): T => {
        if (!copies.has(values)) copies.set(values, copy());
        return copies.get(values) as T;
    };
    const copied = parts.map((part) => {
        const { indices } = part;
        const positions = copyOf(part.positions, () => new Float32Array(part.positions));
        if (Array.isArray(indices)) return { ...part, positions };
        return { ...part, positions, indices: copyOf(indices, () => new Uint32Array(indices)) };
    });
    return { parts: copied, transfer: [...copies.values()].map((values) => values.buffer) };
}

/** Each message is one request for a bounded band, never a queue of the whole canvas. */
function serveImageRows(image: RgbaRowSource): MessageChannel {
    const channel = new MessageChannel();
    const port = channel.port1;
    port.onmessage = async ({ data: { y, rows } }) => {
        try {
            const pixels = await image.readRows(y, rows);
            // Clone only this band. A source can reuse its buffer on the second pass.
            port.postMessage(
                pixels.byteLength === pixels.buffer.byteLength ? pixels : pixels.slice()
            );
        } catch (error) {
            console.warn('3MF export: could not read canvas rows', error);
            port.postMessage(null);
        }
    };
    return channel;
}

/** The workers sharing an export failed; the mesh worker alone can still write it. */
class WritersFailedError extends Error {}

/**
 * A 3MF this large starts in a new worker after a build. The build leaves the old one with far more
 * memory in use than the model needs, and the browser may not collect it before the export is done.
 */
const FRESH_WORKER_TRIANGLES = 1_000_000;

/** Why a build stopped without a result: a newer build or {@link MeshBuildClient.cancel}. */
const SUPERSEDED = Symbol('superseded');

export function createMeshBuildClient(
    createWorker: () => Worker,
    { freshWorkerTriangles = FRESH_WORKER_TRIANGLES, freshWorkerWaitMs = 500 } = {}
): MeshBuildClient {
    const startClient = () =>
        createWorkerClient<MeshWorkerRequest, MeshWorkerResponse>({
            create: createWorker,
            label: 'The mesh worker',
            unreadableMessage: 'The mesh worker sent an unreadable message',
            lifetime: 'shared',
            cancelMessage: (id) => ({ type: 'cancel', id }),
        });
    let client = startClient();
    /** How often the client was closed; what was running then must not go on. */
    let closed = 0;
    /** Errors the worker reported for a job, as opposed to the worker being unable to run it. */
    const jobErrors = new WeakSet<object>();
    const jobError = (error: unknown): Error => {
        const result = error instanceof Error ? error : new Error(String(error));
        jobErrors.add(result);
        return result;
    };
    /**
     * A crash, a worker that cannot start, or data it cannot receive: the page can do the job.
     * Not when memory ran out, though: the same job on the page would crash the whole tab.
     */
    const unavailable = (error: unknown): never => {
        if (error instanceof Error && jobErrors.has(error)) throw error;
        if (isOutOfMemoryError(error)) throw jobError(error);
        throw new MeshWorkerUnavailableError(
            error instanceof Error ? error.message : String(error)
        );
    };
    let activeBuild: AbortController | null = null;
    /** Off once the workers sharing an export failed, so later ones do not fail first too. */
    let useWriters = true;
    /** Whether the worker ran a build since it started. */
    let builtHere = false;
    /** Builds whose export solids the worker keeps. */
    const solids = new Set<number>();
    let exporting = 0;
    let freshStart: AbortController | null = null;

    /** Moves to a new worker, unless the old one is still needed or no other starts promptly. */
    const startFreshWorker = async ({ format, parts, wasm }: MeshWorkerExport) => {
        const triangles = parts.reduce((sum, part) => sum + part.indices.length / 3, 0);
        const replaceable = () => builtHere && !activeBuild && exporting === 0 && solids.size === 0;
        if (format !== '3mf' || !wasm || triangles < freshWorkerTriangles || !replaceable()) return;
        const fresh = startClient();
        const start = new AbortController();
        freshStart = start;
        const timer = setTimeout(() => start.abort(), freshWorkerWaitMs);
        const ready = await fresh
            .request<boolean>((id) => ({ type: 'warm', id }), {
                signal: start.signal,
                handle: (message) => message.type === 'warm',
            })
            .catch(() => false);
        clearTimeout(timer);
        if (!ready || start.signal.aborted || !replaceable()) {
            fresh.dispose();
            return;
        }
        client.dispose();
        client = fresh;
        builtHere = false;
    };

    const cancel = () => {
        activeBuild?.abort(SUPERSEDED);
        activeBuild = null;
    };

    return {
        async build(image, bounds, settings, callbacks = {}, wasm = false) {
            const workerSettings = meshWorkerSettings(settings);
            if (!workerSettings) {
                throw new MeshWorkerUnavailableError(
                    'These build settings cannot be sent to a worker'
                );
            }
            // The worker stops the older build when this one arrives.
            cancel();
            const controller = new AbortController();
            activeBuild = controller;
            builtHere = true;
            let buildId = 0;
            try {
                // The pixels go over as a transferred copy: the page keeps its own for a build
                // on the page, and a gigapixel buffer cannot be structured-cloned ("Data cannot
                // be cloned, out of memory").
                const sent = { ...image, data: image.data.slice() };
                return await client.request<MeshWorkerBuild | null>(
                    (id) => {
                        buildId = id;
                        return {
                            type: 'build',
                            id,
                            image: sent,
                            bounds,
                            settings: workerSettings,
                            wasm,
                        };
                    },
                    {
                        transfer: [sent.data.buffer],
                        signal: controller.signal,
                        handle: (message) => {
                            switch (message.type) {
                                case 'progress':
                                    if (message.step) callbacks.onStep?.(message.step);
                                    if (message.progress !== undefined) {
                                        callbacks.onProgress?.(message.progress);
                                    }
                                    return undefined;
                                case 'part':
                                    try {
                                        callbacks.onPart?.(message.part);
                                    } catch (error) {
                                        // A part the page cannot show fails the build; the worker
                                        // stops it.
                                        controller.abort(jobError(error));
                                    }
                                    return undefined;
                                case 'built':
                                    if (message.summary.exportsSolids) solids.add(buildId);
                                    return { buildId, ...message.summary };
                                case 'cancelled':
                                    return null;
                                case 'error':
                                    throw jobError(errorFromWorker(message));
                                default:
                                    return undefined;
                            }
                        },
                    }
                );
            } catch (error) {
                if (error === SUPERSEDED) return null;
                return unavailable(error);
            } finally {
                if (activeBuild === controller) activeBuild = null;
            }
        },
        cancel,
        async export(job) {
            // Callbacks stay here, and the worker loads its own kernels. Only the worker knows when
            // the PNG encoder needs more rows.
            const options = job.options
                ? (Object.fromEntries(
                      Object.entries(job.options).filter(
                          ([key, value]) =>
                              typeof value !== 'function' && key !== 'sourceImage' && key !== 'wasm'
                      )
                  ) as MeshWorker3mfOptions)
                : undefined;
            let progress = 0;
            const closedBefore = closed;
            const run = async (writers: boolean): Promise<Blob> => {
                if (closed !== closedBefore) {
                    throw new MeshWorkerUnavailableError('The mesh worker was closed');
                }
                let channel: MessageChannel | undefined;
                let sourceImage: MeshImagePort | RgbaImage | null | undefined;
                try {
                    const image = job.sourceImage;
                    if (image && 'readRows' in image) {
                        channel = serveImageRows(image);
                        sourceImage = {
                            width: image.width,
                            height: image.height,
                            port: channel.port2,
                        };
                    } else {
                        sourceImage = image;
                    }
                    const { parts, transfer } = copyParts(job.parts);
                    if (sourceImage) {
                        transfer.push(
                            'port' in sourceImage ? sourceImage.port : sourceImage.data.buffer
                        );
                    }
                    return await client.request<Blob>(
                        (id) => ({
                            type: 'export',
                            id,
                            buildId: job.buildId,
                            format: job.format,
                            parts,
                            options,
                            sourceImage,
                            wasm: job.wasm,
                            writers,
                        }),
                        {
                            transfer,
                            handle: (message) => {
                                switch (message.type) {
                                    case 'exportProgress':
                                        if (message.progress !== undefined) {
                                            // A second attempt goes on from where the first got to.
                                            progress = Math.max(progress, message.progress);
                                            job.onProgress?.(progress);
                                        }
                                        if (message.zip) job.onZipProgress?.(message.zip);
                                        return undefined;
                                    case 'exported':
                                        if (message.stlStats) publishStlStats(message.stlStats);
                                        if (message.fallbackReason && !warnedFallback) {
                                            warnedFallback = true;
                                            console.warn(
                                                `3MF export used JavaScript instead of WebAssembly: ${message.fallbackReason}`
                                            );
                                        }
                                        return message.blob;
                                    case 'writersFailed':
                                        throw new WritersFailedError(message.reason);
                                    case 'error':
                                        throw jobError(errorFromWorker(message));
                                    default:
                                        return undefined;
                                }
                            },
                        }
                    );
                } finally {
                    channel?.port1.close();
                    channel?.port2.close();
                }
            };
            await startFreshWorker(job);
            exporting++;
            try {
                // A second attempt needs the image again, and whole pixels move to the worker.
                const image = job.sourceImage;
                return await run(useWriters && (!image || 'readRows' in image));
            } catch (error) {
                if (!(error instanceof WritersFailedError)) return unavailable(error);
                useWriters = false;
                console.warn(`3MF export starts again in one worker: ${error.message}`);
                return await run(false).catch(unavailable);
            } finally {
                exporting--;
            }
        },
        release(buildId) {
            solids.delete(buildId);
            client.notify({ type: 'release', buildId });
        },
        dispose() {
            closed++;
            freshStart?.abort();
            cancel();
            client.dispose(new MeshWorkerUnavailableError('The mesh worker was closed'));
        },
    };
}
