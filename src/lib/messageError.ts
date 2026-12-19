/**
 * Errors that carry a message code. Lib code throws `MessageError` so the UI can render the
 * error with `t()` while `error.message` stays the English the command line and logs print.
 * Workers send the code next to the English text (`workerErrorFields`), and the main thread
 * rebuilds the error (`errorFromWorker`).
 *
 * English comes from the English `messages` catalog alone, without i18next, so workers and the
 * command line need no translation setup.
 */
import messages from '../locales/en/messages.json' with { type: 'json' };
import type { MessageCode, MessageParam, RuntimeMessage } from '../types/index.ts';
import {
    isMessageCode,
    messageCode,
    renderMessage,
    type MessageTranslator,
} from './messageCode.ts';

const MESSAGES_PREFIX = 'messages:';

function catalogText(path: string): string | undefined {
    let node: unknown = messages;
    for (const part of path.split('.')) {
        node =
            node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined;
    }
    return typeof node === 'string' ? node : undefined;
}

/**
 * Renders a `messages:` key in English as i18next does: English plural forms by `count`, and
 * `{{name}}` values inserted as they are. Other namespaces are not loaded and render as the key.
 */
const englishMessages: MessageTranslator = (key, params) => {
    if (!key.startsWith(MESSAGES_PREFIX)) return key;
    const path = key.slice(MESSAGES_PREFIX.length);
    const count = params?.count;
    const plural =
        typeof count === 'number'
            ? catalogText(`${path}_${count === 1 ? 'one' : 'other'}`)
            : undefined;
    const template = plural ?? catalogText(path);
    if (template === undefined) return key;
    return template.replace(/{{\s*(\w+)\s*}}/g, (slot, name: string) =>
        params && name in params ? String(params[name]) : slot
    );
};

/** A `messages:` code or list in English. */
export function englishMessageText(message: RuntimeMessage): string {
    return renderMessage(message, englishMessages);
}

/** An error whose message is a catalog code; `message` is its English text. */
export class MessageError extends Error {
    readonly code: MessageCode;

    /** `key` is a namespace-qualified `messages:` key, or a whole code. */
    constructor(key: string | MessageCode, params?: Record<string, MessageParam>) {
        const code = typeof key === 'string' ? messageCode(key, params) : key;
        super(englishMessageText(code));
        this.name = 'MessageError';
        this.code = code;
    }

    /** Rebuilds an error from its code and the English text it was sent with. */
    static fromCode(code: MessageCode, message: string): MessageError {
        const error = new MessageError(code);
        error.message = message;
        return error;
    }
}

/** The code an error carries (a `MessageError`, or a worker crash with a known fallback). */
export function errorCode(error: unknown): MessageCode | undefined {
    if (!(error instanceof Error)) return undefined;
    const code = (error as { code?: unknown }).code;
    return isMessageCode(code) ? code : undefined;
}

// What engines say when a large allocation fails: V8 ("Array buffer allocation failed",
// "Invalid typed array length", "Invalid array length", "Invalid string length"), Firefox
// ("out of memory", "invalid array length"), WebKit ("Out of memory"), and a structured clone
// too large to copy ("Data cannot be cloned, out of memory"). A worker's error event carries
// the same text, prefixed with "Uncaught RangeError:".
const OUT_OF_MEMORY =
    /allocation failed|out of memory|invalid (typed )?array( buffer)? length|invalid string length|cannot allocate/i;

/** Whether an error, or the text of a worker's error event, means memory ran out. */
export function isOutOfMemoryError(error: unknown): boolean {
    if (typeof error === 'string') return OUT_OF_MEMORY.test(error);
    // A worker's error comes back as a plain Error with the original text.
    return error instanceof Error && OUT_OF_MEMORY.test(error.message);
}

/** The out-of-memory notice: what happened and what to do next. */
export const OUT_OF_MEMORY_CODE: MessageCode = messageCode('messages:errors.outOfMemory');

/**
 * What to display for a caught error: its code, else its text. A thrown non-Error shows
 * `fallback`, or its string form without one. Running out of memory shows the memory notice
 * rather than the engine's text.
 */
export function errorMessage(error: unknown, fallback?: RuntimeMessage): RuntimeMessage {
    if (isOutOfMemoryError(error)) return OUT_OF_MEMORY_CODE;
    if (error instanceof Error) return errorCode(error) ?? error.message;
    return fallback ?? String(error);
}

/** How a worker reports a failure: English text, and the code when the error has one. */
export interface WorkerErrorFields {
    error: string;
    errorCode?: MessageCode;
}

/** The error fields a worker posts for a caught error. */
export function workerErrorFields(error: unknown): WorkerErrorFields {
    const code = errorCode(error);
    const text = error instanceof Error ? error.message : String(error);
    return code ? { error: text, errorCode: code } : { error: text };
}

/** Rebuilds a worker's reported error on the main thread, keeping its code. */
export function errorFromWorker({ error, errorCode: code }: WorkerErrorFields): Error {
    return code ? MessageError.fromCode(code, error) : new Error(error);
}
