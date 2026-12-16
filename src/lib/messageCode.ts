/**
 * Message codes: lib and worker code returns `{ key, params }` instead of English text, and the
 * UI renders the code with `t()`. Import-free, so workers and the CLI can use it without loading
 * the catalogs; English rendering for text exports lives in `i18n.ts` (`englishT`), and errors
 * that carry a code are in `messageError.ts`.
 */
import type { MessageCode, MessageList, MessageParam, RuntimeMessage } from '../types/index.ts';

/** Renders a catalog key with plain values, as `i18n.t` or a `useTranslation` `t` does. */
export type MessageTranslator = (key: string, params?: Record<string, string | number>) => string;

/** A message code for a namespace-qualified catalog key. */
export function messageCode(key: string, params?: Record<string, MessageParam>): MessageCode {
    return params ? { key, params } : { key };
}

/** Codes shown together as one message, joined by `separator`. */
export function messageList(list: MessageCode[], separator: string): MessageList {
    return { list, separator };
}

export function isMessageCode(value: unknown): value is MessageCode {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { key?: unknown }).key === 'string'
    );
}

export function isMessageList(value: unknown): value is MessageList {
    return (
        typeof value === 'object' &&
        value !== null &&
        Array.isArray((value as { list?: unknown }).list) &&
        typeof (value as { separator?: unknown }).separator === 'string'
    );
}

/** Renders a code with `t`, rendering any nested codes and lists among its values first. */
export function renderMessageCode(code: MessageCode, t: MessageTranslator): string {
    if (!code.params) return t(code.key);
    const params: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(code.params)) {
        params[name] =
            typeof value === 'object' ? renderMessage(value, t) : (value as string | number);
    }
    return t(code.key, params);
}

/** Renders a code or list with `t`; plain text passes through unchanged. */
export function renderMessage(message: RuntimeMessage, t: MessageTranslator): string {
    if (typeof message === 'string') return message;
    if (isMessageList(message)) {
        return message.list.map((code) => renderMessageCode(code, t)).join(message.separator);
    }
    return renderMessageCode(message, t);
}
