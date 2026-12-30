import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Every e2e suite that must pass before changes land, in run order. Area suites need their own
// server (Vite dev, Vite preview, or the Pages-style 404 server) on their own port, so each one is
// a separate Playwright run. The long @full export matrix in kromacut-flow.spec.ts is excluded;
// run it on demand with test:e2e:matrix, test:e2e:stress, or test:e2e:full.
const E2E_SUITES = [
    'test:e2e',
    'test:e2e:docs',
    'test:e2e:landing',
    'test:e2e:privacy',
    'test:e2e:terms',
    'test:e2e:not-found',
    'test:e2e:i18n',
    'test:e2e:i18n:build',
];
const ON_DEMAND_TAG = '@full';
// Suites run by hand, not by test:e2e:all or CI. The coverage check still counts their configs
// and tests, so nothing is left unreachable.
const ON_DEMAND_SUITES = ['test:e2e:firefox', 'test:e2e:webview2'];

// CI runs the same suites as test:e2e:all, spread over parallel jobs so the slowest job sets the
// wall-clock time. The area suites share AREA_JOBS jobs. The @smoke suite is split by spec file
// over all the jobs, and the area jobs take fewer of its files. Everything is balanced by the
// seconds in e2e-durations.json, measured on CI. Those numbers only balance the jobs: a spec file
// or suite missing from them still runs, counted as a typical one.
// scripts/update-e2e-durations.mjs refreshes them from finished CI runs.
const SMOKE_SCRIPT = 'test:e2e';
// With the other jobs this keeps one run within the 20 jobs GitHub runs at once.
const CI_JOBS = 16;
const AREA_JOBS = 2;
// Building the app, which every job does once, and starting the server of the @smoke suite.
const SMOKE_START_SECONDS = 20;
// CI machines have four cores, so each job runs two tests at once, also from the same file. A third
// was no faster. Local runs keep one, because the machine is usually doing something else.
const CI_BROWSERS = 2;

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const CONFIG_DIR = 'tests/e2e/config';
const BASE_CONFIG = `${CONFIG_DIR}/playwright.config.ts`;
const scripts = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts;

function suiteArgs(script) {
    const command = scripts[script];
    const words = command?.trim().split(/\s+/) ?? [];
    if (words[0] !== 'playwright' || words[1] !== 'test' || /[&|;<>"'`$]/.test(command)) {
        throw new Error(`${script} must be a plain "playwright test ..." command`);
    }
    return words.slice(1);
}

// A file-name-safe label, used for report folders and CI artifacts.
function suiteName(script) {
    return script.replace(/^test:e2e:?/, '').replaceAll(':', '-') || 'smoke';
}

function configOf(args) {
    const index = args.indexOf('--config');
    return path.posix.normalize(index === -1 ? 'playwright.config.ts' : args[index + 1]);
}

function playwright(args, options = {}) {
    const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
    return spawnSync(process.execPath, [cli, ...args], { cwd: root, ...options });
}

function listReport(args) {
    const result = playwright([...args, '--list', '--reporter=json'], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
    let report;
    try {
        report = JSON.parse(result.stdout);
    } catch {
        // Reported below with stderr.
    }
    // The JSON reporter puts load errors, such as a spec that does not compile, in stdout.
    const problems = report?.errors?.map((error) => error.message) ?? [];
    if (result.status !== 0 || !report || problems.length > 0) {
        const details = [...problems, result.stderr].join('\n').trim();
        throw new Error(`could not list tests for "${args.join(' ')}":\n${details}`);
    }
    return report;
}

function listTests(args) {
    const report = listReport(args);
    const tests = new Map();
    const walk = (suite, titles) => {
        for (const spec of suite.specs ?? []) {
            const tags = spec.tags.map((tag) => `@${tag.replace(/^@/, '')}`);
            tests.set([...titles, spec.title].join(' › '), tags);
        }
        for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
    };
    for (const file of report.suites) walk(file, [file.file]);
    return tests;
}

// Fails when a Playwright config or test would be skipped by test:e2e:all.
function checkE2eCoverage() {
    const errors = [];
    const reachable = [...E2E_SUITES, ...ON_DEMAND_SUITES];
    const configs = new Set(reachable.map((script) => configOf(suiteArgs(script))));
    for (const name of readdirSync(path.join(root, CONFIG_DIR))) {
        const file = `${CONFIG_DIR}/${name}`;
        if (/^playwright(\..+)?\.config\.ts$/.test(name) && !configs.has(file)) {
            errors.push(`${file} is not run by any suite in scripts/run-e2e-suites.mjs`);
        }
    }
    let all;
    const covered = new Set();
    try {
        for (const script of reachable) {
            for (const test of listTests(suiteArgs(script)).keys()) covered.add(test);
        }
        all = listTests(['test', '--config', BASE_CONFIG]);
    } catch (error) {
        return [...errors, error.message];
    }
    for (const [test, tags] of all) {
        if (!covered.has(test) && !tags.includes(ON_DEMAND_TAG)) {
            errors.push(
                `"${test}" is not run by any suite; tag it @smoke or match it in an area config`
            );
        }
    }
    return errors;
}

function readDurations() {
    return JSON.parse(readFileSync(path.join(root, 'scripts/e2e-durations.json'), 'utf8'));
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length === 0 ? 1 : sorted[Math.floor(sorted.length / 2)];
}

// Longest first, each onto the least loaded bin. `loads` has the seconds each bin starts with.
// Ties go by name, so every job computes the same split.
function balance(items, seconds, loads) {
    const fallback = median(Object.values(seconds));
    const weight = (item) => seconds[item] ?? fallback;
    const bins = loads.map((load) => ({ items: [], seconds: load }));
    const ordered = [...items].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
    for (const item of ordered) {
        const bin = bins.reduce((least, next) => (next.seconds < least.seconds ? next : least));
        bin.items.push(item);
        bin.seconds += weight(item);
    }
    return bins.map((bin) => ({ items: bin.items.sort(), seconds: bin.seconds }));
}

// One entry per CI job. Every area suite is in exactly one of them, and each runs its own part of
// the @smoke suite after its area suites. `load` is the seconds before that part's tests.
function ciJobs() {
    const areas = E2E_SUITES.filter((script) => script !== SMOKE_SCRIPT);
    const loads = Array.from({ length: AREA_JOBS }, () => 0);
    const areaBins = balance(areas, readDurations().suites, loads);
    return Array.from({ length: CI_JOBS }, (_, index) => {
        const area = areaBins[index - (CI_JOBS - AREA_JOBS)];
        const suites = area?.items ?? [];
        return {
            id: `e2e-${index + 1}`,
            name: [`smoke ${index + 1}/${CI_JOBS}`, ...suites.map(suiteName)].join(', '),
            suites,
            load: SMOKE_START_SECONDS + (area?.seconds ?? 0),
        };
    });
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

// The @smoke spec files of one job, as Playwright file filters that match only that file.
function smokeShard(jobs, job) {
    const files = listReport(suiteArgs(SMOKE_SCRIPT)).suites.map((suite) => suite.file);
    // A file's seconds are the sum of its tests, which take half as long with two at once.
    const loads = jobs.map(({ load }) => load * CI_BROWSERS);
    const shard = balance(files, readDurations().smokeFiles, loads)[jobs.indexOf(job)];
    return shard.items.map((file) => `/(^|[\\\\/])${escapeRegExp(file)}$/`);
}

// Runs one CI job from ciJobs().
function runCiJob(id, userArgs) {
    const extraArgs = [`--workers=${CI_BROWSERS}`, '--fully-parallel', ...userArgs];
    const jobs = ciJobs();
    const job = jobs.find((candidate) => candidate.id === id);
    if (!job) throw new Error(`no CI e2e job "${id}"; --list prints them`);
    const files = smokeShard(jobs, job);
    buildApp();
    const failures = runSuites(job.suites, extraArgs);
    // Without file filters Playwright would run the whole @smoke suite.
    if (files.length > 0) {
        failures.push(...runSuites([SMOKE_SCRIPT], [...files, ...extraArgs], `smoke-${id}`));
    }
    return { failures, count: job.suites.length + (files.length > 0 ? 1 : 0) };
}

// Every suite but i18n, which uses the dev server, serves the same dist/. Building it once instead
// of in each suite's web server saves six builds in test:e2e:all.
function buildApp() {
    const script = process.env.KROMACUT_E2E_BUNDLE_ONLY ? 'build:bundle' : 'build';
    console.log(`\n=== ${script}\n`);
    const result = spawnSync('npm', ['run', script], {
        cwd: root,
        stdio: 'inherit',
        // npm is a .cmd file on Windows.
        shell: process.platform === 'win32',
    });
    if (result.status !== 0) throw new Error(`npm run ${script} failed`);
}

function runSuites(suites, extraArgs, label) {
    const failures = [];
    for (const script of suites) {
        const name = label ?? suiteName(script);
        console.log(`\n=== ${script} (${scripts[script]})\n`);
        const started = Date.now();
        // Keep each suite's traces and HTML report; later suites would otherwise delete them.
        const result = playwright(
            [...suiteArgs(script), '--output', `test-results/${name}`, ...extraArgs],
            {
                stdio: 'inherit',
                env: {
                    ...process.env,
                    KROMACUT_E2E_FRESH_SERVERS: '1',
                    KROMACUT_E2E_PREBUILT: '1',
                    PLAYWRIGHT_HTML_OUTPUT_DIR: `playwright-report/${name}`,
                },
            }
        );
        const seconds = Math.round((Date.now() - started) / 1000);
        const passed = result.status === 0;
        console.log(`\n=== ${script} ${passed ? 'passed' : 'FAILED'} in ${seconds}s`);
        if (!passed) failures.push(script);
    }
    return failures;
}

function report(failures, count) {
    console.log(
        failures.length === 0
            ? `\nAll ${count} e2e suites passed.`
            : `\nFailed e2e suites: ${failures.join(', ')}`
    );
    if (failures.length > 0) process.exitCode = 1;
}

// --list prints the CI jobs as JSON for the job matrix, --ci-job <id> runs one of them, --check
// only checks coverage, and any other arguments are passed to every suite's Playwright run.
const args = process.argv.slice(2);
if (args[0] === '--list') {
    console.log(JSON.stringify(ciJobs().map(({ id, name }) => ({ id, name }))));
} else if (args[0] === '--ci-job') {
    const { failures, count } = runCiJob(args[1], args.slice(2));
    report(failures, count);
} else {
    const coverageErrors = checkE2eCoverage();
    for (const error of coverageErrors) console.error(`e2e coverage: ${error}`);
    if (args[0] === '--check') {
        if (coverageErrors.length === 0) {
            console.log(
                `Every e2e test is in a suite: test:e2e:all, ${ON_DEMAND_SUITES.join(', ')} ` +
                    `(on demand), or ${ON_DEMAND_TAG}.`
            );
        }
    } else {
        buildApp();
        report(runSuites(E2E_SUITES, args), E2E_SUITES.length);
    }
    if (coverageErrors.length > 0) process.exitCode = 1;
}
