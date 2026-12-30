/**
 * A pixel mask as one bit per pixel, so the mesher looks at 32 pixels at a time. Rows start on a
 * new word and have room for one more column than the mask, so a row also holds one bit for each
 * of its `width + 1` grid vertices. Bits past the row's end stay 0.
 */

export type PixelMask = Uint8Array | Uint8ClampedArray | boolean[];

export interface PixelBits {
    width: number;
    height: number;
    /** Words in one row. */
    stride: number;
    bits: Int32Array;
}

/** An empty grid with one bit for every vertex around `rows - 1` rows of pixels. */
export function emptyBits(width: number, rows: number) {
    return new Int32Array(((width >> 5) + 1) * rows);
}

/** How many bits of a word are set. */
export function bitCount(word: number) {
    word -= (word >>> 1) & 0x55555555;
    word = (word & 0x33333333) + ((word >>> 2) & 0x33333333);
    return Math.imul((word + (word >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** The place of a word's lowest set bit; the word must not be 0. */
export function lowestBit(word: number) {
    return 31 - Math.clz32(word & -word);
}

export function packPixels(pixels: PixelMask, width: number, height: number): PixelBits {
    const stride = (width >> 5) + 1;
    const bits = new Int32Array(stride * height);
    for (let y = 0, index = 0; y < height; y++) {
        const end = index + width;
        for (let word = y * stride; index < end; word++) {
            const stop = Math.min(end, index + 32);
            let value = 0;
            for (let bit = 1; index < stop; index++, bit <<= 1) if (pixels[index]) value |= bit;
            bits[word] = value;
        }
    }
    return { width, height, stride, bits };
}

/**
 * Fills a pixel wherever two regions touch only at a corner, which would not be manifold. Returns
 * whether anything was filled.
 */
export function repairCornerContacts({ height, stride, bits }: PixelBits): boolean {
    // Filling can make a new contact, so look again, but only at rows a filled pixel touches.
    const pending = new Uint8Array(height).fill(1);
    // Contacts climb a zigzag one row per pass. A filled pixel never affects the rows below, so
    // the last pass goes from the bottom up and closes the rest. The passes before it stay so
    // that every mask they settle keeps its shape.
    const lastPass = 8;
    let repaired = false;
    let changed = true;
    for (let pass = 0; changed && pass <= lastPass; pass++) {
        changed = false;
        for (let row = 0; row < height - 1; row++) {
            const y = pass === lastPass ? height - 2 - row : row;
            if (!pending[y]) continue;
            pending[y] = 0;
            if (!repairRow(bits, y * stride, stride)) continue;
            changed = true;
            repaired = true;
            // This row is settled: a filled pixel now matches the one below it.
            if (y > 0) pending[y - 1] = 1;
        }
    }
    return repaired;
}

/** Fills the contacts between a row, starting at word `start`, and the row below, left to right. */
function repairRow(bits: Int32Array, start: number, stride: number) {
    let filled = false;
    // The last pixel of the word before, in this row, and whether the one below it differs.
    let left = 0;
    let leftDiffers = 0;
    for (let word = start; word < start + stride; word++) {
        const below = bits[word + stride];
        let top = bits[word];
        for (let from = -1; ; ) {
            const differs = top ^ below;
            // Both columns change between the rows, in opposite directions.
            const contacts =
                differs & ((differs << 1) | leftDiffers) & (top ^ ((top << 1) | left)) & from;
            if (contacts === 0) break;
            // Always the empty one of the upper two pixels.
            const contact = contacts & -contacts;
            if (!(top & contact)) top |= contact;
            else if (contact !== 1) top |= contact >>> 1;
            else {
                bits[word - 1] |= 1 << 31;
                left = 1;
                leftDiffers = (bits[word + stride - 1] >>> 31) ^ 1;
            }
            filled = true;
            from = -contact;
        }
        bits[word] = top;
        left = top >>> 31;
        leftDiffers = (top ^ below) >>> 31;
    }
    return filled;
}

/** The mask again, as 0 or 1 per pixel. */
export function unpackPixels({ width, height, stride, bits }: PixelBits) {
    const pixels = new Uint8Array(width * height);
    for (let y = 0, index = 0; y < height; y++) {
        for (let x = 0; x < width; x++, index++) {
            pixels[index] = (bits[y * stride + (x >> 5)] >>> (x & 31)) & 1;
        }
    }
    return pixels;
}

export function countPixels({ bits }: PixelBits) {
    let count = 0;
    for (let word = 0; word < bits.length; word++) count += bitCount(bits[word]);
    return count;
}
