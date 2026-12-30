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
    receivedPart,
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

type PartArray = Float32Array | Uint32Array | Uint8Array;

/** A larger array gets a buffer of its own. */
const TRANSFER_BUFFER_BYTES = 64 * 1024 * 1024;

/**
 * Copies of the parts that a worker can take over, and the buffers to transfer: the preview keeps
 * showing the originals. Parts that share an array share its copy. The copies are packed into a
 * few buffers, because Chrome compares every buffer in a message with all the others, which takes
 * seconds for a model with tens of thousands of parts.
 */
function copyParts(parts: ModelMeshPart[]) {
    const copies = new Map<unknown, PartArray>();
    const transfer: Transferable[] = [];
    let group: PartArray[] = [];
    let groupBytes = 0;
    const paddedBytes = (array: PartArray) => Math.ceil(array.byteLength / 4) * 4;
    const copyGroup = () => {
        const buffer = new ArrayBuffer(groupBytes);
        let offset = 0;
        for (const array of group) {
            const View = array.constructor as new (
                buffer: ArrayBuffer,
                offset: number,
                length: number
            ) => PartArray;
            const copy = new View(buffer, offset, array.length);
            copy.set(array);
            copies.set(array, copy);
            offset += paddedBytes(array);
        }
        transfer.push(buffer);
        group = [];
        groupBytes = 0;
    };
    const arrays = new Set<unknown>();
    for (const { positions, indices, exportLayer } of parts) {
        arrays.add(positions).add(indices).add(exportLayer?.activePixels);
    }
    for (const array of arrays) {
        if (
            !(array instanceof Float32Array) &&
            !(array instanceof Uint32Array) &&
            !(array instanceof Uint8Array)
        ) {
            continue;
        }
        const bytes = paddedBytes(array);
        if (group.length && groupBytes + bytes > TRANSFER_BUFFER_BYTES) copyGroup();
        group.push(array);
        groupBytes += bytes;
    }
    if (group.length) copyGroup();

    const copyOf = <T>(array: T) => (copies.get(array) as T | undefined) ?? array;
    const copied = parts.map(
        (part): ModelMeshPart => ({
            ...part,
            positions: copyOf(part.positions),
            indices: copyOf(part.indices),
            exportLayer: part.exportLayer && {
                ...part.exportLayer,
                activePixels: copyOf(part.exportLayer.activePixels),
            },
        })
    );
    return { parts: copied, transfer };
}

/** Why a build stopped without a result: a newer build or {@link MeshBuildClient.cancel}. */
const SUPERSEDED = Symbol('superseded');

export function createMeshBuildClient(createWorker: () => Worker): MeshBuildClient {
    const client = createWorkerClient<MeshWorkerRequest, MeshWorkerResponse>({
        create: createWorker,
        label: 'The mesh worker',
        unreadableMessage: 'The mesh worker sent an unreadable message',
        lifetime: 'shared',
        cancelMessage: (id) => ({ type: 'cancel', id }),
    });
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
            let buildId = 0;
            const partIndices: ModelMeshPart['indices'][] = [];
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
                                        callbacks.onPart?.(receivedPart(message, partIndices));
                                    } catch (error) {
                                        // A part the page cannot show fails the build; the worker
                                        // stops it.
                                        controller.abort(jobError(error));
                                    }
                                    return undefined;
                                case 'built':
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
            let channel: MessageChannel | undefined;
            let sourceImage: MeshImagePort | RgbaImage | null | undefined;
            try {
                const image = job.sourceImage;
                if (image && 'readRows' in image) {
                    channel = serveImageRows(image);
                    sourceImage = { width: image.width, height: image.height, port: channel.port2 };
                } else {
                    sourceImage = image;
                }
                // Transferred copies, like the build's pixels: a large model cannot be cloned in
                // one message. From somewhere between 1 and 2 GB on, depending on the sizes of the
                // arrays, Chrome throws and WebKit crashes the page.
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
                    }),
                    {
                        transfer,
                        handle: (message) => {
                            switch (message.type) {
                                case 'exportProgress':
                                    if (message.progress !== undefined) {
                                        job.onProgress?.(message.progress);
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
                                case 'error':
                                    throw jobError(errorFromWorker(message));
                                default:
                                    return undefined;
                            }
                        },
                    }
                );
            } catch (error) {
                return unavailable(error);
            } finally {
                channel?.port1.close();
                channel?.port2.close();
            }
        },
        release(buildId) {
            client.notify({ type: 'release', buildId });
        },
        dispose() {
            cancel();
            client.dispose(new MeshWorkerUnavailableError('The mesh worker was closed'));
        },
    };
}
