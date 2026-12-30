import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { buildKey, outputKey } from '../scripts/build-for-e2e.mjs';

test('the browser tests only reuse a build of exactly the current sources', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'kromacut-build-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const write = (file: string, text: string) => {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), text);
    };
    const key = (env = {}, script = 'build') => buildKey(root, script, env);
    spawnSync('git', ['init', '-q'], { cwd: root });
    write('.gitignore', 'dist\nnode_modules\n.env.local\nsrc/wasm/pkg\n');
    write('src/App.tsx', 'export {};');
    const first = key();
    assert.ok(first);
    assert.equal(key(), first);

    // Not built: specs, and where a test run serves the app.
    write('tests/e2e/app.spec.ts', 'export {};');
    assert.equal(key({ KROMACUT_E2E_PORT: '47000', PATH: '/bin' }), first);

    const seen = new Set([first]);
    const changes = (name: string, value: string | undefined) => {
        assert.ok(value && !seen.has(value), name);
        seen.add(value);
    };
    changes('the light build', key({ KROMACUT_E2E_BUNDLE_ONLY: '1' }, 'build:bundle'));
    changes('no WebAssembly', key({ KROMACUT_SKIP_WASM: '1' }));
    changes('other Rust flags', key({ RUSTFLAGS: '-C opt-level=1' }));
    write('src/App.tsx', 'export const a = 1;');
    changes('an edited file', key());
    write('src/New.tsx', 'export {};');
    changes('a file Git does not know yet', key());
    write('.env.local', 'VITE_A=1');
    changes('an ignored .env file', key());
    write('node_modules/.package-lock.json', '{}');
    changes('other packages', key());
    rmSync(join(root, 'src/New.tsx'));
    changes('a deleted file', key());

    assert.equal(outputKey(root), undefined);
    write('dist/index.html', 'one');
    const withoutKernels = outputKey(root);
    assert.ok(withoutKernels);
    write('src/wasm/pkg/kernels.wasm', 'one');
    const built = outputKey(root);
    assert.notEqual(built, withoutKernels);
    assert.equal(outputKey(root), built);
    utimesSync(join(root, 'dist/index.html'), 1, 1);
    assert.notEqual(outputKey(root), built);
});
