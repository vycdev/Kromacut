import type { ConsoleMessage, Page, Response, Worker } from '@playwright/test';

/**
 * Watches the app's workers from outside the app: what each job asked for, which WebAssembly
 * kernels it called, whether it reported a fallback to JavaScript, and what it returned. The same
 * output from both backends proves nothing by itself, because JavaScript takes over silently.
 */

/** One finished job of the quantize, dedither, colorCleanup or meshBuild worker. */
export interface WorkerJob {
    worker: string;
    /** The request without its pixels or model. */
    request: Record<string, unknown>;
    askedForWasm: boolean;
    /** Calls of each exported WebAssembly function during the job. */
    kernelCalls: Record<string, number>;
    /** Why JavaScript ran although WebAssembly was asked for, as the worker reported it. */
    fallback: string | null;
    error: string | null;
    /** From the request to the result, with loading the kernels. */
    ms: number;
    /** SHA-256 of the returned pixels, if any. */
    pixels: string | null;
    /** The rest of the result: statistics, swatches and so on. */
    details: string;
}

interface JobWindow {
    __wasmJobs: Promise<WorkerJob>[];
    __exported?: Blob;
}

/** Runs in the page before the app, so it must not use anything outside its own body. */
function observeWorkers() {
    const state = window as unknown as JobWindow;
    state.__wasmJobs = [];
    const hex = (digest: ArrayBuffer) =>
        [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const plain = (value: unknown) =>
        JSON.stringify(value, (_key, item: unknown) =>
            ArrayBuffer.isView(item) ? Array.from(item as Uint8Array) : item
        );
    /** Leaves out the large or live parts: pixels, images, model parts and blobs. */
    const summary = (message: Record<string, unknown>) =>
        Object.fromEntries(
            Object.entries(message).filter(
                ([key, value]) =>
                    !['id', 'pixels', 'image', 'parts', 'sourceImage', 'blob'].includes(key) &&
                    typeof value !== 'function'
            )
        );
    interface StartedJob {
        request: Record<string, unknown>;
        start: number;
        calls: Record<string, number>;
        fallback: string | null;
    }
    const RESULTS = ['result', 'cleanEdges', 'mergeStats', 'mergeSmallColors', 'exported'];

    // No private or static class members: Playwright compiles them into helpers outside this body.
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
            super(url, options);
            const name = /(\w+)\.worker/.exec(String(url))?.[1] ?? String(url);
            const jobs = new Map<number, StartedJob>();
            // Calls so far in this worker, which can outlive a job.
            let calls: Record<string, number> = {};
            const send = this.postMessage.bind(this);
            this.postMessage = (
                message: unknown,
                transfer?: Transferable[] | StructuredSerializeOptions
            ) => {
                const request = message as { id?: number; type?: string };
                if (typeof request?.id === 'number' && request.type !== 'cancel') {
                    jobs.set(request.id, {
                        request: summary(request as Record<string, unknown>),
                        start: performance.now(),
                        calls,
                        fallback: null,
                    });
                }
                send(message, transfer as StructuredSerializeOptions);
            };
            this.addEventListener('message', (event) => {
                const message = event.data as Record<string, unknown> | undefined;
                if (!message) return;
                const { kernelCalls, ...response } = message;
                if (kernelCalls) calls = kernelCalls as Record<string, number>;
                const job = jobs.get(response.id as number);
                if (!job) return;
                if (response.type === 'wasm-fallback') job.fallback = String(response.reason);
                if (response.type !== 'error' && !RESULTS.includes(response.type as string)) return;
                jobs.delete(response.id as number);
                const ms = performance.now() - job.start;
                if (response.blob) state.__exported = response.blob as Blob;
                // Copied now, because the app may hand the buffer on.
                const pixels = (response.pixels as ArrayBuffer | undefined)?.slice(0);
                const { backend, fallbackReason, ...details } = summary(response);
                void backend;
                const finished = {
                    worker: name,
                    request: job.request,
                    askedForWasm: job.request.backend === 'wasm' || job.request.wasm === true,
                    kernelCalls: Object.fromEntries(
                        Object.entries(calls)
                            .map(([kernel, n]) => [kernel, n - (job.calls[kernel] ?? 0)] as const)
                            .filter(([, n]) => n > 0)
                    ),
                    fallback: job.fallback ?? (fallbackReason as string | undefined) ?? null,
                    error: response.type === 'error' ? String(response.error) : null,
                    ms,
                    details: plain(details),
                };
                state.__wasmJobs.push(
                    (async () => ({
                        ...finished,
                        pixels: pixels ? hex(await crypto.subtle.digest('SHA-256', pixels)) : null,
                    }))()
                );
            });
        }
    };
}

/**
 * Runs in a worker before it has its kernels. Counts the calls of every function the module
 * exports, and sends the counts along with each of the worker's messages.
 */
function countKernelCalls() {
    const calls: Record<string, number> = {};
    const counted = (instance: WebAssembly.Instance) => ({
        exports: Object.fromEntries(
            Object.entries(instance.exports).map(([name, value]) => [
                name,
                typeof value === 'function'
                    ? (...args: unknown[]) => {
                          calls[name] = (calls[name] ?? 0) + 1;
                          return (value as (...args: unknown[]) => unknown)(...args);
                      }
                    : value,
            ])
        ),
    });
    const instantiate = WebAssembly.instantiateStreaming.bind(WebAssembly);
    WebAssembly.instantiateStreaming = async (source, imports) => {
        const { instance, module } = await instantiate(source, imports);
        return { module, instance: counted(instance) as WebAssembly.Instance };
    };
    const post = self.postMessage.bind(self) as (message: unknown, options?: unknown) => void;
    self.postMessage = (message: unknown, options?: unknown) =>
        post({ ...(message as object), kernelCalls: { ...calls } }, options);
}

/** What happens to requests for the `.wasm` file. */
type WasmFile = 'served' | 'blocked';

/** Install before the page loads the app; `dispose` before the next test uses the page. */
export async function watchWasmJobs(page: Page, wasmFile: WasmFile) {
    const responses: { status: number; type: string }[] = [];
    let requests = 0;
    const consoleProblems: string[] = [];
    let ready: Promise<unknown> = Promise.resolve();
    const onWorker = (worker: Worker) => {
        // A worker that ends first has no job left to count.
        const hooked = worker.evaluate(countKernelCalls).catch(() => {});
        ready = Promise.all([ready, hooked]);
    };
    const onConsole = (message: ConsoleMessage) => {
        if (message.type() === 'warning' || message.type() === 'error') {
            consoleProblems.push(message.text());
        }
    };
    const onPageError = (error: Error) => consoleProblems.push(`uncaught: ${error.message}`);
    page.on('worker', onWorker);
    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    const script = await page.addInitScript(observeWorkers);
    await page.route('**/*.wasm', async (route) => {
        requests++;
        if (wasmFile === 'blocked') return route.abort();
        // Workers load the kernels after they start, so holding the file until the counter is in
        // place means that no kernel call is missed.
        await ready;
        await route.continue();
    });
    const onResponse = (response: Response) => {
        if (!response.url().endsWith('.wasm')) return;
        responses.push({
            status: response.status(),
            type: response.headers()['content-type'] ?? '',
        });
    };
    page.on('response', onResponse);

    return {
        /** Requests for the `.wasm` file so far. */
        requests: () => requests,
        responses,
        consoleProblems,
        /** The jobs finished so far, oldest first. */
        jobs: () => page.evaluate(() => Promise.all((window as unknown as JobWindow).__wasmJobs)),
        dispose: async () => {
            await script.dispose();
            await page.unroute('**/*.wasm');
            page.off('worker', onWorker);
            page.off('console', onConsole);
            page.off('pageerror', onPageError);
            page.off('response', onResponse);
        },
    };
}

/** The 3MF the last export returned, read from the page in pieces. */
export async function readExported(page: Page, write: (bytes: Buffer) => void): Promise<void> {
    const PIECE = 16 << 20;
    const size = await page.evaluate(() => (window as unknown as JobWindow).__exported!.size);
    for (let at = 0; at < size; at += PIECE) {
        const base64 = await page.evaluate(
            async ([from, to]) => {
                const piece = (window as unknown as JobWindow).__exported!.slice(from, to);
                const reader = new FileReader();
                await new Promise((resolve, reject) => {
                    reader.onload = resolve;
                    reader.onerror = () => reject(reader.error);
                    reader.readAsDataURL(piece);
                });
                return (reader.result as string).split(',')[1];
            },
            [at, at + PIECE]
        );
        write(Buffer.from(base64, 'base64'));
    }
}
