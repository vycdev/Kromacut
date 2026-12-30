// Builds the WebAssembly kernels into src/wasm/pkg, where the dedither worker finds them.
// Needs Rust with the wasm32-unknown-unknown target and wasm-bindgen-cli at the exact version of
// the wasm-bindgen crate in wasm/Cargo.lock. Set KROMACUT_SKIP_WASM=1 to build without
// WebAssembly; the app then uses its JavaScript kernels. KROMACUT_WASM_PREBUILT=1 keeps the package
// that is already there; CI sets it after restoring the package for exactly these sources.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspace = path.join(root, 'wasm');
const outDir = path.join(root, 'src/wasm/pkg');

if (process.env.KROMACUT_SKIP_WASM === '1') {
    rmSync(outDir, { recursive: true, force: true });
    console.log('KROMACUT_SKIP_WASM=1: building without WebAssembly kernels.');
    process.exit(0);
}

function fail(message) {
    console.error(`build-wasm: ${message}\nSet KROMACUT_SKIP_WASM=1 to build without WebAssembly.`);
    process.exit(1);
}

if (process.env.KROMACUT_WASM_PREBUILT === '1') {
    for (const name of ['kromacut_wasm.js', 'kromacut_wasm_bg.wasm']) {
        if (!existsSync(path.join(outDir, name))) fail(`KROMACUT_WASM_PREBUILT=1 but no ${name}`);
    }
    console.log('KROMACUT_WASM_PREBUILT=1: using the WebAssembly kernels already built.');
    process.exit(0);
}

function run(command, args, options = {}) {
    const result = spawnSync(command, args, { stdio: 'inherit', ...options });
    if (result.error) fail(`could not run ${command}: ${result.error.message}`);
    if (result.status !== 0) fail(`${command} ${args.join(' ')} exited with ${result.status}`);
}

// Windows checkouts may have CRLF line endings.
const lock = readFileSync(path.join(workspace, 'Cargo.lock'), 'utf8').replaceAll('\r\n', '\n');
const bindgenVersion = /\[\[package\]\]\nname = "wasm-bindgen"\nversion = "([^"]+)"/.exec(
    lock
)?.[1];
if (!bindgenVersion) fail('wasm/Cargo.lock has no wasm-bindgen package');

const cargoHomeBindgen = path.join(
    process.env.CARGO_HOME ?? path.join(homedir(), '.cargo'),
    'bin',
    process.platform === 'win32' ? 'wasm-bindgen.exe' : 'wasm-bindgen'
);
const bindgen =
    process.env.WASM_BINDGEN ?? (existsSync(cargoHomeBindgen) ? cargoHomeBindgen : 'wasm-bindgen');
const version = spawnSync(bindgen, ['--version'], { encoding: 'utf8' });
if (version.error || version.status !== 0) {
    fail(
        `wasm-bindgen-cli not found; install it with cargo install wasm-bindgen-cli --version ${bindgenVersion} --locked`
    );
}
const installed = version.stdout.trim().split(/\s+/).pop();
if (installed !== bindgenVersion) {
    fail(`wasm-bindgen-cli ${installed} does not match the wasm-bindgen ${bindgenVersion} crate`);
}

// CI pins the toolchain through KROMACUT_WASM_TOOLCHAIN; locally the default toolchain is used.
const toolchain = process.env.KROMACUT_WASM_TOOLCHAIN;
// Explicit, so a CARGO_TARGET_DIR override cannot leave wasm-bindgen reading a stale binary.
const targetDir = path.join(workspace, 'target');
run(
    'cargo',
    [
        ...(toolchain ? [`+${toolchain}`] : []),
        'build',
        '--release',
        '--locked',
        '--target',
        'wasm32-unknown-unknown',
        '--target-dir',
        targetDir,
    ],
    { cwd: workspace }
);
rmSync(outDir, { recursive: true, force: true });
run(bindgen, [
    '--target',
    'web',
    '--out-dir',
    outDir,
    '--out-name',
    'kromacut_wasm',
    '--no-typescript',
    path.join(targetDir, 'wasm32-unknown-unknown/release/kromacut_wasm.wasm'),
]);
console.log(`Built WebAssembly kernels into ${path.relative(root, outDir)}`);
