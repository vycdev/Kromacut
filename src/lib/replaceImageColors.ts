/**
 * Simultaneous color substitution. A `#rrggbb` key matches that RGB at any nonzero alpha; a
 * `#rrggbbaa` key matches only that exact RGBA, as an Image colors swatch counts it. Values are
 * `#rrggbb`: alpha is always kept, and replacements never cascade.
 */
export interface ReplacementLookup {
    /** RGB → replacement RGB, at any nonzero alpha. */
    rgb: Map<number, number>;
    /** Exact RGBA (unsigned) → replacement RGB. Checked before `rgb`. */
    rgba: Map<number, number>;
    size: number;
}

export function createReplacementLookup(replacements: Record<string, string>): ReplacementLookup {
    const rgb = new Map<number, number>();
    const rgba = new Map<number, number>();
    for (const [from, to] of Object.entries(replacements)) {
        if (!/^#[0-9a-f]{6}$/i.test(to)) continue;
        const value = parseInt(to.slice(1), 16);
        if (/^#[0-9a-f]{6}$/i.test(from)) rgb.set(parseInt(from.slice(1), 16), value);
        else if (/^#[0-9a-f]{8}$/i.test(from)) rgba.set(parseInt(from.slice(1), 16) >>> 0, value);
    }
    return { rgb, rgba, size: rgb.size + rgba.size };
}

export function applyReplacementLookup(data: Uint8ClampedArray, lookup: ReplacementLookup) {
    if (!lookup.size) return;
    const { rgb, rgba } = lookup;
    for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (!a) continue;
        const color = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        const replacement =
            (rgba.size ? rgba.get((color * 256 + a) >>> 0) : undefined) ?? rgb.get(color);
        if (replacement === undefined) continue;
        data[i] = replacement >> 16;
        data[i + 1] = (replacement >> 8) & 255;
        data[i + 2] = replacement & 255;
    }
}

/** Simultaneous color substitution; tile callers can reuse the compiled lookup above. */
export function replaceImageColors(data: Uint8ClampedArray, replacements: Record<string, string>) {
    applyReplacementLookup(data, createReplacementLookup(replacements));
}
