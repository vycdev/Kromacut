import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const testsRoot = fileURLToPath(new URL('.', import.meta.url));

// `--quick` (npm run test:quick) skips the slow golden and parity tests; see helpers/slowTest.ts.
if (process.argv.includes('--quick')) process.env.KROMACUT_QUICK_TESTS = '1';

function findTestFiles(directory: string): string[] {
    const files: string[] = [];

    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);

        if (entry.isDirectory()) {
            files.push(...findTestFiles(path));
        } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
            files.push(path);
        }
    }

    return files;
}

const testFiles = findTestFiles(testsRoot).sort((a, b) =>
    relative(testsRoot, a).localeCompare(relative(testsRoot, b))
);

if (process.argv.includes('--parallel')) {
    // One process per test file, several at a time (`npm run test:parallel`, `test:quick`). The
    // files share no state. CI uses test:parallel and npm test runs the same files serially.
    const concurrency = Math.max(1, Math.min(8, availableParallelism() - 1));
    const result = spawnSync(
        process.execPath,
        [
            '--no-warnings',
            '--experimental-strip-types',
            '--test',
            `--test-concurrency=${concurrency}`,
            ...testFiles,
        ],
        {
            stdio: 'inherit',
            // The files import much of the same code, which each process would otherwise strip of
            // types and compile again. CI starts with an empty cache, where it saves nothing.
            env: process.env.CI
                ? process.env
                : {
                      NODE_COMPILE_CACHE: join(testsRoot, '../node_modules/.cache/node-compile'),
                      ...process.env,
                  },
        }
    );
    process.exitCode = result.status ?? 1;
} else {
    for (const file of testFiles) {
        await import(pathToFileURL(file).href);
    }
}
