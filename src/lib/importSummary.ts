import type { MessageCode, RuntimeMessage } from '../types/index.ts';
import { messageCode, messageList } from './messageCode.ts';

/** "2 imported, 1 renamed": the counts of an import, or `none` when nothing was found. */
export function importSummaryMessage(
    result: {
        imported: unknown[];
        overwritten: unknown[];
        skipped: unknown[];
        rejected?: unknown[];
        renamed: unknown[];
    },
    none: MessageCode
): RuntimeMessage {
    const parts: MessageCode[] = [];
    if (result.imported.length > 0) {
        parts.push(messageCode('messages:import.imported', { count: result.imported.length }));
    }
    if (result.overwritten.length > 0) {
        parts.push(
            messageCode('messages:import.overwritten', { count: result.overwritten.length })
        );
    }
    if (result.skipped.length > 0) {
        parts.push(messageCode('messages:import.skipped', { count: result.skipped.length }));
    }
    if (result.rejected && result.rejected.length > 0) {
        parts.push(messageCode('messages:import.rejected', { count: result.rejected.length }));
    }
    if (result.renamed.length > 0) {
        parts.push(messageCode('messages:import.renamed', { count: result.renamed.length }));
    }
    return parts.length > 0 ? messageList(parts, ', ') : none;
}
