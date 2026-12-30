/**
 * Loads the WebAssembly kernels built into src/wasm/pkg by `npm run build:wasm`, for the
 * dedither, quantize, color cleanup and mesh workers.
 *
 * The globs match nothing when the package was not built (KROMACUT_SKIP_WASM=1, or a dev server
 * without Rust), and the loader then reports no kernels. The small glue module is bundled where it
 * is imported (workers build as IIFE, which cannot split chunks); the `.wasm` file is only fetched
 * here, the first time something asks for WebAssembly.
 */

import type { ColorPassWasm } from './colorPassesWasm.ts';
import type { DeditherWasm } from './deditherWasm.ts';
import type { EdgeCleanWasm } from './edgeCleanWasm.ts';
import { createKernelLoader } from './kernelLoader.ts';
import type { ZipEntryWasm } from './zipEntryWasm.ts';

/** Every kernel class of the package, with the shared memory. */
export type WasmKernels = DeditherWasm & ColorPassWasm & EdgeCleanWasm & ZipEntryWasm;

interface KernelPackage {
    default: (options: { module_or_path: Response }) => Promise<{ memory: WebAssembly.Memory }>;
    Dedither: WasmKernels['Dedither'];
    ColorHistogram: WasmKernels['ColorHistogram'];
    ColorLookup: WasmKernels['ColorLookup'];
    KMeans: WasmKernels['KMeans'];
    MedianCut: WasmKernels['MedianCut'];
    EdgeClean: WasmKernels['EdgeClean'];
    ZipEntry: WasmKernels['ZipEntry'];
}

const packages = import.meta.glob<KernelPackage>('../wasm/pkg/kromacut_wasm.js', { eager: true });
const wasmUrls = import.meta.glob<string>('../wasm/pkg/kromacut_wasm_bg.wasm', {
    query: '?url',
    import: 'default',
    eager: true,
});

const kernels = Object.values(packages)[0];
const url = Object.values(wasmUrls)[0];

const loader = createKernelLoader<WasmKernels>(
    (limitMs) => fetch(url, { signal: AbortSignal.timeout(limitMs) }),
    async (file) => {
        const { memory } = await kernels.default({ module_or_path: file });
        return {
            memory,
            Dedither: kernels.Dedither,
            ColorHistogram: kernels.ColorHistogram,
            ColorLookup: kernels.ColorLookup,
            KMeans: kernels.KMeans,
            MedianCut: kernels.MedianCut,
            EdgeClean: kernels.EdgeClean,
            ZipEntry: kernels.ZipEntry,
        };
    }
);

/** The kernels, or null when this build has none. Rejects when they cannot load in `limitMs`. */
export async function loadWasmKernels(limitMs?: number): Promise<WasmKernels | null> {
    return kernels && url ? loader.load(limitMs) : null;
}

/** On the page: a worker ran in JavaScript because it could not load the kernels. */
export function noteWasmMiss() {
    if (kernels && url) loader.noteMiss();
}

/** On the page: false while a worker would only wait for a file that is hard to get. */
export const wasmExpected = loader.expected;

/**
 * Stops handing out the kernels in this context: later loads reject with `reason`. After a kernel
 * traps, its instance may be left half-updated, so everything from then on runs in JavaScript. The
 * main thread and the mesh worker use this; a dedither worker is discarded after each job instead.
 */
export function retireWasmKernels(reason: string) {
    loader.retire(new Error(`WebAssembly was turned off after an earlier failure (${reason})`));
}
