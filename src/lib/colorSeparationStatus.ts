import type { MessageCode } from '../types/index.ts';
import type { ColorSeparationReport } from './autoPaint';
import { messageCode, renderMessageCode, type MessageTranslator } from './messageCode.ts';

function reportedDeltaE(value: number): string | MessageCode {
    return Number.isFinite(value)
        ? Number(value.toFixed(3)).toString()
        : messageCode('messages:separation.unavailable');
}

/** The color separation status as message codes, one per part, in display order. */
export function colorSeparationStatusMessages(
    report: ColorSeparationReport,
    extraRepeatCount: number = 0
): MessageCode[] {
    const parts = [
        messageCode('messages:separation.preserved', {
            preserved: String(report.uniquelyPreservedWithinThresholdCount),
            requested: String(report.requestedColorCount),
            limit: String(report.maximumAllowedDeltaE),
        }),
    ];
    if (report.mergedColorCount > 0) {
        parts.push(messageCode('messages:separation.merged', { count: report.mergedColorCount }));
    }
    parts.push(
        messageCode('messages:separation.used', {
            count: report.assignedDistinctColorCount,
            available: String(report.printableColorCount),
        })
    );
    if (report.unmappedColorCount > 0) {
        parts.push(
            messageCode('messages:separation.unmapped', { count: report.unmappedColorCount })
        );
    }
    parts.push(
        messageCode('messages:separation.worst', {
            error: reportedDeltaE(report.maximumPreservedDeltaE),
        })
    );
    parts.push(
        extraRepeatCount > 0
            ? messageCode('messages:separation.repeat', { count: extraRepeatCount })
            : messageCode('messages:separation.noRepeat')
    );
    return parts;
}

/** The status line, rendered with `t` (the app's selected language, or `englishT`). */
export function formatColorSeparationStatus(
    report: ColorSeparationReport,
    extraRepeatCount: number,
    t: MessageTranslator
): string {
    return colorSeparationStatusMessages(report, extraRepeatCount)
        .map((part) => renderMessageCode(part, t))
        .join(' · ');
}
