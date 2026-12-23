/**
 * How each 2D history step was made, so a project can store the step as an operation and replay
 * it instead of storing the whole image.
 *
 * Edits record their operation against the image they started from. A step whose operation is
 * unknown (a touch-up, or a step brought back by crash recovery) is saved as the rectangle of
 * pixels that changed, or as the whole image when its size changed.
 */
import { toHex6 } from './colorUtils.ts';
import { isResizeMode, type ResizeMode } from './resample.ts';
import { ROUND_EDGES_MAX_RADIUS, ROUND_EDGES_MIN_RADIUS } from './roundEdges.ts';
import { sha256 } from './sha256.ts';
import { BORDER_WIDTH_MAX, BORDER_WIDTH_MIN } from './shapeBorder.ts';
import { isStyleKey, readImageStyle, styleEntries } from './imageStyles.ts';
import { SLIDER_DEFS } from './sliderDefs.ts';
import { isTextFont, type TextFont } from './textFonts.ts';
import { IMAGE_TURNS, type ImageTurn } from './turnImage.ts';
import { areaAfterStep, type ImportantArea } from './importantArea.ts';
import type { TouchUpTool } from '../types/index.ts';

export type Rgb = readonly [number, number, number];
export type Rgba = readonly [number, number, number, number];

export const QUANTIZE_ALGORITHMS = [
    'none',
    'posterize',
    'median-cut',
    'kmeans',
    'wu',
    'octree',
] as const;

export type QuantizeTarget =
    | { kind: 'palette'; colors: string[]; keepDetail: boolean }
    | { kind: 'auto'; finalColors: number };

/** One replayable edit. Every value is what the edit used, resolved at the time. */
export type HistoryOp =
    | {
          type: 'quantize';
          algorithm: (typeof QUANTIZE_ALGORITHMS)[number];
          weight: number;
          target: QuantizeTarget;
      }
    | { type: 'resize'; width: number; height: number; mode: ResizeMode }
    | { type: 'crop'; x: number; y: number; width: number; height: number }
    /** A quarter turn or a mirrored image. */
    | { type: ImageTurn }
    /** Bake adjustments. */
    | { type: 'adjust'; adjustments: Record<string, number> }
    /** Brightness thresholds, on the image with the adjustments live at the time. */
    | {
          type: 'threshold';
          adjustments: Record<string, number>;
          boundaries: number[];
          colors: string[];
      }
    | { type: 'dedither'; adjustments: Record<string, number>; weight: number; passes: number }
    /** Narrow regions merged into a neighboring color, on the image with live adjustments. */
    | {
          type: 'narrowMerge';
          adjustments: Record<string, number>;
          printWidthMm: number;
          lineWidthMm: number;
          rule: 'nearest' | 'similar';
      }
    /** Swatch merge or recolor: every pixel of one exact color becomes another. */
    | { type: 'remapColor'; from: Rgba; to: Rgba }
    /** Several exact colors merged into one. */
    | { type: 'mergeColors'; from: Rgba[]; to: Rgba }
    /** Filament color replacements, exact hex to hex. */
    | { type: 'replaceColors'; replacements: Record<string, string> }
    | { type: 'cleanEdges' }
    | { type: 'mergeSmallColors'; thresholdPercent: number; keepThinLines: boolean }
    | {
          type: 'border';
          width: number;
          position: 'outside' | 'inside' | 'center';
          corners: 'round' | 'square';
          holes: boolean;
          color: Rgb;
      }
    | {
          type: 'roundEdges';
          radius: number;
          fillInner: boolean;
          holes: boolean;
          protectThin: boolean;
      };

/** Text a touch-up placed; kept with its patch so the step can say what it was. */
export interface TextTouchUp {
    text: string;
    size: number;
    color: string;
    x: number;
    y: number;
    /** Left out by versions that only had bold sans serif. */
    font?: TextFont;
    bold?: boolean;
}

/** A border's result: its size, and where the image before it (`from`) sits in it. */
export interface GrownCanvas {
    kind: 'grown';
    from: { width: number; height: number };
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The touch-up tools that change pixels. */
export type TouchUpEditTool = Exclude<TouchUpTool, 'picker' | 'measure' | 'mark'>;

/** A recorded step: an operation, or the changed pixels pasted at (x, y). */
export type StepDescriptor =
    | { kind: 'op'; op: HistoryOp }
    | {
          kind: 'patch';
          x: number;
          y: number;
          image: Blob;
          text?: TextTouchUp;
          /** The step marked or unmarked the important area; its pixels are unchanged. */
          mark?: true;
      };

// ---------------------------------------------------------------------------------------------
// Reading operations from a project file

const HEX = /^#[0-9a-fA-F]{6}$/;
/** A color with optional alpha, as filament replacements key exact RGBA colors. */
const HEX_ALPHA = /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/;

function record(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function int(value: unknown, min: number, max: number): number | null {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
        ? value
        : null;
}

function num(value: unknown, min: number, max: number): number | null {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
        ? value
        : null;
}

function bytes(value: unknown, length: number): number[] | null {
    if (!Array.isArray(value) || value.length !== length) return null;
    return value.every((byte) => int(byte, 0, 255) !== null) ? (value as number[]) : null;
}

function hexList(value: unknown, min: number, max: number): string[] | null {
    if (!Array.isArray(value) || value.length < min || value.length > max) return null;
    return value.every((hex) => typeof hex === 'string' && HEX.test(hex))
        ? (value as string[])
        : null;
}

/**
 * Palette colors as the quantize used them: `#RRGGBB`, or the `hsl(...)` strings of the built-in
 * Gray palettes. Kept as written, so the replay maps to exactly the same palette.
 */
function paletteColorList(value: unknown, min: number, max: number): string[] | null {
    if (!Array.isArray(value) || value.length < min || value.length > max) return null;
    return value.every(
        (color) => typeof color === 'string' && color.length <= 64 && toHex6(color) !== null
    )
        ? (value as string[])
        : null;
}

/** Adjustments by known slider or style; an unknown one or a value out of range rejects them. */
function adjustments(value: unknown): Record<string, number> | null {
    const input = record(value ?? {});
    if (!input) return null;
    const known = new Map(SLIDER_DEFS.map((def) => [def.key, def]));
    const style = readImageStyle(input);
    if (style === null) return null;
    const out: Record<string, number> = styleEntries(style);
    for (const [key, raw] of Object.entries(input)) {
        if (isStyleKey(key)) continue;
        const def = known.get(key);
        const valueInRange = def ? num(raw, def.min, def.max) : null;
        if (valueInRange === null) return null;
        out[key] = valueInRange;
    }
    return out;
}

function bool(value: unknown): boolean | null {
    return typeof value === 'boolean' ? value : null;
}

/**
 * The operation in a project file, or null when it is unknown (saved by a newer Kromacut) or
 * damaged. Values are checked, never adjusted: a replay must use exactly what the edit used.
 */
export function readHistoryOp(value: unknown): HistoryOp | null {
    const op = record(value);
    if (!op) return null;
    switch (op.type) {
        case 'quantize': {
            const algorithm = QUANTIZE_ALGORITHMS.find((name) => name === op.algorithm);
            const weight = num(op.weight, 0, 4096);
            const target = record(op.target);
            if (!algorithm || weight === null || !target) return null;
            if (target.kind === 'palette') {
                const colors = paletteColorList(target.colors, 1, 4096);
                const keepDetail = bool(target.keepDetail);
                if (!colors || keepDetail === null) return null;
                return {
                    type: 'quantize',
                    algorithm,
                    weight,
                    target: { kind: 'palette', colors, keepDetail },
                };
            }
            if (target.kind === 'auto') {
                const finalColors = int(target.finalColors, 2, 256);
                if (finalColors === null) return null;
                return {
                    type: 'quantize',
                    algorithm,
                    weight,
                    target: { kind: 'auto', finalColors },
                };
            }
            return null;
        }
        case 'resize': {
            const width = int(op.width, 1, 32768);
            const height = int(op.height, 1, 32768);
            if (width === null || height === null || !isResizeMode(op.mode)) return null;
            return { type: 'resize', width, height, mode: op.mode };
        }
        case 'crop': {
            const x = int(op.x, 0, 32767);
            const y = int(op.y, 0, 32767);
            const width = int(op.width, 1, 32768);
            const height = int(op.height, 1, 32768);
            if (x === null || y === null || width === null || height === null) return null;
            return { type: 'crop', x, y, width, height };
        }
        case 'adjust': {
            const values = adjustments(op.adjustments);
            return values ? { type: 'adjust', adjustments: values } : null;
        }
        case 'threshold': {
            const values = adjustments(op.adjustments);
            const colors = hexList(op.colors, 2, 64);
            const boundaries = Array.isArray(op.boundaries) ? op.boundaries : null;
            if (
                !values ||
                !colors ||
                !boundaries ||
                boundaries.length !== colors.length - 1 ||
                !boundaries.every((b) => num(b, -1e6, 1e6) !== null)
            ) {
                return null;
            }
            return {
                type: 'threshold',
                adjustments: values,
                boundaries: boundaries as number[],
                colors,
            };
        }
        case 'dedither': {
            const values = adjustments(op.adjustments);
            // The Dedither panel's ranges.
            const weight = int(op.weight, 1, 9);
            const passes = int(op.passes, 1, 10);
            if (!values || weight === null || passes === null) return null;
            return { type: 'dedither', adjustments: values, weight, passes };
        }
        case 'narrowMerge': {
            const values = adjustments(op.adjustments);
            const printWidthMm = num(op.printWidthMm, 0, 1e6);
            const lineWidthMm = num(op.lineWidthMm, 0, 1e6);
            const rule = (['nearest', 'similar'] as const).find((r) => r === op.rule);
            if (!values || !printWidthMm || !lineWidthMm || !rule) return null;
            return { type: 'narrowMerge', adjustments: values, printWidthMm, lineWidthMm, rule };
        }
        case 'remapColor': {
            const from = bytes(op.from, 4);
            const to = bytes(op.to, 4);
            if (!from || !to) return null;
            return {
                type: 'remapColor',
                from: from as unknown as Rgba,
                to: to as unknown as Rgba,
            };
        }
        case 'mergeColors': {
            if (!Array.isArray(op.from) || op.from.length === 0 || op.from.length > 4096) {
                return null;
            }
            const from = op.from.map((color) => bytes(color, 4));
            const to = bytes(op.to, 4);
            if (!to || from.includes(null)) return null;
            return {
                type: 'mergeColors',
                from: from as unknown as Rgba[],
                to: to as unknown as Rgba,
            };
        }
        case 'replaceColors': {
            const map = record(op.replacements);
            if (!map) return null;
            const entries = Object.entries(map);
            if (
                entries.length === 0 ||
                entries.length > 4096 ||
                !entries.every(
                    ([from, to]) =>
                        HEX_ALPHA.test(from) && typeof to === 'string' && HEX_ALPHA.test(to)
                )
            ) {
                return null;
            }
            return {
                type: 'replaceColors',
                replacements: Object.fromEntries(entries) as Record<string, string>,
            };
        }
        case 'cleanEdges':
            return { type: 'cleanEdges' };
        case 'mergeSmallColors': {
            const thresholdPercent = num(op.thresholdPercent, 0, 100);
            const keepThinLines = bool(op.keepThinLines);
            if (thresholdPercent === null || keepThinLines === null) return null;
            return { type: 'mergeSmallColors', thresholdPercent, keepThinLines };
        }
        case 'border': {
            const width = int(op.width, BORDER_WIDTH_MIN, BORDER_WIDTH_MAX);
            const holes = bool(op.holes);
            const color = bytes(op.color, 3);
            const position = (['outside', 'inside', 'center'] as const).find(
                (p) => p === op.position
            );
            const corners = (['round', 'square'] as const).find((c) => c === op.corners);
            if (width === null || holes === null || !color || !position || !corners) return null;
            return {
                type: 'border',
                width,
                position,
                corners,
                holes,
                color: color as unknown as Rgb,
            };
        }
        case 'roundEdges': {
            const radius = int(op.radius, ROUND_EDGES_MIN_RADIUS, ROUND_EDGES_MAX_RADIUS);
            const fillInner = bool(op.fillInner);
            const holes = bool(op.holes);
            const protectThin = bool(op.protectThin);
            if (radius === null || fillInner === null || holes === null || protectThin === null)
                return null;
            return { type: 'roundEdges', radius, fillInner, holes, protectThin };
        }
        default: {
            const turn = IMAGE_TURNS.find((name) => name === op.type);
            return turn ? { type: turn } : null;
        }
    }
}

export function readTextTouchUp(value: unknown): TextTouchUp | undefined {
    const text = record(value);
    if (!text || typeof text.text !== 'string' || typeof text.color !== 'string') return undefined;
    const size = num(text.size, 0, 100000);
    const x = num(text.x, -1e6, 1e6);
    const y = num(text.y, -1e6, 1e6);
    if (size === null || x === null || y === null) return undefined;
    return {
        text: text.text.slice(0, 4096),
        size,
        color: text.color.slice(0, 32),
        x,
        y,
        ...(isTextFont(text.font) ? { font: text.font } : null),
        ...(typeof text.bold === 'boolean' ? { bold: text.bold } : null),
    };
}

// ---------------------------------------------------------------------------------------------
// The steps recorded this session, by history image URL

interface RecordedStep {
    /** The history image the step was made from. */
    from: string;
    step: StepDescriptor;
}

const recorded = new Map<string, RecordedStep>();
const checksums = new Map<string, string>();
const textTouchUps = new Map<string, TextTouchUp>();
/** How each border of this session grew the canvas; projects don't store it. */
const grownCanvases = new Map<string, GrownCanvas>();
/** The tool behind each touch-up of this session; projects don't store it. */
const touchUpTools = new Map<string, TouchUpEditTool>();

/**
 * The important area over each history image, null where nothing is marked. Kept beside the image,
 * so Undo and Redo bring the area back with it.
 */
const importantAreas = new Map<string, ImportantArea | null>();
/** History images made by marking, with the image each was made from and has the pixels of. */
const markSteps = new Map<string, string>();

/** Sets the important area of the history image `url`. */
export function recordImportantArea(url: string, area: ImportantArea | null): void {
    importantAreas.set(url, area);
}

/** Records that marking made the history image `url` from `from`, with the same pixels. */
export function recordMarkStep(url: string, from: string, area: ImportantArea | null): void {
    importantAreas.set(url, area);
    markSteps.set(url, from);
}

/** Whether marking made `url` from `from`; removing an image can leave another one before it. */
export function isMarkStep(url: string, from: string): boolean {
    return markSteps.get(url) === from;
}

/**
 * The important area of the last image in `sequence` (undo steps, then the current image). Edits
 * carry the area along: a crop, border or resize moves it, anything else keeps it.
 */
export function importantAreaAt(sequence: readonly string[]): ImportantArea | null {
    let index = sequence.length - 1;
    while (index > 0 && !importantAreas.has(sequence[index])) index--;
    if (index < 0) return null;
    let area = importantAreas.get(sequence[index]) ?? null;
    if (!importantAreas.has(sequence[index])) importantAreas.set(sequence[index], area);
    for (index++; index < sequence.length; index++) {
        const src = sequence[index];
        area = areaAfterStep(area, grownCanvasFor(src) ?? historyStepFor(src, sequence[index - 1]));
        importantAreas.set(src, area);
    }
    return area;
}

/** The recorded important area of one history image. */
export function importantAreaOf(url: string): ImportantArea | null {
    return importantAreas.get(url) ?? null;
}

/** Records the text a touch-up placed in the history image `url`. */
export function recordTextTouchUp(url: string, text: TextTouchUp): void {
    textTouchUps.set(url, text);
}

export function textTouchUpFor(url: string): TextTouchUp | undefined {
    return textTouchUps.get(url);
}

/** Records where the image before a border sits in the history image `url`. */
export function recordGrownCanvas(url: string, grown: Omit<GrownCanvas, 'kind'>): void {
    grownCanvases.set(url, { kind: 'grown', ...grown });
}

export function grownCanvasFor(url: string): GrownCanvas | undefined {
    return grownCanvases.get(url);
}

/** Records the tool that made the history image `url`, to name its step. */
export function recordTouchUpTool(url: string, tool: TouchUpEditTool): void {
    touchUpTools.set(url, tool);
}

export function touchUpToolFor(url: string): TouchUpEditTool | undefined {
    return touchUpTools.get(url);
}

/** Records how the history image `url` was made from the image `from`. */
export function recordHistoryStep(url: string, from: string, step: StepDescriptor): void {
    recorded.set(url, { from, step });
}

export function recordHistoryOp(url: string, from: string | null, op: HistoryOp): void {
    if (from) recordHistoryStep(url, from, { kind: 'op', op });
}

/** Steps recorded as made from `from` are now made from `to`, the same pixels. */
export function moveHistoryStepSource(from: string, to: string): void {
    for (const step of recorded.values()) if (step.from === from) step.from = to;
    for (const [url, source] of markSteps) if (source === from) markSteps.set(url, to);
}

/** The recorded step for `url`, when it was made from `from`. */
export function historyStepFor(url: string, from: string): StepDescriptor | undefined {
    const step = recorded.get(url);
    return step && step.from === from ? step.step : undefined;
}

export function rememberChecksum(url: string, checksum: string): void {
    checksums.set(url, checksum);
}

export function knownChecksum(url: string): string | undefined {
    return checksums.get(url);
}

// Steps from an opened project that have not been rebuilt yet. History holds a placeholder
// for each; Undo or Redo rebuilds it from the step before it.
const PENDING_PREFIX = 'kromacut-step:';
const pending = new Map<string, { step: StepDescriptor; checksum: string }>();
let nextPending = 1;

export function createPendingStep(step: StepDescriptor, checksum: string): string {
    const id = `${PENDING_PREFIX}${nextPending++}`;
    pending.set(id, { step, checksum });
    return id;
}

export function isPendingStep(src: string): boolean {
    return src.startsWith(PENDING_PREFIX);
}

export function pendingStep(src: string) {
    return pending.get(src);
}

/** Forgets a placeholder that never reached history. */
export function discardPendingStep(src: string): void {
    pending.delete(src);
}

/** Forgets steps whose image has left history. */
export function pruneHistorySteps(retained: ReadonlySet<string>): void {
    for (const url of recorded.keys()) if (!retained.has(url)) recorded.delete(url);
    for (const url of checksums.keys()) if (!retained.has(url)) checksums.delete(url);
    for (const url of textTouchUps.keys()) if (!retained.has(url)) textTouchUps.delete(url);
    for (const url of grownCanvases.keys()) if (!retained.has(url)) grownCanvases.delete(url);
    for (const url of touchUpTools.keys()) if (!retained.has(url)) touchUpTools.delete(url);
    for (const url of importantAreas.keys()) if (!retained.has(url)) importantAreas.delete(url);
    for (const url of markSteps.keys()) if (!retained.has(url)) markSteps.delete(url);
    for (const id of pending.keys()) if (!retained.has(id)) pending.delete(id);
}

// ---------------------------------------------------------------------------------------------
// Pixels

interface Pixels {
    data: Uint8ClampedArray;
    width: number;
    height: number;
}

/** Fully transparent pixels compare equal whatever their color channels hold. */
function samePixel(a: Uint8ClampedArray, b: Uint8ClampedArray, i: number) {
    if (a[i + 3] === 0 && b[i + 3] === 0) return true;
    return a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2] && a[i + 3] === b[i + 3];
}

/**
 * The smallest rectangle holding every pixel that differs between two images of the same size,
 * or a 1×1 rectangle at the origin when none does.
 */
export function changedBounds(before: Pixels, after: Pixels) {
    if (before.width !== after.width || before.height !== after.height) return null;
    const { width, height } = after;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (samePixel(before.data, after.data, (y * width + x) * 4)) continue;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    if (maxX < 0) return { x: 0, y: 0, width: 1, height: 1 };
    return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function cropPixels(source: Pixels, x: number, y: number, width: number, height: number) {
    if (x < 0 || y < 0 || x + width > source.width || y + height > source.height) {
        throw new Error('Region outside the image');
    }
    const data = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row++) {
        const start = ((y + row) * source.width + x) * 4;
        data.set(source.data.subarray(start, start + width * 4), row * width * 4);
    }
    return { data, width, height };
}

/** Copies `patch` over `target` at (x, y), in place. */
export function pastePixels(target: Pixels, patch: Pixels, x: number, y: number): void {
    if (x < 0 || y < 0 || x + patch.width > target.width || y + patch.height > target.height) {
        throw new Error('Patch outside the image');
    }
    for (let row = 0; row < patch.height; row++) {
        const start = row * patch.width * 4;
        target.data.set(
            patch.data.subarray(start, start + patch.width * 4),
            ((y + row) * target.width + x) * 4
        );
    }
}

/**
 * A short SHA-256 of the image's size and pixels, with fully transparent pixels counted as
 * transparent black. Used to check that a replayed step matches the one that was saved.
 */
export async function pixelChecksum({ data, width, height }: Pixels): Promise<string> {
    const normalized = new Uint8Array(data.length + 8);
    const view = new DataView(normalized.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    normalized.set(data, 8);
    for (let i = 8; i < normalized.length; i += 4) {
        if (normalized[i + 3] === 0) {
            normalized[i] = 0;
            normalized[i + 1] = 0;
            normalized[i + 2] = 0;
        }
    }
    const digest = await sha256(normalized);
    return Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isChecksum(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
}
