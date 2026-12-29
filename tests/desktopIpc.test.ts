import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

test('no desktop window is suspended while it is hidden', () => {
    const config = JSON.parse(readFileSync(resolve('src-tauri/tauri.conf.json'), 'utf8'));
    assert.ok(config.app.windows.length > 0);
    // Without this, macOS stops the whole page, workers included, about four minutes after its
    // window is minimized or the screen locks. A long Auto-paint search then never finishes.
    for (const window of config.app.windows) assert.equal(window.backgroundThrottling, 'disabled');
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
