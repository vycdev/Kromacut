/**
 * Output and file access shared by every command. Results go to stdout (JSON with --json,
 * text otherwise); progress, warnings and diagnostics go to stderr, so `--json` output is
 * always exactly one JSON document.
 */
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
    access,
    chmod,
    chown,
    lstat,
    mkdir,
    readFile,
    realpath,
    rename,
    rm,
    stat,
    writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { ioError } from './errors.ts';

export interface CliStreams {
    stdout: (text: string) => void;
    stderr: (text: string) => void;
}

export interface CommandContext {
    json: boolean;
    quiet: boolean;
    cwd: string;
    streams: CliStreams;
    /** Warnings collected for the JSON envelope; also printed to stderr unless --quiet. */
    warnings: string[];
    /** Diagnostics and progress, on stderr unless --quiet. */
    log(message: string): void;
    warn(message: string): void;
    /** Throttled progress line for long steps; silent with --quiet. */
    progress(label: string, fraction: number): void;
    resolvePath(path: string): string;
    readBytes(path: string): Promise<Uint8Array<ArrayBuffer>>;
    readText(path: string): Promise<string>;
    /** Write a file, creating parent folders. Returns the absolute path written. */
    writeBytes(path: string, bytes: Uint8Array | string): Promise<string>;
}

export function createContext(options: {
    json: boolean;
    quiet: boolean;
    cwd?: string;
    streams?: CliStreams;
}): CommandContext {
    const streams = options.streams ?? {
        stdout: (text) => process.stdout.write(text),
        stderr: (text) => process.stderr.write(text),
    };
    const cwd = options.cwd ?? process.cwd();
    let lastProgress = '';
    let lastProgressAt = 0;
    const context: CommandContext = {
        json: options.json,
        quiet: options.quiet,
        cwd,
        streams,
        warnings: [],
        log(message) {
            if (!options.quiet) streams.stderr(`${message}\n`);
        },
        warn(message) {
            context.warnings.push(message);
            if (!options.quiet) streams.stderr(`warning: ${message}\n`);
        },
        progress(label, fraction) {
            if (options.quiet) return;
            const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
            const line = `${label}: ${percent}%`;
            const now = Date.now();
            if (line === lastProgress || (percent < 100 && now - lastProgressAt < 1000)) return;
            lastProgress = line;
            lastProgressAt = now;
            streams.stderr(`${line}\n`);
        },
        resolvePath(path) {
            return resolve(cwd, path);
        },
        async readBytes(path) {
            const absolute = context.resolvePath(path);
            try {
                return new Uint8Array(await readFile(absolute));
            } catch (error) {
                throw ioError(path, error, 'read');
            }
        },
        async readText(path) {
            return new TextDecoder().decode(await context.readBytes(path));
        },
        async writeBytes(path, bytes) {
            const absolute = context.resolvePath(path);
            try {
                await mkdir(dirname(absolute), { recursive: true });
                await replaceFile(absolute, bytes);
            } catch (error) {
                throw ioError(path, error, 'write');
            }
            return absolute;
        },
    };
    return context;
}

/** The output streams' own paths: also those of a file they are redirected to. */
const STREAM_PATH = /^\/(dev\/(std(out|err)$|fd\/)|proc\/)/;

/**
 * Some files can be written but not replaced: in a folder that takes no new files, with another
 * owner, mounted on their own, or where an owner cannot be set at all.
 */
const IN_PLACE_ERRORS = new Set(['EACCES', 'EPERM', 'EBUSY', 'EINVAL', 'ENOSYS', 'ENOTSUP']);

/**
 * Write a file as the app does: into a temporary file beside it that then takes its place, so a
 * full disk or an interruption leaves an existing file as it was.
 */
async function replaceFile(path: string, bytes: Uint8Array | string): Promise<void> {
    // Checked before links are followed: on Linux these can lead to a name that is no path.
    if (STREAM_PATH.test(path)) return writeFile(path, bytes);
    const existing = await stat(path).catch(() => null);
    // Devices and pipes have nothing to replace. A link without a target creates it.
    const inPlace = existing
        ? !existing.isFile()
        : await lstat(path).then(
              () => true,
              () => false
          );
    if (inPlace) return writeFile(path, bytes);
    const target = existing ? await realpath(path) : path;
    if (STREAM_PATH.test(target)) return writeFile(path, bytes);
    // Refuse a read-only file, as writing into it would.
    if (existing) await access(target, constants.W_OK);
    const temporary = join(dirname(target), `.${process.pid}-${randomUUID()}.kromacut-tmp`);
    try {
        // Private until it has the old file's owner, group and permissions.
        await writeFile(temporary, bytes, { flag: 'wx', mode: existing ? 0o600 : 0o666 });
        if (existing) {
            await chown(temporary, existing.uid, existing.gid);
            await chmod(temporary, existing.mode);
        }
        await rename(temporary, target);
    } catch (error) {
        await rm(temporary, { force: true });
        const code = (error as NodeJS.ErrnoException).code ?? '';
        if (existing && IN_PLACE_ERRORS.has(code)) {
            return writeFile(target, bytes);
        }
        throw error;
    }
}

/** Stable JSON: two-space indented, numbers rounded to 6 decimals to avoid float noise. */
export function toJson(value: unknown): string {
    return JSON.stringify(
        value,
        (_key, item) => {
            if (typeof item === 'number' && Number.isFinite(item) && !Number.isInteger(item)) {
                return Number(item.toFixed(6));
            }
            if (typeof item === 'number' && !Number.isFinite(item)) return null;
            if (item instanceof Map) return Object.fromEntries(item);
            if (ArrayBuffer.isView(item)) return undefined;
            return item;
        },
        2
    );
}
