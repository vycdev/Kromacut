import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { changedTests } from './helpers/testInputs.mjs';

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

/** Shared by every worktree of this clone, so a pass on one branch counts on the others. */
function passesFolder(): string {
    const { status, stdout } = spawnSync(
        'git',
        ['rev-parse', '--path-format=absolute', '--git-common-dir'],
        { cwd: testsRoot, encoding: 'utf8' }
    );
    return status === 0
        ? join(stdout.trim(), 'kromacut-test-passes')
        : join(testsRoot, '../node_modules/.cache/kromacut-test-passes');
}

/** Runs one process per test file, several at a time. The files share no state. */
function runInProcesses(files: string[], env?: NodeJS.ProcessEnv, imports: string[] = []): void {
    const concurrency = Math.max(1, Math.min(8, availableParallelism() - 1));
    const result = spawnSync(
        process.execPath,
        [
            '--no-warnings',
            '--experimental-strip-types',
            ...imports.flatMap((url) => ['--import', url]),
            '--test',
            `--test-concurrency=${concurrency}`,
            ...files,
        ],
        { stdio: 'inherit', env: { ...process.env, ...env } }
    );
    process.exitCode = result.status ?? 1;
}

if (process.argv.includes('--changed')) {
    // `npm run test:changed`: only the test files that have not passed yet with the current
    // content of everything they read; see helpers/testInputs.mjs.
    const passes = passesFolder();
    const names = testFiles.map((file) =>
        relative(join(testsRoot, '..'), file).replaceAll('\\', '/')
    );
    const files = changedTests(passes, names);
    const unchanged = names.length - files.length;
    console.log(
        `${files.length} test files to run; ${unchanged} already passed with these sources.`
    );
    if (files.length > 0) {
        const recorder = new URL('./helpers/testInputs.mjs', import.meta.url).href;
        runInProcesses(files, { KROMACUT_TEST_PASSES: passes }, [recorder]);
    }
} else if (process.argv.includes('--parallel')) {
    // `npm run test:parallel`, `test:quick`. CI uses test:parallel and npm test runs the same files
    // serially.
    runInProcesses(testFiles);
} else {
    for (const file of testFiles) {
        await import(pathToFileURL(file).href);
    }
}
