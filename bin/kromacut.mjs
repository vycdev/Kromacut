#!/usr/bin/env node
// Launcher for the Kromacut command line (`npx kromacut`, or `kromacut` after `npm link`).
// The CLI is TypeScript that imports the app's own src/lib code; Node runs it directly with
// type stripping, so there is no separate build step to keep in sync.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../cli/run.ts', import.meta.url));
const child = spawn(
    process.execPath,
    ['--no-warnings', '--experimental-strip-types', entry, ...process.argv.slice(2)],
    { stdio: 'inherit' }
);
child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 1);
});
child.on('error', (error) => {
    process.stderr.write(`error: could not start Node: ${error.message}\n`);
    process.exit(1);
});
