/**
 * Ways for long-running work to give the event loop a turn. They differ in when they resume, so
 * pick the kind a loop needs rather than swapping one for another:
 *
 * - `yieldToEventLoop`: a new task (setTimeout 0). Input, timers and a paint can run first. Works
 *   on the main thread, in workers and in Node (the CLI), so `src/lib` code that also runs
 *   headless uses it.
 * - `nextAnimationFrame`: the next requestAnimationFrame callback, just before a paint. Main
 *   thread only; it does not resume while the tab is hidden.
 * - `afterNextPaint`: a task after the next frame, so whatever was drawn before it is on screen.
 * - `delay`: a timer of a given length.
 */

/** Resolves in a new task (setTimeout 0). */
export function yieldToEventLoop(): Promise<void> {
    return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** Resolves in the next animation frame callback. Main thread only. */
export function nextAnimationFrame(): Promise<void> {
    return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/** Resolves in a task after the next animation frame, once the frame was painted. */
export function afterNextPaint(): Promise<void> {
    return new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

/** Resolves after `ms` milliseconds. */
export function delay(ms: number): Promise<void> {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * A time-sliced yield for loops: each call yields with `yieldNow` only once `intervalMs` of work
 * has passed since the last yield, and otherwise returns at once.
 */
export function createYielder(
    intervalMs = 30,
    yieldNow: () => Promise<void> = yieldToEventLoop
): () => Promise<void> {
    let last = performance.now();
    return async () => {
        const now = performance.now();
        if (now - last >= intervalMs) {
            await yieldNow();
            last = performance.now();
        }
    };
}
