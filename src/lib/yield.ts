/**
 * Ways for long-running work to give the event loop a turn. They differ in when they resume, so
 * pick the kind a loop needs rather than swapping one for another:
 *
 * - `yieldToEventLoop`: a new task, a timer on visible pages. Input and a paint can run first. Works
 *   on the main thread, in workers and in Node (the CLI), so `src/lib` code that also runs
 *   headless uses it.
 * - `nextTask`: a new task without the timer's delay, which grows to 4 ms once timers nest and to a
 *   second or more in a hidden tab. For work that yields often.
 * - `nextAnimationFrame`: the next requestAnimationFrame callback, just before a paint. Main
 *   thread only; it does not resume while the tab is hidden.
 * - `nextFrameOrTask`: like `nextAnimationFrame`, but goes on in the background while the tab is
 *   hidden. Main thread only. Work a user started takes this one.
 * - `afterNextPaint`: a task after the next frame, so whatever was drawn before it is on screen.
 *   A hidden tab, which paints nothing, only gets the task.
 * - `delay`: a timer of a given length.
 */

/**
 * Resolves in a new task: a timer in Node and on a visible page, where input and painting need their
 * turn, and a message in workers and hidden pages, where browsers hold timers back.
 */
export function yieldToEventLoop(): Promise<void> {
    if ('WorkerGlobalScope' in globalThis) return nextTask();
    if (typeof document === 'undefined') return delay(0);
    if (document.hidden) return nextTask();
    return new Promise<void>((resolve) => {
        // A tab hidden now would hold the pending timer back, so the change itself ends the wait.
        const finish = () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', finish);
            resolve();
        };
        const timer = setTimeout(finish, 0);
        document.addEventListener('visibilitychange', finish);
    });
}

/** Resolves in a new task that is not a timer (a message), so nothing holds it back. */
export function nextTask(): Promise<void> {
    return new Promise<void>((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
            port1.close();
            resolve();
        };
        port2.postMessage(null);
    });
}

/** Resolves in the next animation frame callback. Main thread only. */
export function nextAnimationFrame(): Promise<void> {
    return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Resolves in the next animation frame callback, or without one once the tab is hidden and gets no
 * frames. Main thread only.
 */
export function nextFrameOrTask(): Promise<void> {
    return new Promise<void>((resolve) => {
        if (document.hidden) {
            // Hidden tabs may run timers only once a second, or once a minute; messages keep going.
            void nextTask().then(resolve);
            return;
        }
        const finish = () => {
            cancelAnimationFrame(frame);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            resolve();
        };
        const onVisibilityChange = () => {
            if (document.hidden) finish();
        };
        const frame = requestAnimationFrame(finish);
        document.addEventListener('visibilitychange', onVisibilityChange);
    });
}

/** Resolves in a task after the next animation frame, once the frame was painted. */
export async function afterNextPaint(): Promise<void> {
    await nextFrameOrTask();
    await yieldToEventLoop();
}

/** Resolves after `ms` milliseconds. */
export function delay(ms: number): Promise<void> {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

let timeSlicing = true;

/**
 * Turns `createYielder`'s yields off (or back on) in this context. Off suits a worker that runs one
 * job at a time: nothing else there needs a turn.
 */
export function setTimeSlicing(enabled: boolean): void {
    timeSlicing = enabled;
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
        if (!timeSlicing) return;
        const now = performance.now();
        if (now - last >= intervalMs) {
            await yieldNow();
            last = performance.now();
        }
    };
}
