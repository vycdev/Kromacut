// Builds the app for the browser tests, or keeps dist/ when it already holds this exact build. The
// key covers the content of every file the build can read, so a changed file, another branch or a
// dist/ from another build all build again. CI always builds.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const stampFile = path.join(root, 'node_modules/.cache/kromacut-e2e-build.json');

// The build only type checks these, which CI's checks job does too. Everything else counts.
const NOT_BUILT = /^(tests\/|\.github\/|\.claude\/|AGENTS\.md$)/;
// Settings of a test run that the build never sees, so a new port does not build again.
const NOT_BUILD_ENV = /^KROMACUT_E2E_(?!BUNDLE_ONLY)/;
// Vite's and our own settings, and those of the Rust compiler that builds the kernels.
const BUILD_ENV = /^(VITE_|KROMACUT_|NODE_ENV$|RUST|CARGO_|WASM_BINDGEN$)/;

function listFiles(folder) {
    return readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .sort();
}

/** Identifies the sources, build settings and installed packages of a build in `folder`. */
export function buildKey(folder, script, env = process.env) {
    const listed = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
        cwd: folder,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
    // Without Git there is no list of sources, so nothing can be reused.
    if (listed.status !== 0) return undefined;
    const hash = createHash('sha256').update(`${script}\n${process.version}\n`);
    if (env.KROMACUT_SKIP_WASM !== '1') {
        hash.update(`${spawnSync('rustc', ['--version'], { encoding: 'utf8' }).stdout}\n`);
    }
    for (const name of Object.keys(env).sort()) {
        if (BUILD_ENV.test(name) && !NOT_BUILD_ENV.test(name)) {
            hash.update(`${name}=${env[name]}\n`);
        }
    }
    const sources = new Set(listed.stdout.split('\0').filter((file) => !NOT_BUILT.test(file)));
    // Not in Git, but read by Vite and npm.
    for (const file of readdirSync(folder)) if (file.startsWith('.env')) sources.add(file);
    sources.add('node_modules/.package-lock.json');
    for (const file of [...sources].filter(Boolean).sort()) {
        hash.update(`${file}\n`);
        try {
            hash.update(
                createHash('sha256')
                    .update(readFileSync(path.join(folder, file)))
                    .digest()
            );
        } catch {
            hash.update('missing'); // Deleted but still in the index.
        }
    }
    return hash.digest('hex');
}

/** Identifies the files in dist/ and the generated kernels, so another build is never served. */
export function outputKey(folder) {
    const hash = createHash('sha256');
    try {
        const pkg = path.join(folder, 'src/wasm/pkg');
        // A build without WebAssembly has no kernels.
        const kernels = existsSync(pkg) ? listFiles(pkg) : [];
        for (const files of [listFiles(path.join(folder, 'dist')), kernels]) {
            for (const file of files) {
                const { size, mtimeMs } = statSync(file);
                hash.update(`${path.relative(folder, file)} ${size} ${mtimeMs}\n`);
            }
        }
    } catch {
        return undefined;
    }
    return hash.digest('hex');
}

function build() {
    const script = process.env.KROMACUT_E2E_BUNDLE_ONLY ? 'build:bundle' : 'build';
    const key = process.env.CI ? undefined : buildKey(root, script);
    let stamp;
    try {
        stamp = JSON.parse(readFileSync(stampFile, 'utf8'));
    } catch {
        // No earlier build.
    }
    if (key && stamp?.key === key && stamp.output && stamp.output === outputKey(root)) {
        console.log('dist/ is up to date with the sources; not building again.');
        return 0;
    }
    // A build that fails halfway must not leave a stamp behind.
    rmSync(stampFile, { force: true });
    const result = spawnSync('npm', ['run', script], {
        cwd: root,
        stdio: 'inherit',
        // npm is a .cmd file on Windows.
        shell: process.platform === 'win32',
    });
    if (result.status !== 0) return result.status ?? 1;
    // Nothing is recorded when a source changed while the build ran.
    if (key && key === buildKey(root, script)) {
        mkdirSync(path.dirname(stampFile), { recursive: true });
        writeFileSync(stampFile, JSON.stringify({ key, output: outputKey(root) }));
    }
    return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = build();
