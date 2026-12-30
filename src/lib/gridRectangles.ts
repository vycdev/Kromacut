import { bitCount, emptyBits, lowestBit, type PixelBits } from './pixelBits.ts';
import { growableInt32 } from './growable.ts';

/**
 * Grid vertices as one bit each, and the place of every set one among them, in reading order.
 * Consecutive places in one row are consecutive set vertices of that row.
 */
export class VertexSet {
    readonly stride: number;
    readonly rows: number;
    readonly bits: Int32Array;
    /** Set vertices before each word. */
    private readonly before: Int32Array;
    count = 0;

    constructor(stride: number, bits: Int32Array) {
        this.stride = stride;
        this.bits = bits;
        this.rows = bits.length / stride;
        this.before = new Int32Array(bits.length);
        for (let word = 0; word < bits.length; word++) {
            this.before[word] = this.count;
            if (bits[word] !== 0) this.count += bitCount(bits[word]);
        }
    }

    has(x: number, y: number) {
        return ((this.bits[y * this.stride + (x >> 5)] >>> (x & 31)) & 1) !== 0;
    }

    /** The place of a word's first set vertex. */
    placesBefore(word: number) {
        return this.before[word];
    }

    /** The place of vertex (x, y), or where it would go. */
    placeOf(x: number, y: number) {
        const word = y * this.stride + (x >> 5);
        return this.before[word] + bitCount(this.bits[word] & ~(-1 << (x & 31)));
    }
}

/** The solid pixels of a mask merged greedily into rectangles, four values each: x, y, w, h. */
export class GridRectangles {
    private readonly list = growableInt32();
    /** Pixels not in a rectangle yet. */
    private readonly open: Int32Array;
    private readonly pixels: PixelBits;
    private readonly cornerBits: Int32Array;

    constructor(pixels: PixelBits) {
        this.pixels = pixels;
        this.open = pixels.bits.slice();
        this.cornerBits = emptyBits(pixels.width, pixels.height + 1);
    }

    get count() {
        return this.list.length >> 2;
    }

    get values() {
        return this.list.data;
    }

    /** Merges the pixels left in rows [fromY, toY), with everything below that they reach. */
    mergeRows(fromY: number, toY: number) {
        const { open } = this;
        const { stride } = this.pixels;
        for (let y = fromY; y < toY; y++) {
            const row = y * stride;
            for (let word = row; word < row + stride; word++) {
                while (open[word] !== 0) this.addRectangle(y, word);
            }
        }
    }

    /** Takes the rectangle that starts at a word's first open pixel: widest first, then highest. */
    private addRectangle(y: number, word: number) {
        const { open, cornerBits, list } = this;
        const { stride, height } = this.pixels;
        const first = lowestBit(open[word]);
        // Rows end in a 0 bit, so a run ends in its row.
        let lastWord = word;
        let gaps = ~open[word] & (-1 << first);
        while (gaps === 0) gaps = ~open[++lastWord];
        const end = lowestBit(gaps);
        const firstMask = -1 << first;
        const lastMask = ~(-1 << end);
        const span = lastWord - word;
        let bottom = y + 1;
        if (span === 0) {
            const mask = firstMask & lastMask;
            open[word] &= ~mask;
            for (let at = word + stride; bottom < height; bottom++, at += stride) {
                if ((open[at] & mask) !== mask) break;
                open[at] &= ~mask;
            }
        } else {
            const isOpen = (at: number) => {
                if ((open[at] & firstMask) !== firstMask) return false;
                for (let i = at + 1; i < at + span; i++) if (open[i] !== -1) return false;
                return (open[at + span] & lastMask) === lastMask;
            };
            for (let at = word; ; bottom++) {
                open[at] &= ~firstMask;
                open.fill(0, at + 1, at + span);
                open[at + span] &= ~lastMask;
                at += stride;
                if (bottom === height || !isOpen(at)) break;
            }
        }
        const row = y * stride;
        const below = (bottom - y) * stride;
        cornerBits[word] |= 1 << first;
        cornerBits[lastWord] |= 1 << end;
        cornerBits[word + below] |= 1 << first;
        cornerBits[lastWord + below] |= 1 << end;
        list.reserve(4);
        const { data, length } = list;
        const x = ((word - row) << 5) + first;
        data[length] = x;
        data[length + 1] = y;
        data[length + 2] = ((lastWord - row) << 5) + end - x;
        data[length + 3] = bottom - y;
        list.length = length + 4;
    }

    /** The vertices at rectangle corners, once every row is merged. */
    corners() {
        return new VertexSet(this.pixels.stride, this.cornerBits);
    }
}

/** The corners on one rectangle's outline: its own and those of its neighbors, in order. */
export class RectangleOutline {
    private readonly corners: VertexSet;
    private readonly rectangles: Int32Array;
    xs = new Int32Array(64);
    ys = new Int32Array(64);
    /** Their places among all corners. */
    places = new Int32Array(64);

    constructor(rectangles: GridRectangles, corners: VertexSet) {
        this.rectangles = rectangles.values;
        this.corners = corners;
    }

    /**
     * Collects along the top, down the right, back along the bottom and up the left, into `xs`,
     * `ys` and `places`. Returns how many there are.
     */
    collect(rectangle: number) {
        const { corners, rectangles } = this;
        const { bits, stride } = corners;
        const x = rectangles[4 * rectangle];
        const y = rectangles[4 * rectangle + 1];
        const right = x + rectangles[4 * rectangle + 2];
        const bottom = y + rectangles[4 * rectangle + 3];
        const most = 2 * (right - x + bottom - y);
        if (this.xs.length < most) {
            this.xs = new Int32Array(2 * most);
            this.ys = new Int32Array(2 * most);
            this.places = new Int32Array(2 * most);
        }
        const { xs, ys, places } = this;
        let count = 0;
        const rightWord = right >> 5;
        const rightBit = right & 31;

        let row = y * stride;
        let word = x >> 5;
        let place = corners.placeOf(x, y);
        let set = bits[row + word] & (-1 << (x & 31));
        for (;;) {
            while (set === 0) set = bits[row + ++word];
            const at = (word << 5) + lowestBit(set);
            xs[count] = at;
            ys[count] = y;
            places[count++] = place++;
            if (at === right) break;
            set &= set - 1;
        }
        for (let at = y + 1; at < bottom; at++) {
            if (!((bits[at * stride + rightWord] >>> rightBit) & 1)) continue;
            xs[count] = right;
            ys[count] = at;
            places[count++] = corners.placeOf(right, at);
        }
        row = bottom * stride;
        word = rightWord;
        place = corners.placeOf(right, bottom);
        set = bits[row + word] & (-1 >>> (31 - rightBit));
        for (;;) {
            while (set === 0) set = bits[row + --word];
            const bit = 31 - Math.clz32(set);
            const at = (word << 5) + bit;
            xs[count] = at;
            ys[count] = bottom;
            places[count++] = place--;
            if (at === x) break;
            set ^= 1 << bit;
        }
        const leftWord = x >> 5;
        const leftBit = x & 31;
        for (let at = bottom - 1; at > y; at--) {
            if (!((bits[at * stride + leftWord] >>> leftBit) & 1)) continue;
            xs[count] = x;
            ys[count] = at;
            places[count++] = corners.placeOf(x, at);
        }
        return count;
    }
}
