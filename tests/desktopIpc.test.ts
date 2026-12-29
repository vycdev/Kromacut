import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { keepRunningWhileHidden, LONG_JOB_MS } from '../src/lib/longJobs.ts';
import { loadProjectFolder } from '../src/lib/projectFolder.ts';

test('the desktop CSP allows the IPC protocol and no other new addresses', () => {
    const config = JSON.parse(readFileSync(resolve('src-tauri/tauri.conf.json'), 'utf8'));
    const directives = new Map<string, string[]>(
        config.app.security.csp.split(';').map((directive: string) => {
            const [name, ...sources] = directive.trim().split(/\s+/);
            return [name, sources];
        })
    );
    // Without these, Tauri sends every message as JSON: raw bytes become number arrays, which broke
    // Open in slicer and the projects folder. macOS and Linux use ipc:, Windows http://ipc.localhost.
    const ipc = ['ipc:', 'http://ipc.localhost'];
    const connect = directives.get('connect-src') ?? [];
    for (const source of ipc) assert.ok(connect.includes(source), `connect-src needs ${source}`);
    for (const source of connect) {
        assert.ok(
            source === "'self'" || ipc.includes(source) || /^https:\/\/[\w.-]+(\/|$)/.test(source),
            `connect-src should not allow ${source}`
        );
    }
    assert.deepEqual(directives.get('default-src'), ["'self'"]);
});

/** A promise the test ends. */
function job<Result = void>() {
    let resolve!: (result: Result) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<Result>((done, fail) => ((resolve = done), (reject = fail)));
    return { promise, resolve, reject };
}

/** Runs the script the Mac app waits for (`long_jobs.rs`) in a page of its own. */
function macWait() {
    const rust = readFileSync(resolve('src-tauri/src/long_jobs.rs'), 'utf8');
    const script = /WAIT_FOR_JOBS: &str = r#"([^]*?)"#;/.exec(rust)?.[1];
    assert.ok(script);
    const page = new EventTarget();
    const wait = { over: false, leave: () => page.dispatchEvent(new Event('pagehide')) };
    const run = new Function('window', 'addEventListener', `return (async () => {${script}})()`);
    run(globalThis, page.addEventListener.bind(page)).then(() => (wait.over = true));
    return wait;
}

test('the Mac app waits for each long job, and only while it runs', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const settled = () => new Promise((done) => setImmediate(done));
    const waits: ReturnType<typeof macWait>[] = [];
    const host = globalThis as { isTauri?: boolean; window?: unknown };
    const before = host.window;
    host.isTauri = true;
    const invoke = async (command: string) => {
        assert.equal(command, 'wait_for_long_jobs');
        waits.push(macWait());
    };
    host.window = Object.assign(globalThis, { __TAURI_INTERNALS__: { invoke } });
    try {
        // A short job never reaches the app.
        const short = job<string>();
        const kept = keepRunningWhileHidden(short.promise);
        t.mock.timers.tick(LONG_JOB_MS - 1);
        short.resolve('plan');
        assert.equal(await kept, 'plan');
        t.mock.timers.tick(LONG_JOB_MS);
        assert.equal(waits.length, 0);

        // Two at once: the first one ending does not stop the wait for the second.
        const first = job();
        const second = job();
        void keepRunningWhileHidden(first.promise);
        t.mock.timers.tick(LONG_JOB_MS);
        void keepRunningWhileHidden(second.promise).catch(() => {});
        t.mock.timers.tick(LONG_JOB_MS);
        await settled();
        assert.deepEqual(
            waits.map((wait) => wait.over),
            [false, false]
        );
        first.resolve();
        await settled();
        assert.deepEqual(
            waits.map((wait) => wait.over),
            [true, false]
        );
        // A job that fails or is cancelled ends the wait like one that finishes.
        second.reject(new Error('cancelled'));
        await settled();
        assert.equal(waits[1].over, true);

        // So does leaving the page, with the job still running.
        void keepRunningWhileHidden(new Promise(() => {}));
        t.mock.timers.tick(LONG_JOB_MS);
        await settled();
        assert.equal(waits[2].over, false);
        waits[2].leave();
        await settled();
        assert.equal(waits[2].over, true);
    } finally {
        delete host.isTauri;
        delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
        delete (globalThis as { __KROMACUT_LONG_JOBS__?: unknown }).__KROMACUT_LONG_JOBS__;
        host.window = before;
    }
});

test('projects are read from raw bytes and from the number array of the JSON fallback', async () => {
    const bytes = [80, 75, 3, 4, 0, 255];
    let answer: unknown;
    const invoke = async (command: string) =>
        command === 'project_folder' ? { name: 'Prints', path: '/prints' } : answer;
    const host = globalThis as { isTauri?: boolean; window?: unknown };
    const before = host.window;
    host.isTauri = true;
    host.window = { __TAURI_INTERNALS__: { invoke } };
    try {
        const folder = await loadProjectFolder();
        assert.ok(folder);
        for (answer of [new Uint8Array(bytes).buffer, bytes]) {
            const blob = await folder.shelf.read('Fox.kproj');
            assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], bytes);
        }
    } finally {
        delete host.isTauri;
        host.window = before;
    }
});
