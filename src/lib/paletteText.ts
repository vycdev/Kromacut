/** Hex codes in pasted text, such as a list, CSS variables, or a coolors.co link. */

/** A pasted file could hold any number; one more than a palette can have shows it is too many. */
const MAX_COLORS = 4097;

/**
 * The colors in `text` as `#RRGGBB`, in order, each once. Codes with a `#` can have 3, 4, 6 or 8
 * digits (alpha is dropped). Bare codes count only without any of those, and need six digits, so
 * words and numbers around a list aren't taken for colors. A coolors.co link is a list of these.
 */
export function parsePaletteText(text: string): string[] {
    const tokens = text.match(/#?[0-9a-z]+/gi) ?? [];
    const marked = tokens.filter((t) =>
        /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t)
    );
    const codes = marked.length > 0 ? marked : tokens.filter((t) => /^[0-9a-f]{6}$/i.test(t));
    const colors = new Set<string>();
    for (const code of codes) {
        const digits = code.replace('#', '').toUpperCase();
        const rgb = digits.length < 6 ? [...digits.slice(0, 3)].map((d) => d + d).join('') : digits;
        colors.add(`#${rgb.slice(0, 6)}`);
        if (colors.size === MAX_COLORS) break;
    }
    return [...colors];
}
