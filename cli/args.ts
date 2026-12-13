/**
 * A small, strict argument parser. Each command declares its options once; the same
 * declaration parses argv, renders --help and feeds the `schema` command, so the help an agent
 * reads always matches what the parser accepts.
 */
import { usage } from './errors.ts';

export type OptionType = 'boolean' | 'string' | 'number' | 'integer' | 'choice' | 'list';

export interface OptionSpec {
    /** Long name without dashes, e.g. `layer-height`. */
    name: string;
    type: OptionType;
    description: string;
    /** Single-letter alias without the dash. */
    alias?: string;
    choices?: readonly string[];
    default?: string | number | boolean;
    min?: number;
    max?: number;
    /** Placeholder shown in help, e.g. `<mm>`. */
    value?: string;
    required?: boolean;
}

export interface PositionalSpec {
    name: string;
    description: string;
    required?: boolean;
}

export interface CommandSpec {
    name: string;
    summary: string;
    description?: string;
    positionals: PositionalSpec[];
    options: OptionSpec[];
    examples: string[];
    /** What `--json` prints under `result`, for agents. */
    output: string;
}

export type ParsedOptions = Record<string, string | number | boolean | string[] | undefined>;

export interface ParsedArgs {
    positionals: string[];
    options: ParsedOptions;
}

function findOption(specs: readonly OptionSpec[], token: string): OptionSpec | undefined {
    if (token.startsWith('--')) return specs.find((spec) => spec.name === token.slice(2));
    return specs.find((spec) => spec.alias === token.slice(1));
}

function convert(spec: OptionSpec, raw: string): string | number | string[] {
    const flag = `--${spec.name}`;
    if (spec.type === 'number' || spec.type === 'integer') {
        const value = Number(raw);
        if (raw.trim() === '' || !Number.isFinite(value)) {
            throw usage(`${flag} expects a number, got "${raw}"`);
        }
        if (spec.type === 'integer' && !Number.isInteger(value)) {
            throw usage(`${flag} expects a whole number, got "${raw}"`);
        }
        if (spec.min !== undefined && value < spec.min) {
            throw usage(`${flag} must be at least ${spec.min}, got ${value}`);
        }
        if (spec.max !== undefined && value > spec.max) {
            throw usage(`${flag} must be at most ${spec.max}, got ${value}`);
        }
        return value;
    }
    if (spec.type === 'choice') {
        if (!spec.choices?.includes(raw)) {
            throw usage(`${flag} must be one of ${spec.choices?.join(', ')}; got "${raw}"`);
        }
        return raw;
    }
    if (spec.type === 'list') {
        return raw
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
    }
    return raw;
}

/**
 * Parse argv against option specs. Accepts `--flag value`, `--flag=value`, `-a value`,
 * `--no-flag` for booleans (`--flag=true|false` and `--no-flag=true|false` too) and `--` to end
 * options. Unknown flags are usage errors.
 */
export function parseArgs(
    argv: readonly string[],
    specs: readonly OptionSpec[],
    positionalSpecs: readonly PositionalSpec[] = []
): ParsedArgs {
    const options: ParsedOptions = {};
    const positionals: string[] = [];
    let onlyPositionals = false;
    for (let i = 0; i < argv.length; i++) {
        const token = argv[i];
        if (onlyPositionals || !token.startsWith('-') || token === '-') {
            positionals.push(token);
            continue;
        }
        if (token === '--') {
            onlyPositionals = true;
            continue;
        }
        let name = token;
        let inline: string | undefined;
        const eq = token.indexOf('=');
        if (token.startsWith('--') && eq > 0) {
            name = token.slice(0, eq);
            inline = token.slice(eq + 1);
        }
        let spec = findOption(specs, name);
        let negated = false;
        if (!spec && name.startsWith('--no-')) {
            spec = specs.find((s) => s.name === name.slice(5) && s.type === 'boolean');
            negated = !!spec;
        }
        if (!spec) throw usage(`Unknown option ${name}`);
        if (spec.type === 'boolean') {
            if (inline !== undefined) {
                if (!['true', 'false'].includes(inline)) {
                    throw usage(
                        `${name} is a switch; use --${spec.name} or --no-${spec.name}, or give it =true or =false`
                    );
                }
                // `--no-check=true` turns check off; `--no-check=false` turns it back on.
                options[spec.name] = (inline === 'true') !== negated;
            } else {
                options[spec.name] = !negated;
            }
            continue;
        }
        const raw = inline ?? argv[++i];
        if (raw === undefined || (inline === undefined && raw.startsWith('--'))) {
            throw usage(`--${spec.name} needs a value${spec.value ? ` ${spec.value}` : ''}`);
        }
        const value = convert(spec, raw);
        if (spec.type === 'list' && Array.isArray(options[spec.name])) {
            options[spec.name] = [...(options[spec.name] as string[]), ...(value as string[])];
        } else {
            options[spec.name] = value;
        }
    }
    for (const spec of specs) {
        if (options[spec.name] === undefined && spec.default !== undefined) {
            options[spec.name] = spec.default;
        }
        if (spec.required && options[spec.name] === undefined) {
            throw usage(`Missing required option --${spec.name}`);
        }
    }
    const required = positionalSpecs.filter((spec) => spec.required).length;
    if (positionals.length < required) {
        throw usage(
            `Missing ${positionalSpecs
                .slice(positionals.length, required)
                .map((spec) => `<${spec.name}>`)
                .join(' ')}`
        );
    }
    if (positionals.length > positionalSpecs.length) {
        throw usage(`Unexpected argument "${positionals[positionalSpecs.length]}"`);
    }
    return { positionals, options };
}

function optionLabel(spec: OptionSpec): string {
    const alias = spec.alias ? `-${spec.alias}, ` : '    ';
    const placeholder =
        spec.type === 'boolean'
            ? ''
            : ` ${spec.value ?? (spec.type === 'choice' ? `<${spec.choices?.join('|')}>` : '<value>')}`;
    return `${alias}--${spec.name}${placeholder}`;
}

/** Plain-text help for one command. */
export function renderCommandHelp(spec: CommandSpec, globals: readonly OptionSpec[]): string {
    const lines: string[] = [];
    const positionals = spec.positionals
        .map((p) => (p.required ? `<${p.name}>` : `[${p.name}]`))
        .join(' ');
    lines.push(`Usage: kromacut ${spec.name}${positionals ? ` ${positionals}` : ''} [options]`);
    lines.push('');
    lines.push(spec.summary);
    if (spec.description) {
        lines.push('');
        lines.push(spec.description);
    }
    if (spec.positionals.length) {
        lines.push('', 'Arguments:');
        for (const p of spec.positionals) lines.push(`  ${p.name.padEnd(30)} ${p.description}`);
    }
    const renderOptions = (title: string, list: readonly OptionSpec[]) => {
        if (!list.length) return;
        lines.push('', `${title}:`);
        for (const option of list) {
            const label = optionLabel(option);
            const extra: string[] = [];
            if (option.default !== undefined && option.type !== 'boolean')
                extra.push(`default ${option.default}`);
            if (option.required) extra.push('required');
            const suffix = extra.length ? ` (${extra.join('; ')})` : '';
            if (label.length <= 30) {
                lines.push(`  ${label.padEnd(30)} ${option.description}${suffix}`);
            } else {
                lines.push(`  ${label}`);
                lines.push(`  ${''.padEnd(30)} ${option.description}${suffix}`);
            }
        }
    };
    renderOptions('Options', spec.options);
    renderOptions('Global options', globals);
    if (spec.examples.length) {
        lines.push('', 'Examples:');
        for (const example of spec.examples) lines.push(`  ${example}`);
    }
    lines.push('', `JSON result (--json): ${spec.output}`);
    return lines.join('\n');
}
