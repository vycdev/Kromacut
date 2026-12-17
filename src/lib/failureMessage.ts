/**
 * What to tell the user about a failed job beyond "it failed": that the device ran out of
 * memory, or the reason a lib error carries as a message code. React-free and import-light, so
 * workers and the command line can use it too.
 */
import type { MessageCode } from '../types/index.ts';
import { messageCode } from './messageCode.ts';
import { errorCode } from './messageError.ts';

// What engines say when a large allocation fails: V8 ("Array buffer allocation failed",
// "Invalid typed array length", "Invalid array length", "Invalid string length"), Firefox
// ("out of memory", "invalid array length") and WebKit ("Out of memory"). A worker's error
// event carries the same text, prefixed with "Uncaught RangeError:".
const OUT_OF_MEMORY =
    /allocation failed|out of memory|invalid (typed )?array length|invalid string length|array buffer.*(too large|failed)|cannot allocate/i;

/** Whether an error, or the text of a worker's error event, means memory ran out. */
export function isOutOfMemoryError(error: unknown): boolean {
    if (typeof error === 'string') return OUT_OF_MEMORY.test(error);
    // A worker's error comes back as a plain Error with the original text.
    return error instanceof Error && OUT_OF_MEMORY.test(error.message);
}

/** The out-of-memory notice: what happened and what to do next. */
export const OUT_OF_MEMORY_CODE: MessageCode = messageCode('messages:errors.outOfMemory');

/**
 * The reason to show under a failure title: out of memory, or the code a lib error carries.
 * Undefined for an unexpected error, whose English text means nothing to the user.
 */
export function failureReason(error: unknown): MessageCode | undefined {
    if (isOutOfMemoryError(error)) return OUT_OF_MEMORY_CODE;
    return errorCode(error);
}
