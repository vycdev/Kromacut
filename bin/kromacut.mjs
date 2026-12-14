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

// Pass Ctrl+C and termination on to the CLI and wait for it to stop, so a cancelled export does
// not leave it running on its own.
const FORWARDED_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const forward = (signal) => {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
};
for (const signal of FORWARDED_SIGNALS) process.on(signal, forward);

child.on('exit', (code, signal) => {
    for (const name of FORWARDED_SIGNALS) process.off(name, forward);
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 1);
});
child.on('error', (error) => {
    process.stderr.write(`error: could not start Node: ${error.message}\n`);
    process.exit(1);
});
