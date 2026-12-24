const formatters = new Map<string, Intl.NumberFormat>();

/**
 * Like `value.toFixed(digits)`, but written the way `language` writes decimals ("12.3" in
 * English, "12,3" in German). No digit grouping, so it can stand in for toFixed in labels.
 */
export function formatFixed(value: number, digits: number, language?: string): string {
    const key = `${language ?? ''}|${digits}`;
    let format = formatters.get(key);
    if (!format) {
        try {
            format = new Intl.NumberFormat(language, {
                minimumFractionDigits: digits,
                maximumFractionDigits: digits,
                useGrouping: false,
            });
        } catch {
            format = new Intl.NumberFormat('en', {
                minimumFractionDigits: digits,
                maximumFractionDigits: digits,
                useGrouping: false,
            });
        }
        formatters.set(key, format);
    }
    return format.format(value);
}

/** `value` with at most `digits` decimals and no trailing zeros: 0.12, 0.2, 0.125. */
export function trimDecimals(value: number, digits: number): string {
    return Number(value.toFixed(digits)).toString();
}

/** The decimal separator of `language`: "." in English, "," in German. */
export function decimalSeparator(language?: string): string {
    try {
        return (
            new Intl.NumberFormat(language).formatToParts(1.5).find((p) => p.type === 'decimal')
                ?.value ?? '.'
        );
    } catch {
        return '.';
    }
}

/** Rewrites a canonical "0.42" in the decimal style of `language` ("0,42" in German). */
export function localizeDecimal(text: string, language?: string): string {
    const separator = decimalSeparator(language);
    return separator === '.' ? text : text.replace('.', separator);
}

/** Like trimDecimals, written the way `language` writes decimals. */
export function formatTrimmed(value: number, digits: number, language?: string): string {
    return localizeDecimal(trimDecimals(value, digits), language);
}
