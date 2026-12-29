/**
 * Writes a 3MF's objects in several workers at once. Each worker takes whole objects, the most
 * triangles first, and returns them compressed; the export joins them in order. The unpacked XML is
 * what one thread writes, so a model can be written either way.
 */
import type { ExportMesh } from '../types/modelMesh.ts';
import { EntryCompressor } from './entryCompressor.ts';
import {
    WorkPace,
    writeExportObject,
    XmlWriter,
    type ExportObject,
    type ExportObjectTotals,
} from './exportObject.ts';
import { freeBuffer } from './freeBuffer.ts';
import { emptyPlateBounds } from './package3mf.ts';
import type { WorkerPort } from './workerClient.ts';
import type { CompressedPiece } from './zipWriter.ts';
import type { ZipEntryWasm } from './zipEntryWasm.ts';

/**
 * Neighboring objects travel together until they have this many triangles. Each piece is compressed
 * without the ones before it, which would show in the size of a model with thousands of small parts.
 */
const PIECE_TRIANGLES = 10_000;
/** The largest object is about a seventh of a model, so more workers would only wait for it. */
const MAX_WORKERS = 6;
/**
 * How long to wait for the first worker before writing the model on this thread. Its script is
 * already here when the build was large (`preloadObjectWriter`), and it then starts in well under
 * 100 ms.
 */
const START_WAIT_MS = 500;
const PROGRESS_INTERVAL_MS = 33;

/**
 * Memory a writer needs to read a mesh, besides the mesh: its own vertices and triangles, and the
 * tables that find vertices again.
 */
const BYTES_PER_VERTEX = 40;
const BYTES_PER_TRIANGLE = 12;
/** What is left of that once the mesh and the tables are freed, and compressed text comes in. */
const WRITING_SHARE = 1 / 3;
/** Memory all writers may add at once, for each GiB of the device's memory. */
const BUDGET_PER_GIB = 64 * 1024 * 1024;
const MAX_GIB = 8;
/** Only Chromium tells how much memory a device has. */
const ASSUMED_GIB = 4;

export type ObjectWriterRequest = { id: number; objects: ExportObject[] };

export type ObjectWriterResponse =
    /** The worker and its kernel have loaded. */
    | { type: 'ready' }
    | { type: 'progress'; fraction: number }
    /** The meshes are read and freed. */
    | { type: 'read' }
    | {
          type: 'written';
          id: number;
          chunks: Uint8Array<ArrayBuffer>[];
          size: number;
          crc: number;
          totals: ExportObjectTotals;
      }
    | { type: 'failed'; reason: string };

/** One or more objects in a row. */
export interface WrittenObjects extends CompressedPiece {
    totals: ExportObjectTotals;
}

export interface ObjectWritersOptions {
    createWorker: () => WorkerPort;
    /** Processor cores; undefined when the browser does not tell. */
    cores?: number;
    /** The device's memory, likewise. */
    memoryGiB?: number;
    startWaitMs?: number;
    pieceTriangles?: number;
}

/** A worker failed after it was given objects, whose meshes are gone with it. */
export class ObjectWriterError extends Error {
    constructor(reason: string) {
        super(reason);
        this.name = 'ObjectWriterError';
    }
}

/** How many workers to start for this many pieces, leaving a core for the page. */
export function objectWriterCount(pieces: number, cores = 2): number {
    if (pieces < 2) return 0;
    return Math.min(pieces, MAX_WORKERS, Math.max(1, cores - 1));
}

function objectTriangles({ meshes }: ExportObject): number {
    return meshes.reduce((sum, mesh) => sum + (mesh.indices?.length ?? 0) / 3, 0);
}

function objectVertices({ meshes }: ExportObject): number {
    return meshes.reduce(
        (sum, mesh) => sum + (mesh.positions?.length ?? 0) / (mesh.itemSize ?? 3),
        0
    );
}

/** Objects that go to a worker together. */
interface Batch {
    objects: ExportObject[];
    triangles: number;
    /** Memory the worker needs to read them, besides their meshes. */
    bytes: number;
}

function makeBatches(objects: readonly ExportObject[], pieceTriangles = PIECE_TRIANGLES): Batch[] {
    const batches: Batch[] = [];
    let batch: Batch | undefined;
    for (const object of objects) {
        if (!batch || batch.triangles >= pieceTriangles) {
            batch = { objects: [], triangles: 0, bytes: 0 };
            batches.push(batch);
        }
        const triangles = objectTriangles(object);
        batch.objects.push(object);
        batch.triangles += triangles;
        batch.bytes += objectVertices(object) * BYTES_PER_VERTEX + triangles * BYTES_PER_TRIANGLE;
    }
    return batches;
}

/** Whether every mesh can be sent to a worker: geometry made while writing cannot. */
export function canShareObjects(objects: readonly ExportObject[]): boolean {
    return (
        objects.length > 1 &&
        objects.every(({ meshes }) => meshes.every((mesh) => !mesh.loadGeometry && mesh.indices))
    );
}

/** Counts the meshes using each buffer: it can only be handed over, or freed, once. */
function bufferUses(objects: readonly ExportObject[]): Map<ArrayBufferLike, number> {
    const uses = new Map<ArrayBufferLike, number>();
    for (const { meshes } of objects) {
        for (const { positions, indices } of meshes) {
            for (const values of [positions, indices]) {
                if (!ArrayBuffer.isView(values)) continue;
                uses.set(values.buffer, (uses.get(values.buffer) ?? 0) + 1);
            }
        }
    }
    return uses;
}

/** Objects as a message; their meshes' buffers move with it, unless something shares them. */
function objectsMessage(
    objects: readonly ExportObject[],
    uses: ReadonlyMap<ArrayBufferLike, number>
): { objects: ExportObject[]; transfer: Transferable[] } {
    const transfer: Transferable[] = [];
    const move = <T>(values: T): T => {
        if (ArrayBuffer.isView(values)) {
            const { buffer } = values;
            if (buffer instanceof ArrayBuffer && uses.get(buffer) === 1) transfer.push(buffer);
        }
        return values;
    };
    return {
        objects: objects.map(({ startTag, meshes }) => ({
            startTag,
            meshes: meshes.map(
                ({
                    positions,
                    indices,
                    itemSize,
                    attribute,
                    matrix,
                    preserveVertexIndices,
                }): ExportMesh => ({
                    positions: move(positions),
                    indices: move(indices),
                    itemSize,
                    attribute,
                    matrix,
                    preserveVertexIndices,
                })
            ),
        })),
        transfer,
    };
}

/**
 * Writes the objects in workers and takes over their buffers; the pieces are in order. Null, with
 * the objects untouched, when there is only one piece or no worker started; an
 * {@link ObjectWriterError} when one failed later. No worker is left running either way.
 */
export function writeObjectsInWorkers(
    objects: readonly ExportObject[],
    options: ObjectWritersOptions,
    onProgress: (fraction: number) => void = () => {}
): Promise<WrittenObjects[] | null> {
    const budget = Math.min(options.memoryGiB ?? ASSUMED_GIB, MAX_GIB) * BUDGET_PER_GIB;
    const batches = makeBatches(objects, options.pieceTriangles);
    const total = batches.reduce((sum, { triangles }) => sum + triangles, 0) || 1;
    const waiting = [...batches.keys()].sort((a, b) => batches[b].triangles - batches[a].triangles);
    const uses = bufferUses(objects);
    const written: WrittenObjects[] = [];
    const workers: WorkerPort[] = [];
    const idle: WorkerPort[] = [];
    const active = new Map<WorkerPort, { index: number; fraction: number; bytes: number }>();
    let remaining = batches.length;
    let doneTriangles = 0;
    let started = false;
    let starting = 0;

    return new Promise<WrittenObjects[] | null>((resolve, reject) => {
        const stop = () => {
            clearTimeout(timer);
            for (const worker of workers) {
                worker.onmessage = worker.onerror = worker.onmessageerror = null;
                worker.terminate();
            }
        };
        const giveUp = () => {
            stop();
            resolve(null);
        };
        const fail = (worker: WorkerPort, reason: string) => {
            if (started) {
                // A worker that never got anything is not needed.
                if (!active.has(worker) && !idle.includes(worker)) {
                    worker.terminate();
                    return;
                }
                stop();
                reject(new ObjectWriterError(reason));
            } else if (--starting === 0) {
                giveUp();
            }
        };
        const report = () => {
            let done = doneTriangles;
            for (const { index, fraction } of active.values()) {
                done += batches[index].triangles * fraction;
            }
            onProgress(done / total);
        };
        const giveWork = () => {
            let used = 0;
            for (const { bytes } of active.values()) used += bytes;
            while (idle.length > 0 && waiting.length > 0) {
                // The largest that fits; one at a time always does.
                const next = waiting.findIndex(
                    (index) => active.size === 0 || used + batches[index].bytes <= budget
                );
                if (next < 0) return;
                const [index] = waiting.splice(next, 1);
                const worker = idle.pop()!;
                const { bytes } = batches[index];
                active.set(worker, { index, fraction: 0, bytes });
                used += bytes;
                const message = objectsMessage(batches[index].objects, uses);
                started = true;
                try {
                    worker.postMessage(
                        { id: index, objects: message.objects } satisfies ObjectWriterRequest,
                        message.transfer
                    );
                } catch (error) {
                    fail(worker, error instanceof Error ? error.message : String(error));
                    return;
                }
            }
        };
        const receive = (worker: WorkerPort, message: ObjectWriterResponse) => {
            const job = active.get(worker);
            switch (message.type) {
                case 'ready':
                    idle.push(worker);
                    giveWork();
                    break;
                case 'progress':
                    if (job) job.fraction = message.fraction;
                    report();
                    break;
                case 'read':
                    if (job) job.bytes *= WRITING_SHARE;
                    giveWork();
                    break;
                case 'written': {
                    const { id, chunks, size, crc, totals } = message;
                    written[id] = { data: new Blob(chunks), size, crc, totals };
                    chunks.forEach(freeBuffer);
                    active.delete(worker);
                    idle.push(worker);
                    doneTriangles += batches[id].triangles;
                    report();
                    if (--remaining === 0) {
                        stop();
                        resolve(written);
                    } else {
                        giveWork();
                    }
                    break;
                }
                case 'failed':
                    fail(worker, message.reason);
                    break;
            }
        };
        const timer = setTimeout(() => {
            if (!started) giveUp();
        }, options.startWaitMs ?? START_WAIT_MS);

        const count = objectWriterCount(batches.length, options.cores);
        starting = count;
        for (let i = 0; i < count; i++) {
            let worker: WorkerPort;
            try {
                worker = options.createWorker();
            } catch {
                starting -= count - i;
                break;
            }
            workers.push(worker);
            worker.onmessage = ({ data }: MessageEvent<ObjectWriterResponse>) =>
                receive(worker, data);
            worker.onerror = (event) => {
                event.preventDefault?.();
                fail(worker, event.message || 'An object writer failed');
            };
            worker.onmessageerror = () =>
                fail(worker, 'An object writer sent an unreadable message');
        }
        if (starting === 0) giveUp();
    });
}

/** The worker's side: announces itself, then writes one piece per message. */
export function createObjectWriterHost(
    post: (message: ObjectWriterResponse, transfer?: Transferable[]) => void,
    loadWasm: () => Promise<ZipEntryWasm | null>
) {
    const kernels = loadWasm();
    const fail = (error: unknown) =>
        post({ type: 'failed', reason: error instanceof Error ? error.message : String(error) });
    kernels.then(
        (wasm) =>
            wasm
                ? post({ type: 'ready' })
                : post({ type: 'failed', reason: 'this build has no WebAssembly kernels' }),
        fail
    );
    return {
        async handle({ id, objects }: ObjectWriterRequest): Promise<void> {
            let compressor: EntryCompressor | undefined;
            try {
                const chunks: Uint8Array<ArrayBuffer>[] = [];
                // Only the kernel ends its output on a byte boundary, where another piece can
                // follow, so without it the whole export starts again on one thread.
                compressor = new EntryCompressor((bytes) => chunks.push(bytes), {
                    level: 1,
                    wasm: await kernels,
                    onWasmFailure: (reason) => {
                        throw new Error(reason);
                    },
                });
                const xml = new XmlWriter(compressor);
                const totals: ExportObjectTotals = {
                    plateBounds: emptyPlateBounds(),
                    top: 0,
                    triangles: 0,
                };
                const pace = new WorkPace();
                const uses = bufferUses(objects);
                let unread = objects.reduce((sum, { meshes }) => sum + meshes.length, 0);
                const freeUnused = (values: unknown) => {
                    if (!ArrayBuffer.isView(values)) return;
                    const left = (uses.get(values.buffer) ?? 0) - 1;
                    uses.set(values.buffer, left);
                    if (left === 0) freeBuffer(values);
                };
                let last = performance.now();
                for (const [i, object] of objects.entries()) {
                    await writeExportObject(object, xml, totals, {
                        pace,
                        // Nothing else runs here, and stopping the export ends the worker.
                        yieldNow: async () => {},
                        onProgress: (fraction) => {
                            if (performance.now() - last < PROGRESS_INTERVAL_MS) return;
                            last = performance.now();
                            post({ type: 'progress', fraction: (i + fraction) / objects.length });
                        },
                        onMeshRead: ({ positions, indices }) => {
                            freeUnused(positions);
                            freeUnused(indices);
                            if (--unread === 0) post({ type: 'read' });
                        },
                    });
                }
                xml.flush();
                const { size, crc } = compressor;
                post(
                    { type: 'written', id, chunks, size, crc, totals },
                    chunks.map((chunk) => chunk.buffer)
                );
            } catch (error) {
                fail(error);
            } finally {
                compressor?.free();
            }
        },
    };
}
