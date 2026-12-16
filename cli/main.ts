/**
 * Kromacut's headless command line. Runs the app's own image, Auto-paint, meshing and export
 * code in Node, so agents and scripts get the same stacks and models as the desktop/web app.
 *
 *   kromacut <command> [arguments] [options]
 *
 * With --json, stdout holds exactly one JSON document:
 *   {"ok": true, "command", "version", "result", "warnings"}
 *   {"ok": false, "command", "version", "error": {"code", "message", "exitCode", "details"}, "warnings"}
 * Progress and diagnostics always go to stderr.
 */
import { readFileSync } from 'node:fs';
import {
    parseArgs,
    renderCommandHelp,
    type CommandSpec,
    type OptionSpec,
    type ParsedOptions,
} from './args.ts';
import { createContext, toJson, type CliStreams, type CommandContext } from './context.ts';
import { CliError, EXIT_CODES, usage } from './errors.ts';
import { autopaintSpec, runAutopaint } from './commands/autopaint.ts';
import { palettesSpec, profilesSpec, runPalettes, runProfiles } from './commands/catalog.ts';
import { exportSpec, runExport } from './commands/export.ts';
import { inspectSpec, runInspect } from './commands/inspect.ts';
import { processSpec, runProcess } from './commands/process.ts';
import type { CommandResult } from './commands/types.ts';

export const CLI_VERSION: string = (
    JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
        version: string;
    }
).version;

/** Bumped when a JSON result changes incompatibly, so agents can check what they parse. */
export const JSON_SCHEMA_VERSION = 1;

export const GLOBAL_OPTIONS: OptionSpec[] = [
    { name: 'json', type: 'boolean', description: 'Print one JSON document on stdout' },
    {
        name: 'quiet',
        alias: 'q',
        type: 'boolean',
        description: 'No progress or warnings on stderr',
    },
    { name: 'help', alias: 'h', type: 'boolean', description: 'Show help' },
];

type Runner = (
    context: CommandContext,
    positionals: string[],
    options: ParsedOptions
) => Promise<CommandResult>;

const schemaSpec: CommandSpec = {
    name: 'schema',
    summary: 'Describe every command, option, exit code and JSON result shape (for agents).',
    positionals: [{ name: 'command', description: 'Only describe this command' }],
    options: [],
    examples: ['kromacut schema --json', 'kromacut schema export --json'],
    output: '{name, version, jsonSchemaVersion, globalOptions, exitCodes, errorCodes, commands:[{name,summary,description,positionals,options:[{name,alias,type,choices,default,min,max,required,description}],examples,output}]}',
};

const COMMANDS: { spec: CommandSpec; run: Runner }[] = [
    { spec: inspectSpec, run: runInspect },
    { spec: processSpec, run: runProcess },
    { spec: autopaintSpec, run: runAutopaint },
    { spec: exportSpec, run: runExport },
    { spec: profilesSpec, run: (context, positionals) => runProfiles(context, positionals) },
    { spec: palettesSpec, run: (context, positionals) => runPalettes(context, positionals) },
    { spec: schemaSpec, run: async (_context, positionals) => runSchema(positionals) },
];

function describeSpec(spec: CommandSpec) {
    return {
        name: spec.name,
        summary: spec.summary,
        description: spec.description ?? null,
        positionals: spec.positionals.map((p) => ({ ...p, required: !!p.required })),
        options: spec.options.map((o) => ({
            name: o.name,
            alias: o.alias ?? null,
            type: o.type,
            choices: o.choices ?? null,
            default: o.default ?? null,
            min: o.min ?? null,
            max: o.max ?? null,
            required: !!o.required,
            description: o.description,
        })),
        examples: spec.examples,
        output: spec.output,
    };
}

function runSchema(positionals: string[]): CommandResult {
    const specs = positionals[0]
        ? [findCommand(positionals[0]).spec]
        : COMMANDS.map((command) => command.spec);
    const result = {
        name: 'kromacut',
        version: CLI_VERSION,
        jsonSchemaVersion: JSON_SCHEMA_VERSION,
        globalOptions: GLOBAL_OPTIONS.map((o) => ({
            name: o.name,
            alias: o.alias ?? null,
            description: o.description,
        })),
        exitCodes: EXIT_CODES,
        errorCodes: {
            USAGE: 'Bad command line: unknown command or option, missing or out-of-range value (exit 2)',
            IO: 'A file could not be read or written (exit 3)',
            INVALID_INPUT: 'A file was read but is not valid for this command (exit 4)',
            UNSUPPORTED_FORMAT: 'The file format is not supported (exit 4)',
            NOT_FOUND: 'A named community profile, palette, profile or filament does not exist (exit 4)',
            FAILED: 'Valid inputs that could not be turned into a result (exit 5)',
            INTERNAL: 'An unexpected error; please report it (exit 1)',
        },
        commands: specs.map(describeSpec),
    };
    return {
        result,
        text: specs.map((spec) => renderCommandHelp(spec, GLOBAL_OPTIONS)).join('\n\n'),
    };
}

function findCommand(name: string) {
    const command = COMMANDS.find((c) => c.spec.name === name);
    if (!command) {
        throw usage(
            `Unknown command "${name}". Commands: ${COMMANDS.map((c) => c.spec.name).join(', ')}`
        );
    }
    return command;
}

function rootHelp(): string {
    const width = Math.max(...COMMANDS.map((c) => c.spec.name.length)) + 2;
    return [
        `kromacut ${CLI_VERSION} — turn images into color-layered 3D prints, without the GUI.`,
        '',
        'Usage: kromacut <command> [arguments] [options]',
        '',
        'Commands:',
        ...COMMANDS.map((c) => `  ${c.spec.name.padEnd(width)}${c.spec.summary}`),
        '',
        'Global options:',
        '  --json          Print one JSON document on stdout ({ok, command, version, result | error, warnings})',
        '  -q, --quiet     No progress or warnings on stderr',
        '  -h, --help      Show help (also: kromacut <command> --help)',
        '  --version       Print the version',
        '',
        'Exit codes: 0 ok, 1 internal error, 2 usage error, 3 file I/O error, 4 invalid input, 5 processing failed.',
        '',
        'Typical agent workflow:',
        '  kromacut inspect photo.jpg --json',
        '  kromacut process photo.jpg --max-size 600 --colors 8 -o reduced.png --json',
        '  kromacut profiles --json',
        '  kromacut autopaint reduced.png --profile <community-id> --json',
        '  kromacut export reduced.png --profile <community-id> -o print.3mf --instructions print.txt --json',
        '',
        'Machine-readable description of every command: kromacut schema --json',
    ].join('\n');
}

/** Pull global flags out of argv wherever they appear (before `--`). */
function splitGlobals(argv: readonly string[]) {
    const rest: string[] = [];
    const flags = { json: false, quiet: false, help: false, version: false };
    let ended = false;
    for (const token of argv) {
        if (!ended && token === '--') {
            ended = true;
            rest.push(token);
            continue;
        }
        if (!ended && token === '--json') flags.json = true;
        else if (!ended && (token === '--quiet' || token === '-q')) flags.quiet = true;
        else if (!ended && (token === '--help' || token === '-h')) flags.help = true;
        else if (!ended && token === '--version') flags.version = true;
        else rest.push(token);
    }
    return { flags, rest };
}

export interface RunOptions {
    cwd?: string;
    streams?: CliStreams;
}

/** Run the command line and return its exit code. Never calls process.exit. */
export async function runCli(
    argv: readonly string[],
    runOptions: RunOptions = {}
): Promise<number> {
    const { flags, rest } = splitGlobals(argv);
    const context = createContext({
        json: flags.json,
        quiet: flags.quiet,
        cwd: runOptions.cwd,
        streams: runOptions.streams,
    });
    const out = (text: string) => context.streams.stdout(text.endsWith('\n') ? text : `${text}\n`);
    const commandName = rest[0] && !rest[0].startsWith('-') ? rest[0] : undefined;
    try {
        if (flags.version) {
            out(
                flags.json
                    ? toJson({
                          ok: true,
                          command: 'version',
                          version: CLI_VERSION,
                          result: { version: CLI_VERSION },
                          warnings: [],
                      })
                    : CLI_VERSION
            );
            return EXIT_CODES.OK;
        }
        if (!commandName) {
            if (rest.length) throw usage(`Unknown option ${rest[0]}; run kromacut --help`);
            // Help that was asked for succeeds; a bare `kromacut` is a usage error that also
            // shows the help, so --json reports ok: false with the USAGE error beside it.
            if (flags.json) {
                const { result } = runSchema([]);
                out(
                    toJson({
                        ok: !!flags.help,
                        command: 'help',
                        version: CLI_VERSION,
                        result,
                        ...(!flags.help && {
                            error: {
                                code: 'USAGE',
                                message: 'No command given; run kromacut --help',
                                exitCode: EXIT_CODES.USAGE,
                                details: null,
                            },
                        }),
                        warnings: [],
                    })
                );
            } else {
                out(rootHelp());
            }
            return flags.help ? EXIT_CODES.OK : EXIT_CODES.USAGE;
        }
        const command = findCommand(commandName);
        if (flags.help) {
            if (flags.json) {
                const { result } = runSchema([commandName]);
                out(
                    toJson({
                        ok: true,
                        command: 'help',
                        version: CLI_VERSION,
                        result,
                        warnings: [],
                    })
                );
            } else {
                out(renderCommandHelp(command.spec, GLOBAL_OPTIONS));
            }
            return EXIT_CODES.OK;
        }
        const parsed = parseArgs(rest.slice(1), command.spec.options, command.spec.positionals);
        const { result, text } = await command.run(context, parsed.positionals, parsed.options);
        out(
            flags.json
                ? toJson({
                      ok: true,
                      command: commandName,
                      version: CLI_VERSION,
                      result,
                      warnings: context.warnings,
                  })
                : text
        );
        return EXIT_CODES.OK;
    } catch (caught) {
        const error =
            caught instanceof CliError
                ? caught
                : new CliError(
                      'INTERNAL',
                      caught instanceof Error ? caught.message : String(caught),
                      caught instanceof Error && caught.stack ? { stack: caught.stack } : undefined
                  );
        if (flags.json) {
            out(
                toJson({
                    ok: false,
                    command: commandName ?? null,
                    version: CLI_VERSION,
                    error: {
                        code: error.code,
                        message: error.message,
                        exitCode: error.exitCode,
                        details: error.details ?? null,
                    },
                    warnings: context.warnings,
                })
            );
        }
        if (!flags.json || !flags.quiet) {
            context.streams.stderr(`error: ${error.message}\n`);
            if (error.code === 'USAGE' && !flags.json) {
                context.streams.stderr(
                    commandName && COMMANDS.some((c) => c.spec.name === commandName)
                        ? `Run \`kromacut ${commandName} --help\` for usage.\n`
                        : 'Run `kromacut --help` for usage.\n'
                );
            }
            if (
                error.code === 'INTERNAL' &&
                caught instanceof Error &&
                caught.stack &&
                !flags.quiet
            ) {
                context.streams.stderr(`${caught.stack}\n`);
            }
        }
        return error.exitCode;
    }
}
