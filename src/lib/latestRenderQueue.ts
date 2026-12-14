interface Handlers<Output> {
    /** A finished render for the newest request at the time it started. */
    onResult: (output: Output) => void;
    onError: (error: unknown) => void;
    /** Frees a render that finished after dispose, such as an ImageBitmap. */
    release?: (output: Output) => void;
}

/**
 * Run one render at a time. While a render is running, only the newest request waits: older
 * queued requests are dropped, so a live preview follows a dragged handle without a backlog.
 */
export function createLatestRenderQueue<Input, Output>(
    render: (input: Input, signal: AbortSignal) => Promise<Output>,
    { onResult, onError, release }: Handlers<Output>
) {
    const controller = new AbortController();
    let running = false;
    let queued: { input: Input } | null = null;

    async function pump() {
        if (running || !queued || controller.signal.aborted) return;
        running = true;
        const { input } = queued;
        queued = null;
        try {
            const output = await render(input, controller.signal);
            if (controller.signal.aborted) release?.(output);
            else onResult(output);
        } catch (error) {
            if (!controller.signal.aborted) onError(error);
        } finally {
            running = false;
            void pump();
        }
    }

    return {
        push(input: Input) {
            queued = { input };
            void pump();
        },
        dispose() {
            queued = null;
            controller.abort();
        },
    };
}
