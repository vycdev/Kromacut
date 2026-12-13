/**
 * Every failure the command line reports has a stable code and exit status, so scripts and
 * agents can branch on them without parsing messages.
 */
export const EXIT_CODES = {
    OK: 0,
    /** A bug or an unexpected failure. */
    INTERNAL: 1,
    /** Unknown command or flag, a missing argument, or a value out of range. */
    USAGE: 2,
    /** A file that is missing, unreadable or unwritable. */
    IO: 3,
    /** A file that was read but is not valid for this command, or an unsupported format. */
    INVALID_INPUT: 4,
    /** Valid inputs that Kromacut cannot turn into a result (for example an infeasible stack). */
    FAILED: 5,
} as const;

export type ErrorCode =
    | 'USAGE'
    | 'IO'
    | 'INVALID_INPUT'
    | 'UNSUPPORTED_FORMAT'
    | 'NOT_FOUND'
    | 'FAILED'
    | 'INTERNAL';

const EXIT_BY_CODE: Record<ErrorCode, number> = {
    USAGE: EXIT_CODES.USAGE,
    IO: EXIT_CODES.IO,
    INVALID_INPUT: EXIT_CODES.INVALID_INPUT,
    UNSUPPORTED_FORMAT: EXIT_CODES.INVALID_INPUT,
    NOT_FOUND: EXIT_CODES.INVALID_INPUT,
    FAILED: EXIT_CODES.FAILED,
    INTERNAL: EXIT_CODES.INTERNAL,
};

export class CliError extends Error {
    readonly code: ErrorCode;
    readonly exitCode: number;
    readonly details?: Record<string, unknown>;

    constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
        super(message);
        this.name = 'CliError';
        this.code = code;
        this.exitCode = EXIT_BY_CODE[code];
        this.details = details;
    }
}

export function usage(message: string): CliError {
    return new CliError('USAGE', message);
}

/** Wrap a filesystem error with the path it concerns. */
export function ioError(path: string, error: unknown, action: 'read' | 'write'): CliError {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    const reason =
        code === 'ENOENT'
            ? 'no such file'
            : code === 'EISDIR'
              ? 'is a directory'
              : code === 'EACCES' || code === 'EPERM'
                ? 'permission denied'
                : error instanceof Error
                  ? error.message
                  : String(error);
    return new CliError('IO', `Cannot ${action} ${path}: ${reason}`, { path, errno: code });
}
