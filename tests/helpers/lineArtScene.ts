/**
 * A small synthetic line-art scene with a known label per pixel, for color-reduction tests.
 *
 * Flat cel colors, black outlines and thin hair/fold strokes, rendered with 3×3 supersampling
 * (anti-aliasing), softened with a 3×3 blur and given small deterministic noise, so a reducer
 * sees many rare blend tones next to a few large regions. Modeled on the color-cleanup
 * research scene, scaled down to run in a unit test.
 */
import { createSeededRandom } from '../../src/lib/algorithms.ts';

export const SCENE_CLASSES = [
    { name: 'background red', rgb: 0xd22d48 },
    { name: 'skin', rgb: 0xf6d2c0 },
    { name: 'hair light', rgb: 0xeedad0 },
    { name: 'hair strand', rgb: 0x9a7f7a },
    { name: 'outline black', rgb: 0x140f16 },
    { name: 'jacket dark purple', rgb: 0x2b1f2f },
    { name: 'jacket fold purple', rgb: 0x40324a },
    { name: 'fold line', rgb: 0x5a4a60 },
    { name: 'eye blue', rgb: 0x3d6fb0 },
] as const;

export const CLASS = {
    background: 0,
    skin: 1,
    hair: 2,
    strand: 3,
    outline: 4,
    jacket: 5,
    jacketFold: 6,
    foldLine: 7,
    eye: 8,
} as const;

/** Classes drawn as thin strokes ("ink"). */
export const INK_CLASSES = new Set<number>([CLASS.strand, CLASS.outline, CLASS.foldLine]);

/** Distance from (px, py) to the segment (ax, ay)–(bx, by). */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** The class at a point, in scene units (the scene is 200×200 units). */
function classAt(x: number, y: number): number {
    const head = Math.hypot(x - 100, (y - 78) * 0.9);
    // Jacket: a trapezoid from y = 130 down, with two lighter fold panels and fold strokes.
    const jacketHalf = 60 + (y - 130) * 0.4;
    if (y >= 130 && Math.abs(x - 100) <= jacketHalf) {
        if (Math.abs(Math.abs(x - 100) - jacketHalf) < 2.2 || y < 132.2) return CLASS.outline;
        for (const [ax, ay, bx, by] of [
            [62, 150, 70, 200],
            [138, 150, 130, 200],
        ]) {
            if (segmentDistance(x, y, ax, ay, bx, by) < 0.8) return CLASS.foldLine;
        }
        if ((x > 50 && x < 66 && y > 160) || (x > 134 && x < 150 && y > 160)) {
            return CLASS.jacketFold;
        }
        return CLASS.jacket;
    }
    if (head <= 46) {
        if (head > 43.5) return CLASS.outline;
        for (const ex of [84, 116]) {
            const eye = Math.hypot(x - ex, (y - 84) * 0.75);
            if (eye <= 7) return eye > 5.5 ? CLASS.outline : CLASS.eye;
        }
        if (y < 70) {
            // Hair cap with thin tapering strands.
            for (let i = 0; i < 7; i++) {
                const sx = 70 + i * 10;
                if (segmentDistance(x, y, sx + 6, 36, sx - 2, 66) < 0.7) return CLASS.strand;
            }
            return CLASS.hair;
        }
        return CLASS.skin;
    }
    return CLASS.background;
}

export interface LineArtScene {
    image: ImageData;
    /** Majority class per pixel. */
    labels: Uint8Array;
}

/** Render the scene at `size`×`size` pixels. */
export function renderLineArtScene(size = 160): LineArtScene {
    const S = 3;
    const unit = 200 / size;
    const rgb = new Float64Array(size * size * 3);
    const labels = new Uint8Array(size * size);
    const votes = new Uint8Array(SCENE_CLASSES.length);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            votes.fill(0);
            let r = 0;
            let g = 0;
            let b = 0;
            for (let sy = 0; sy < S; sy++) {
                for (let sx = 0; sx < S; sx++) {
                    const c = classAt((x + (sx + 0.5) / S) * unit, (y + (sy + 0.5) / S) * unit);
                    votes[c]++;
                    const col = SCENE_CLASSES[c].rgb;
                    r += (col >> 16) & 0xff;
                    g += (col >> 8) & 0xff;
                    b += col & 0xff;
                }
            }
            const p = y * size + x;
            rgb[p * 3] = r / (S * S);
            rgb[p * 3 + 1] = g / (S * S);
            rgb[p * 3 + 2] = b / (S * S);
            let best = 0;
            for (let k = 1; k < votes.length; k++) if (votes[k] > votes[best]) best = k;
            labels[p] = best;
        }
    }
    // 3×3 blur (weights 1-2-1) plus ±1.5 noise, so blend tones and near-duplicates appear.
    const random = createSeededRandom(7);
    const data = new Uint8ClampedArray(size * size * 4);
    const kernel = [1, 2, 1];
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const noise = (random() - 0.5) * 3;
            for (let c = 0; c < 3; c++) {
                let sum = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const yy = Math.min(size - 1, Math.max(0, y + dy));
                        const xx = Math.min(size - 1, Math.max(0, x + dx));
                        sum += rgb[(yy * size + xx) * 3 + c] * kernel[dx + 1] * kernel[dy + 1];
                    }
                }
                data[(y * size + x) * 4 + c] = Math.round(sum / 16 + noise);
            }
            data[(y * size + x) * 4 + 3] = 255;
        }
    }
    return { image: { data, width: size, height: size } as ImageData, labels };
}

export interface SceneScore {
    colors: number;
    /** Share of pixels whose output color's majority class is their own class. */
    accuracy: number;
    /** Share of ink pixels that stay ink. */
    inkRecall: number;
    /** Output classes: the majority class of each output color. */
    classes: Set<number>;
}

/** Score a reduced image: each output color stands for the class it covers most. */
export function scoreScene(image: ImageData, labels: Uint8Array): SceneScore {
    const K = SCENE_CLASSES.length;
    const d = image.data;
    const colorIndex = new Map<number, number>();
    const pixelColor = new Int32Array(labels.length);
    for (let p = 0; p < labels.length; p++) {
        const key = (d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2];
        let c = colorIndex.get(key);
        if (c === undefined) colorIndex.set(key, (c = colorIndex.size));
        pixelColor[p] = c;
    }
    const overlap = new Int32Array(colorIndex.size * K);
    for (let p = 0; p < labels.length; p++) overlap[pixelColor[p] * K + labels[p]]++;
    const colorClass = new Int32Array(colorIndex.size);
    for (let c = 0; c < colorIndex.size; c++) {
        let best = 0;
        for (let k = 1; k < K; k++) if (overlap[c * K + k] > overlap[c * K + best]) best = k;
        colorClass[c] = best;
    }
    let correct = 0;
    let ink = 0;
    let inkKept = 0;
    for (let p = 0; p < labels.length; p++) {
        const predicted = colorClass[pixelColor[p]];
        if (predicted === labels[p]) correct++;
        if (INK_CLASSES.has(labels[p])) {
            ink++;
            if (INK_CLASSES.has(predicted)) inkKept++;
        }
    }
    return {
        colors: colorIndex.size,
        accuracy: correct / labels.length,
        inkRecall: inkKept / ink,
        classes: new Set(colorClass),
    };
}
