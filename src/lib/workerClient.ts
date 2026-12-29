/**
 * One typed request/response client for Web Workers: request ids, cancellation, transferables,
 * progress messages, error propagation and termination. React-free; `useWorkerJob` wraps it for
 * hooks that run one job at a time.
 *
 * Every response carries the `id` of the request it answers. A request's `handle` sees each of its
 * responses: it returns undefined for progress (and keeps waiting), returns the result to finish,
 * or throws to fail the request.
 */
import type { MessageCode } from '../types/index.ts';

/** The part of `Worker` the client uses, so tests can pass a fake. */
export interface WorkerPort {
    onmessage: ((event: MessageEvent) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
    onmessageerror: ((event: MessageEvent) => void) | null;
    postMessage(message: unknown, transfer: Transferable[]): void;
    terminate(): void;
}

/**
 * The worker crashed (`error` event) or sent a message that could not be read. `code` is set
 * when the message is the client's own fallback text rather than the browser's.
 */
export class WorkerCrashError extends Error {
    readonly code?: MessageCode;

    constructor(message: string, code?: MessageCode) {
        super(message);
        this.name = 'WorkerCrashError';
        if (code) this.code = code;
    }
}

export interface WorkerClientOptions<Request, Response> {
    create: () => WorkerPort;
    /** Names the worker in error messages: "<label> failed". */
    label: string;
    /** Replaces "<label> returned an unreadable result". */
    unreadableMessage?: string;
    /** The catalog code for "<label> failed", so the UI can translate it. */
    failedCode?: MessageCode;
    /** The catalog code for the unreadable-result message. */
    unreadableCode?: MessageCode;
    /**
     * `per-request` (the default) starts a fresh worker for each request and terminates it when
     * the request settles or is cancelled, so a cancelled synchronous job stops at once.
     * `shared` sends every request to one worker, started on first use; a crash rejects all of
     * its pending requests, and the next request starts a new worker.
     */
    lifetime?: 'per-request' | 'shared';
    /** A shared worker's message that stops a cancelled request. Without it the reply is dropped. */
    cancelMessage?: (id: number) => Request;
    /** Gets a reply nobody waits for any more (its request was cancelled), to free what it holds. */
    onStaleMessage?: (response: Response) => void;
}

export interface WorkerRequestOptions<Response, Result> {
    /** Returns undefined for a progress message, the result to finish, or throws to fail. */
    handle: (response: Response) => Result | undefined;
    transfer?: Transferable[];
    /** Aborting rejects with the signal's reason at once and stops the request in the worker. */
    signal?: AbortSignal;
    /** Runs once the request (and its transferables) has left this thread. */
    onPosted?: () => void;
}

export interface WorkerClient<Request, Response> {
    request<Result>(
        build: (id: number) => Request,
        options: WorkerRequestOptions<Response, Result>
    ): Promise<Result>;
    /**
     * Posts a message that gets no reply to a shared worker that is already running, such as
     * telling it to drop something it keeps. Does nothing when no worker is running.
     */
    notify(message: Request, transfer?: Transferable[]): void;
    /** Terminates the worker and rejects every pending request with `reason`. */
    dispose(reason?: unknown): void;
}

interface Pending<Response> {
    connection: Connection;
    onResponse: (response: Response) => void;
    fail: (error: unknown) => void;
}

interface Connection {
    port: WorkerPort;
    closed: boolean;
}

/** Shared by all clients, so a request id kept from one client never means another's request. */
let nextId = 0;

export function createWorkerClient<Request, Response extends { id: number }>(
    options: WorkerClientOptions<Request, Response>
): WorkerClient<Request, Response> {
    const shared = options.lifetime === 'shared';
    const failedMessage = `${options.label} failed`;
    const unreadableMessage =
        options.unreadableMessage ?? `${options.label} returned an unreadable result`;
    const pending = new Map<number, Pending<Response>>();
    let sharedConnection: Connection | undefined;

    function close(connection: Connection) {
        if (connection.closed) return;
        connection.closed = true;
        connection.port.terminate();
        if (sharedConnection === connection) sharedConnection = undefined;
    }

    /** A crash fails every request the worker was running. */
    function crash(connection: Connection, error: WorkerCrashError) {
        if (connection.closed) return;
        close(connection);
        for (const [id, request] of pending) {
            if (request.connection !== connection) continue;
            pending.delete(id);
            request.fail(error);
        }
    }

    function open(): Connection {
        if (shared && sharedConnection) return sharedConnection;
        const connection: Connection = { port: options.create(), closed: false };
        connection.port.onmessage = ({ data }: MessageEvent<Response>) => {
            if (connection.closed) return;
            const request = data && pending.get(data.id);
            if (!request || request.connection !== connection) {
                options.onStaleMessage?.(data);
                return;
            }
            request.onResponse(data);
        };
        connection.port.onerror = (event) => {
            // Handled here: the error is not also reported as uncaught.
            event.preventDefault?.();
            crash(
                connection,
                event.message
                    ? new WorkerCrashError(event.message)
                    : new WorkerCrashError(failedMessage, options.failedCode)
            );
        };
        connection.port.onmessageerror = () =>
            crash(connection, new WorkerCrashError(unreadableMessage, options.unreadableCode));
        if (shared) sharedConnection = connection;
        return connection;
    }

    function request<Result>(
        build: (id: number) => Request,
        { handle, transfer = [], signal, onPosted }: WorkerRequestOptions<Response, Result>
    ): Promise<Result> {
        return new Promise<Result>((resolve, reject) => {
            if (signal?.aborted) {
                reject(signal.reason);
                return;
            }
            const id = ++nextId;
            let connection: Connection;
            try {
                connection = open();
            } catch (error) {
                reject(error);
                return;
            }
            const settle = () => {
                pending.delete(id);
                signal?.removeEventListener('abort', abort);
                if (!shared) close(connection);
            };
            const abort = () => {
                if (!pending.has(id)) return;
                settle();
                if (shared && !connection.closed && options.cancelMessage) {
                    connection.port.postMessage(options.cancelMessage(id), []);
                }
                reject(signal!.reason);
            };
            pending.set(id, {
                connection,
                onResponse: (response) => {
                    let result: Result | undefined;
                    try {
                        result = handle(response);
                    } catch (error) {
                        settle();
                        reject(error);
                        return;
                    }
                    if (result === undefined) return;
                    settle();
                    resolve(result);
                },
                fail: (error) => {
                    settle();
                    reject(error);
                },
            });
            signal?.addEventListener('abort', abort, { once: true });
            try {
                connection.port.postMessage(build(id), transfer);
            } catch (error) {
                settle();
                reject(error);
                return;
            }
            onPosted?.();
        });
    }

    function dispose(reason: unknown = new DOMException('Worker client disposed', 'AbortError')) {
        const requests = [...pending.values()];
        pending.clear();
        if (sharedConnection) close(sharedConnection);
        for (const request of requests) {
            close(request.connection);
            request.fail(reason);
        }
    }

    function notify(message: Request, transfer: Transferable[] = []) {
        if (!sharedConnection || sharedConnection.closed) return;
        sharedConnection.port.postMessage(message, transfer);
    }

    return { request, notify, dispose };
}

/** How a worker is named in its crash errors: a label, or a label with catalog codes. */
export type WorkerName =
    | string
    | Pick<WorkerClientOptions<unknown, unknown>, 'label' | 'failedCode' | 'unreadableCode'>;

/** Runs one request in a fresh worker that is terminated when it settles. */
export function runWorkerRequest<Request, Response extends { id: number }, Result>(
    create: () => WorkerPort,
    name: WorkerName,
    build: (id: number) => Request,
    options: WorkerRequestOptions<Response, Result>
): Promise<Result> {
    return createWorkerClient<Request, Response>({
        create,
        ...(typeof name === 'string' ? { label: name } : name),
    }).request(build, options);
}

/**
 * The buffer to transfer for `pixels`: its own buffer when the view covers all of it, otherwise a
 * copy, so a view into a larger buffer never detaches the rest.
 */
export function transferablePixels(pixels: Uint8ClampedArray): ArrayBuffer {
    return pixels.byteLength === pixels.buffer.byteLength && pixels.buffer instanceof ArrayBuffer
        ? pixels.buffer
        : pixels.slice().buffer;
}

/** A job that transfers one pixel buffer to a fresh worker. */
export interface PixelJob<Request, Response, Result> {
    createWorker: () => WorkerPort;
    workerLabel: WorkerName;
    buildRequest: (id: number, buffer: ArrayBuffer) => Request;
    /** Return undefined for progress, return the result on completion, or throw on failure. */
    onMessage: (response: Response) => Result | undefined;
}

/**
 * Runs one pixel job in a fresh worker; the pixel buffer is transferred. Aborting `signal` stops
 * the worker and rejects with the signal's reason.
 */
export function runPixelJob<Request, Response extends { id: number }, Result>(
    pixels: Uint8ClampedArray,
    job: PixelJob<Request, Response, Result>,
    signal?: AbortSignal
): Promise<Result> {
    let buffer: ArrayBuffer;
    try {
        buffer = transferablePixels(pixels);
    } catch (error) {
        return Promise.reject(error);
    }
    return runWorkerRequest<Request, Response, Result>(
        job.createWorker,
        job.workerLabel,
        (id) => job.buildRequest(id, buffer),
        { handle: job.onMessage, signal, transfer: [buffer] }
    );
}
