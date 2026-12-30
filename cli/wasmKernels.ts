/**
 * The WebAssembly kernels `npm run build:wasm` puts into src/wasm/pkg, for the command line. The
 * app loads the same ones through Vite (src/lib/wasmKernels.ts). Without the package, or when it
 * does not load, everything runs in JavaScript with the same result.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { ColorPassWasm } from '../src/lib/colorPassesWasm.ts';
import type { ZipEntryWasm } from '../src/lib/zipEntryWasm.ts';
import type { CommandContext } from './context.ts';

type WasmKernels = ColorPassWasm & ZipEntryWasm;

const PACKAGE = new URL('../src/wasm/pkg/', import.meta.url);

/** The kernels in `folder`, or null to do without. */
export async function loadWasmKernels(
    context: Pick<CommandContext, 'log'>,
    folder = PACKAGE
): Promise<WasmKernels | null> {
    const glue = new URL('kromacut_wasm.js', folder);
    if (!existsSync(glue)) return null;
    try {
        const module = await readFile(new URL('kromacut_wasm_bg.wasm', folder));
        const kernels = (await import(glue.href)) as WasmKernels & {
            initSync: (options: { module: Uint8Array }) => Pick<WasmKernels, 'memory'>;
        };
        return { ...kernels, memory: kernels.initSync({ module }).memory };
    } catch (error) {
        logWasmFailure(context)(error instanceof Error ? error.message : String(error));
        return null;
    }
}

/** Says that JavaScript takes over; not a warning, as the result is the same. */
export const logWasmFailure = (context: Pick<CommandContext, 'log'>) => (reason: string) =>
    context.log(`Continuing without WebAssembly: ${reason}`);
