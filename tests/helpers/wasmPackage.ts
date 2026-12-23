import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ZipEntryWasm } from '../../src/lib/zipEntryWasm.ts';

const pkg = resolve(fileURLToPath(new URL('../..', import.meta.url)), 'src/wasm/pkg');
const gluePath = resolve(pkg, 'kromacut_wasm.js');
const binaryPath = resolve(pkg, 'kromacut_wasm_bg.wasm');
const built = existsSync(gluePath) && existsSync(binaryPath);

// CI builds the package before the unit tests, so a missing one there is a failure, not a skip.
if (!built && process.env.CI) {
    throw new Error('src/wasm/pkg is missing; run npm run build:wasm before the tests');
}

/** The `skip` option of tests that need the built kernels. */
export const skipWithoutWasm = built ? false : 'src/wasm/pkg is not built; run npm run build:wasm';

let kernels: Required<ZipEntryWasm> | undefined;

/** The built export kernel, loaded once per test file. */
export async function loadExportKernel(): Promise<Required<ZipEntryWasm>> {
    if (!kernels) {
        const glue = await import(pathToFileURL(gluePath).href);
        const { memory } = glue.initSync({ module: readFileSync(binaryPath) });
        kernels = { memory, ZipEntry: glue.ZipEntry };
    }
    return kernels;
}
