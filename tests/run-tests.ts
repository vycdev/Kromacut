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

// The slowest files, slowest first. A parallel run starts with them, so that none of them is left
// running alone at the end. Only the order depends on this list.
const SLOWEST = [
    'quantizeWasm.test.ts',
    'autoPaintSearchEquivalence.test.ts',
    'optimizer.test.ts',
    'export3mf.test.ts',
    'dedither.test.ts',
    'autoPaintGoldens.test.ts',
    'frontlitCalibration.test.ts',
    'meshWorker.test.ts',
    'cli.test.ts',
    'cachedOptimizerEvidence.test.ts',
    'meshing.test.ts',
    'autoPaintQuality.test.ts',
    'flatPaintMeshing.test.ts',
    'stackMatrixAdaptivePlanner.test.ts',
    'stackMatrixCalibration.test.ts',
    'shapeBorder.test.ts',
];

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

/**
 * Runs one process per test file, several at a time and the slowest first. The files share no state.
 * CI has nothing else to do on its machine; a local run leaves a core free.
 */
function runInProcesses(files: string[], env?: NodeJS.ProcessEnv, imports: string[] = []): void {
    const cores = availableParallelism() - (process.env.CI ? 0 : 1);
    const concurrency = Math.max(1, Math.min(8, cores));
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

function slowestFirst(files: string[]): string[] {
    const rank = (file: string) => {
        const index = SLOWEST.indexOf(relative(testsRoot, file));
        return index === -1 ? SLOWEST.length : index;
    };
    return [...files].sort((a, b) => rank(a) - rank(b));
}

if (process.argv.includes('--changed')) {
    // `npm run test:changed`: only the test files that have not passed yet with the current
    // content of everything they read; see helpers/testInputs.mjs.
    const passes = passesFolder();
    const names = slowestFirst(testFiles).map((file) =>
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
    // serially. `--shard=1/2` runs every second file, so that two CI jobs share the slow ones evenly.
    const shard = process.argv.find((arg) => arg.startsWith('--shard='));
    const [part, parts] = (shard?.slice('--shard='.length) ?? '1/1').split('/').map(Number);
    if (!(part >= 1 && part <= parts)) throw new Error(`Bad ${shard}`);
    runInProcesses(slowestFirst(testFiles).filter((_, index) => index % parts === part - 1));
} else {
    for (const file of testFiles) {
        await import(pathToFileURL(file).href);
    }
}
