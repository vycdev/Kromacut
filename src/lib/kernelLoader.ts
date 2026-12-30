/** How long a job waits for the file; a working connection needs a fraction of it. */
const JOB_WAIT_MS = 3_000;
/**
 * How long a download may take when no job waits for it. While one hangs, jobs run in JavaScript, so
 * this also limits how long that lasts once the connection is back.
 */
export const BACKGROUND_WAIT_MS = 10_000;

/**
 * Loads the WebAssembly kernels once and keeps them. A download that failed or took too long is
 * forgotten, so the next load tries again. Kernels that the browser cannot start, or that were
 * retired, stay failed.
 *
 * The page also notes when a worker missed the kernels. Until the page has downloaded the file
 * itself, which leaves it in the browser's cache for the workers, `expected` is false and jobs run
 * in JavaScript without waiting for it.
 */
export function createKernelLoader<T>(
    fetchFile: (limitMs: number) => Promise<Response>,
    start: (file: Response) => Promise<T>
) {
    let loaded: Promise<T> | undefined;
    let retired: Promise<T> | undefined;
    let missed = false;

    async function downloadAndStart(limitMs: number) {
        let file: Response;
        try {
            file = await fetchFile(limitMs);
            if (!file.ok) throw new Error(`the WebAssembly file answered HTTP ${file.status}`);
            // All of it, so that whatever fails after this is not the connection.
            await file.clone().arrayBuffer();
        } catch (error) {
            // Kernels retired during the download stay retired.
            loaded = retired;
            throw error;
        }
        return start(file);
    }

    const load = (limitMs = JOB_WAIT_MS) => (loaded ??= downloadAndStart(limitMs));

    function retry() {
        load(BACKGROUND_WAIT_MS).then(
            () => (missed = false),
            () => {}
        );
    }

    return {
        load,
        retire(error: Error) {
            loaded = retired = Promise.reject(error);
            // Only callers of `load` observe the rejection.
            retired.catch(() => {});
        },
        noteMiss() {
            missed = true;
            retry();
        },
        expected() {
            if (missed) retry();
            return !missed;
        },
    };
}
