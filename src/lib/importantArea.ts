/**
 * The part of the 2D image marked as important, so Auto-paint works harder on its colors (#451).
 *
 * An area lies over the picture and never changes its pixels. It is kept as runs of marked
 * pixels, so areas are cheap to keep per history step, to move through a crop, border or resize,
 * and to store in a project file. React-free and DOM-free: the command line reads areas too.
 */
import type { GrownCanvas, StepDescriptor } from './historySteps.ts';
import { IMAGE_TURNS, turnValues, type ImageTurn } from './turnImage.ts';

/** An immutable set of marked pixels in an image of `width` × `height`. Never empty. */
export interface ImportantArea {
    readonly width: number;
    readonly height: number;
    /**
     * Start and length of each run, over row-major pixel indices. Runs ascend, never touch, and
     * may continue from one row into the next.
     */
    readonly runs: Uint32Array;
}

/** How strongly marked pixels count, as the percentage of the whole weight they share. */
export const IMPORTANT_AREA_STRENGTH = { min: 10, max: 90, step: 5, default: 50 } as const;

export function areaFromMask(
    mask: Uint8Array,
    width: number,
    height: number
): ImportantArea | null {
    let count = 0;
    for (let i = 0, inside = 0; i < mask.length; i++) {
        if (mask[i] && !inside) count++;
        inside = mask[i];
    }
    if (!count) return null;
    const runs = new Uint32Array(count * 2);
    for (let i = 0, at = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const start = i;
        while (i < mask.length && mask[i]) i++;
        runs[at++] = start;
        runs[at++] = i - start;
    }
    return { width, height, runs };
}

/** One byte per pixel, 1 where marked. */
export function maskFromArea(area: ImportantArea): Uint8Array {
    const mask = new Uint8Array(area.width * area.height);
    const { runs } = area;
    for (let i = 0; i < runs.length; i += 2) mask.fill(1, runs[i], runs[i] + runs[i + 1]);
    return mask;
}

/** The area when it belongs to an image of this size, else null. */
export function areaForSize(
    area: ImportantArea | null | undefined,
    size: { width: number; height: number } | null | undefined
): ImportantArea | null {
    return area && size && area.width === size.width && area.height === size.height ? area : null;
}

/** Whether the same pixels are marked. */
export function sameArea(
    a: ImportantArea | null | undefined,
    b: ImportantArea | null | undefined
): boolean {
    if (a === b || !a || !b) return (a ?? null) === (b ?? null);
    return (
        a.width === b.width &&
        a.height === b.height &&
        a.runs.length === b.runs.length &&
        a.runs.every((value, index) => value === b.runs[index])
    );
}

/** Calls `visit` with each stretch of marked pixels inside one row: `x0` up to, not with, `x1`. */
export function eachRowSpan(
    area: ImportantArea,
    visit: (y: number, x0: number, x1: number) => void
) {
    const { runs, width } = area;
    for (let i = 0; i < runs.length; i += 2) {
        let start = runs[i];
        const end = start + runs[i + 1];
        while (start < end) {
            const y = Math.floor(start / width);
            const rowEnd = Math.min(end, (y + 1) * width);
            visit(y, start - y * width, rowEnd - y * width);
            start = rowEnd;
        }
    }
}

/** The area seen in a `width` × `height` canvas whose origin lies at (x, y) of this one. */
export function moveArea(
    area: ImportantArea,
    x: number,
    y: number,
    width: number,
    height: number
): ImportantArea | null {
    const mask = new Uint8Array(width * height);
    eachRowSpan(area, (row, x0, x1) => {
        const to = row - y;
        const from = Math.max(0, x0 - x);
        const until = Math.min(width, x1 - x);
        if (to >= 0 && to < height && from < until)
            mask.fill(1, to * width + from, to * width + until);
    });
    return areaFromMask(mask, width, height);
}

/** The area on a resized image. Every marked pixel marks the pixels it lands on, so thin marks stay. */
export function resizeArea(
    area: ImportantArea,
    width: number,
    height: number
): ImportantArea | null {
    const mask = new Uint8Array(width * height);
    // Whole-number products, so an exact pixel edge is never rounded across.
    const first = (at: number, to: number, from: number) => Math.floor((at * to) / from);
    const last = (at: number, to: number, from: number) => Math.ceil((at * to) / from);
    eachRowSpan(area, (row, x0, x1) => {
        const from = first(x0, width, area.width);
        const until = last(x1, width, area.width);
        const bottom = last(row + 1, height, area.height);
        for (let y = first(row, height, area.height); y < bottom; y++)
            mask.fill(1, y * width + from, y * width + until);
    });
    return areaFromMask(mask, width, height);
}

/** The area on a rotated or flipped image. */
export function turnArea(area: ImportantArea, turn: ImageTurn): ImportantArea | null {
    const from = maskFromArea(area);
    const to = new Uint8Array(from.length);
    const { width, height } = turnValues(from, to, area.width, area.height, turn);
    return areaFromMask(to, width, height);
}

/** The area after a 2D edit: a crop, border, resize or turn moves it, any other edit keeps it. */
export function areaAfterStep(
    area: ImportantArea | null,
    step: StepDescriptor | GrownCanvas | undefined
): ImportantArea | null {
    if (!area || !step) return area;
    if (step.kind === 'grown') return moveArea(area, -step.x, -step.y, step.width, step.height);
    if (step.kind !== 'op') return area;
    const { op } = step;
    if (op.type === 'crop') return moveArea(area, op.x, op.y, op.width, op.height);
    if (op.type === 'resize') return resizeArea(area, op.width, op.height);
    const turn = IMAGE_TURNS.find((name) => name === op.type);
    if (turn) return turnArea(area, turn);
    return area;
}

const rgbKey = (data: Uint8ClampedArray, offset: number) =>
    (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];

/** Marked opaque pixels per color, keyed by 24-bit RGB. */
export function countMarkedColors(
    data: Uint8ClampedArray,
    area: ImportantArea
): Map<number, number> {
    const counts = new Map<number, number>();
    const { runs } = area;
    // Neighbors usually share a color, so equal pixels are counted before each lookup.
    let color = -1;
    let pending = 0;
    const flush = () => {
        if (pending) counts.set(color, (counts.get(color) ?? 0) + pending);
        pending = 0;
    };
    for (let i = 0; i < runs.length; i += 2) {
        const end = (runs[i] + runs[i + 1]) * 4;
        for (let offset = runs[i] * 4; offset < end; offset += 4) {
            if (data[offset + 3] === 0) continue;
            const next = rgbKey(data, offset);
            if (next !== color) {
                flush();
                color = next;
            }
            pending++;
        }
    }
    flush();
    return counts;
}

// ---------------------------------------------------------------------------------------------
// Storage in project files

/** An area as JSON: gaps and lengths as base64 variable-length integers. */
export interface EncodedImportantArea {
    width: number;
    height: number;
    runs: string;
}

export function encodeArea(area: ImportantArea): EncodedImportantArea {
    const bytes: number[] = [];
    const write = (value: number) => {
        while (value > 0x7f) {
            bytes.push((value & 0x7f) | 0x80);
            value = Math.floor(value / 128);
        }
        bytes.push(value);
    };
    let end = 0;
    for (let i = 0; i < area.runs.length; i += 2) {
        write(area.runs[i] - end);
        write(area.runs[i + 1]);
        end = area.runs[i] + area.runs[i + 1];
    }
    let binary = '';
    // In chunks: spreading a long list overflows the call stack.
    for (let i = 0; i < bytes.length; i += 0x2000)
        binary += String.fromCharCode(...bytes.slice(i, i + 0x2000));
    return { width: area.width, height: area.height, runs: btoa(binary) };
}

/** The area in a project file, or null when it is damaged or larger than `maxPixels`. */
export function decodeArea(value: unknown, maxPixels: number): ImportantArea | null {
    if (!value || typeof value !== 'object') return null;
    const { width, height, runs: encoded } = value as Record<string, unknown>;
    if (
        typeof width !== 'number' ||
        typeof height !== 'number' ||
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 1 ||
        height < 1 ||
        width * height > maxPixels ||
        typeof encoded !== 'string'
    ) {
        return null;
    }
    let binary: string;
    try {
        binary = atob(encoded);
    } catch {
        return null;
    }
    const total = width * height;
    const runs: number[] = [];
    let end = 0;
    let at = 0;
    const read = () => {
        let result = 0;
        for (let scale = 1; at < binary.length && scale <= 2 ** 28; scale *= 128) {
            const byte = binary.charCodeAt(at++);
            result += (byte & 0x7f) * scale;
            if (byte < 0x80) return result;
        }
        return -1;
    };
    while (at < binary.length) {
        const gap = read();
        const length = read();
        if (gap < 0 || length < 1 || (gap === 0 && runs.length)) return null;
        const start = end + gap;
        end = start + length;
        if (end > total) return null;
        runs.push(start, length);
    }
    return runs.length ? { width, height, runs: Uint32Array.from(runs) } : null;
}
