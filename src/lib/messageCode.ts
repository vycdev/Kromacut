/**
 * Message codes: lib and worker code returns `{ key, params }` instead of English text, and the
 * UI renders the code with `t()`. Import-free, so workers and the CLI can use it without loading
 * the catalogs; English rendering for text exports lives in `i18n.ts` (`englishT`).
 */
import type { MessageCode, MessageParam, RuntimeMessage } from '../types/index.ts';

/** Renders a catalog key with plain values, as `i18n.t` or a `useTranslation` `t` does. */
export type MessageTranslator = (key: string, params?: Record<string, string | number>) => string;

/** A message code for a namespace-qualified catalog key. */
export function messageCode(key: string, params?: Record<string, MessageParam>): MessageCode {
    return params ? { key, params } : { key };
}

export function isMessageCode(value: unknown): value is MessageCode {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { key?: unknown }).key === 'string'
    );
}

/** Renders a code with `t`, rendering any nested codes among its values first. */
export function renderMessageCode(code: MessageCode, t: MessageTranslator): string {
    if (!code.params) return t(code.key);
    const params: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(code.params)) {
        params[name] = isMessageCode(value) ? renderMessageCode(value, t) : value;
    }
    return t(code.key, params);
}

/** Renders a code with `t`; plain text passes through unchanged. */
export function renderMessage(message: RuntimeMessage, t: MessageTranslator): string {
    return typeof message === 'string' ? message : renderMessageCode(message, t);
}
