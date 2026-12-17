/**
 * What to tell the user about a failed job beyond "it failed": that the device ran out of
 * memory, or the reason a lib error carries as a message code. React-free and import-light, so
 * workers and the command line can use it too.
 */
import type { MessageCode } from '../types/index.ts';
import { renderMessage, type MessageTranslator } from './messageCode.ts';
import { errorCode, isOutOfMemoryError, OUT_OF_MEMORY_CODE } from './messageError.ts';

export { isOutOfMemoryError, OUT_OF_MEMORY_CODE } from './messageError.ts';

/**
 * The reason to show under a failure title: out of memory, or the code a lib error carries.
 * Undefined for an unexpected error, whose English text means nothing to the user.
 */
export function failureReason(error: unknown): MessageCode | undefined {
    if (isOutOfMemoryError(error)) return OUT_OF_MEMORY_CODE;
    return errorCode(error);
}

/** A failure title, then the reason on its own line when one is known. */
export function failureText(title: string, error: unknown, t: MessageTranslator): string {
    const reason = failureReason(error);
    return reason ? `${title}\n${renderMessage(reason, t)}` : title;
}
