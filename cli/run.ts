/** Entry point: `node --experimental-strip-types cli/run.ts <command> ...`. */
import { EXIT_CODES } from './errors.ts';
import { runCli } from './main.ts';

runCli(process.argv.slice(2)).then(
    (code) => {
        process.exitCode = code;
    },
    (error: unknown) => {
        process.stderr.write(`error: ${error instanceof Error ? error.stack : String(error)}\n`);
        process.exitCode = EXIT_CODES.INTERNAL;
    }
);
