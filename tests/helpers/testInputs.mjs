// Remembers, for `npm run test:changed`, which files of the repository each unit test file read when
// it last passed, and what was in them. As a `--import` module it records one test file, with the
// Node processes and workers it starts. A test that starts any other program, or reads in a way that
// is not recorded, is never remembered, because what it read is unknown.
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
// Before the wrappers below, so that hashing records nothing.
const { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync } = fs;
const { rmSync, statSync, writeFileSync } = fs;
/** Enough for the branches that are worked on side by side. */
const KEPT_PASSES = 12;

/** Installed packages count through their lockfile; Vite's scratch folder does not matter. */
const UNTRACED = /^(node_modules|dist\/\.vite-test-cache)(\/|$)/;

const digest = (content) => createHash('sha256').update(content).digest('hex').slice(0, 24);

const EXISTS = 'exists:';

/**
 * What `input` holds: a file's content, a folder's entries, or that there is nothing. After
 * `exists:` only whether it is a file or a folder counts.
 */
export function inputState(input) {
    const kind = input.startsWith(EXISTS);
    const full = path.join(root, kind ? input.slice(EXISTS.length) : input);
    try {
        const folder = statSync(full).isDirectory();
        if (kind) return folder ? 'folder' : 'file';
        return folder ? digest(readdirSync(full).sort().join('\n')) : digest(readFileSync(full));
    } catch {
        return 'missing';
    }
}

/** Node, the installed packages and the variables that tests read apply to every test file. */
export function sharedState(env = process.env) {
    const names = Object.keys(env).filter((name) =>
        /^(KROMACUT_(?!TEST_(PASSES|LOG)$)|CI$|TZ$|LANG$|LC_)/.test(name)
    );
    return digest(
        [
            process.version,
            process.platform,
            process.arch,
            inputState('package-lock.json'),
            inputState('node_modules/.package-lock.json'),
            inputState('tests/helpers/testInputs.mjs'),
            ...names.sort().map((name) => `${name}=${env[name]}`),
        ].join('\n')
    );
}

const passesFile = (folder, test) => path.join(folder, `${test.replaceAll(/[\\/]/g, '_')}.json`);

export function readPasses(folder, test) {
    try {
        return JSON.parse(readFileSync(passesFile(folder, test), 'utf8'));
    } catch {
        return [];
    }
}

function rememberPass(folder, test, pass) {
    const same = ({ shared, inputs }) =>
        shared === pass.shared && JSON.stringify(inputs) === JSON.stringify(pass.inputs);
    const passes = [pass, ...readPasses(folder, test).filter((earlier) => !same(earlier))];
    mkdirSync(folder, { recursive: true });
    // Other worktrees share this folder, so never leave a half-written file.
    const partial = `${passesFile(folder, test)}.${process.pid}`;
    try {
        writeFileSync(partial, JSON.stringify(passes.slice(0, KEPT_PASSES)));
        renameSync(partial, passesFile(folder, test));
    } catch {
        // Windows refuses while another worktree reads the file. The test then just runs again.
        rmSync(partial, { force: true });
    }
}

function record() {
    const { KROMACUT_TEST_PASSES: folder, KROMACUT_TEST_LOG: inherited } = process.env;
    const test = path.relative(root, process.argv[1] ?? '').replaceAll('\\', '/');
    // `node --test` loads this module too, before it starts a process for each test file.
    const isRunner = process.execArgv.includes('--test');
    const isTest = !inherited && isMainThread && !isRunner && test.endsWith('.test.ts');
    if (!folder || (!inherited && !isTest)) return;
    mkdirSync(folder, { recursive: true });
    const log = inherited ?? `${passesFile(folder, test)}.${process.pid}.log`;
    // Read here, before the test can set variables of its own.
    const shared = isTest ? sharedState() : undefined;
    process.env.KROMACUT_TEST_LOG = log;
    // The Node processes a test starts load this module as well.
    if (isTest) {
        process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --import ${import.meta.url}`;
    }

    const noted = new Set();
    const note = (target, prefix = '') => {
        if (typeof target !== 'string' && !(target instanceof URL) && !Buffer.isBuffer(target))
            return;
        let file = String(target);
        if (file.startsWith('file:')) file = fileURLToPath(file.split('?')[0]);
        file = path.relative(root, path.resolve(file)).replaceAll('\\', '/');
        if (file.startsWith('..') || path.isAbsolute(file) || UNTRACED.test(file)) return;
        const input = prefix + file;
        if (noted.has(input)) return;
        noted.add(input);
        // The state at the first read: a file edited while the test runs must not count as passed.
        appendFileSync(log, `${inputState(input)} ${input}\n`);
    };

    registerHooks({
        load(url, context, next) {
            if (url.startsWith('file:')) note(url);
            return next(url, context);
        },
    });
    const watch = (owner, names, prefix) => {
        for (const name of names) {
            const original = owner[name];
            owner[name] = Object.assign(function (target, ...rest) {
                note(target, prefix);
                return original.call(this, target, ...rest);
            }, original);
        }
    };
    const unknown = (what) => appendFileSync(log, `unknown ${what}\n`);
    // These read whole folders, or files that only Node's own code sees.
    for (const owner of [fs, fs.promises]) {
        for (const name of ['cp', 'cpSync', 'glob', 'globSync']) {
            const original = owner[name];
            if (!original) continue;
            owner[name] = function (...args) {
                unknown(name);
                return original.apply(this, args);
            };
        }
    }
    const reads = ['copyFile', 'open', 'opendir', 'readdir', 'readFile'];
    const checks = ['access', 'lstat', 'realpath', 'stat'];
    const sync = (names) => names.map((name) => `${name}Sync`);
    watch(fs, [...reads, ...sync(reads), 'createReadStream', 'openAsBlob']);
    watch(fs, [...checks, ...sync(checks), 'exists', 'existsSync'], EXISTS);
    watch(fs.promises, reads);
    watch(fs.promises, checks, EXISTS);
    // A Node process started with variables of its own only records if they still say so.
    const records = (args) => {
        const env = args.find((arg) => arg?.env)?.env;
        return (
            !env || (env.KROMACUT_TEST_LOG === log && env.NODE_OPTIONS?.includes(import.meta.url))
        );
    };
    const starters = ['exec', 'execFile', 'execFileSync', 'execSync', 'fork', 'spawn', 'spawnSync'];
    for (const name of starters) {
        const original = childProcess[name];
        childProcess[name] = Object.assign(function (command, ...rest) {
            const isNode = name === 'fork' || command === process.execPath;
            // Vite passes esbuild its input.
            const traced = isNode ? records(rest) : /[\\/]node_modules[\\/].*esbuild/.test(command);
            if (!traced) unknown(command);
            return original.call(this, command, ...rest);
        }, original);
    }
    syncBuiltinESMExports();

    if (!isTest) return;
    process.on('exit', (code) => {
        const lines = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
        rmSync(log, { force: true });
        if (code !== 0 || lines.some((line) => line.startsWith('unknown '))) return;
        const inputs = {};
        for (const line of lines) {
            const file = line.slice(line.indexOf(' ') + 1);
            const state = line.slice(0, line.indexOf(' '));
            // Two processes saw different content.
            if (inputs[file] && inputs[file] !== state) return;
            inputs[file] = state;
        }
        rememberPass(folder, test, { shared, inputs });
    });
}

/** The test files with no remembered pass on exactly the current files. */
export function changedTests(folder, tests) {
    const shared = sharedState();
    const states = new Map();
    const current = (file) => {
        if (!states.has(file)) states.set(file, inputState(file));
        return states.get(file);
    };
    return tests.filter(
        (test) =>
            !readPasses(folder, test).some(
                (pass) =>
                    pass.shared === shared &&
                    Object.entries(pass.inputs).every(([file, state]) => current(file) === state)
            )
    );
}

record();
