import { parsePaletteColor } from './paletteMapping.ts';

/** A palette as the picker lists it: `colors` holds only the enabled colors. */
export interface SelectablePalette {
    id: string;
    colors: string[];
}

/**
 * The checked palettes, in the picker's order. The order of `selectedIds` (which palette was
 * checked first) does not matter, so the same checked set always maps the same way. Unknown ids
 * and palettes without colors are skipped.
 */
export function checkedPalettes<P extends SelectablePalette>(
    selectedIds: readonly string[],
    palettes: readonly P[]
): P[] {
    if (selectedIds.length === 0) return [];
    const selected = new Set(selectedIds);
    const seen = new Set<string>();
    return palettes.filter((p) => {
        // Ids are unique across built-in and custom palettes; the first one wins regardless.
        if (!selected.has(p.id) || seen.has(p.id) || p.colors.length === 0) return false;
        seen.add(p.id);
        return true;
    });
}

/**
 * The colors a fixed-palette Apply maps to: the enabled colors of every checked palette.
 *
 * One checked palette returns its own color list unchanged, so a single palette maps exactly as
 * it did before several could be checked. With several, a color in more than one palette is kept
 * once, at its first place in picker order. Returns [] when nothing usable is checked (Auto).
 */
export function selectedPaletteColors(
    selectedIds: readonly string[],
    palettes: readonly SelectablePalette[]
): string[] {
    const checked = checkedPalettes(selectedIds, palettes);
    if (checked.length === 0) return [];
    if (checked.length === 1) return checked[0].colors;
    const seen = new Set<number>();
    const colors: string[] = [];
    for (const palette of checked) {
        for (const color of palette.colors) {
            const [r, g, b] = parsePaletteColor(color);
            const key = (r << 16) | (g << 8) | b;
            if (seen.has(key)) continue;
            seen.add(key);
            colors.push(color);
        }
    }
    return colors;
}

/** Whether two selections check the same palettes, in any order. */
export function samePaletteSelection(a: readonly string[], b: readonly string[]): boolean {
    const left = new Set(a);
    const right = new Set(b);
    return left.size === right.size && [...left].every((id) => right.has(id));
}

/**
 * Clean a stored or imported selection: unique non-empty strings, without 'auto' (Auto is the
 * empty selection). Returns null when the value is not a list of strings.
 */
export function normalizePaletteSelection(value: unknown): string[] | null {
    if (!Array.isArray(value) || !value.every((id) => typeof id === 'string')) return null;
    return [...new Set(value as string[])].filter((id) => id !== '' && id !== 'auto');
}
