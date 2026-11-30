/**
 * Loads the WebAssembly kernels built into src/wasm/pkg by `npm run build:wasm`.
 *
 * The globs match nothing when the package was not built (KROMACUT_SKIP_WASM=1, or a dev server
 * without Rust), and the loader then reports no kernels. The small glue module is bundled into the
 * worker (workers build as IIFE, which cannot split chunks); the `.wasm` file is only fetched here,
 * the first time a job asks for WebAssembly.
 */

import type { DeditherWasm } from '../lib/deditherWasm.ts';

interface KernelPackage {
    default: (options: {
        module_or_path: Promise<Response>;
    }) => Promise<{ memory: WebAssembly.Memory }>;
    Dedither: DeditherWasm['Dedither'];
}

const packages = import.meta.glob<KernelPackage>('../wasm/pkg/kromacut_wasm.js', { eager: true });
const wasmUrls = import.meta.glob<string>('../wasm/pkg/kromacut_wasm_bg.wasm', {
    query: '?url',
    import: 'default',
    eager: true,
});

// A stalled download would hold the edit open; give up and let the job run in JavaScript.
const FETCH_TIMEOUT_MS = 10_000;

let loaded: Promise<DeditherWasm | null> | undefined;

export function loadDeditherWasm(): Promise<DeditherWasm | null> {
    loaded ??= (async () => {
        const kernels = Object.values(packages)[0];
        const url = Object.values(wasmUrls)[0];
        if (!kernels || !url) return null;
        const { memory } = await kernels.default({
            module_or_path: fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }),
        });
        return { memory, Dedither: kernels.Dedither };
    })();
    return loaded;
}
