/**
 * Finds vertices that share a point, for exports that weld them. Two points are the same when their
 * coordinates are written the same: -0 is 0, and NaN is NaN.
 */

/** Slots of a new table; always a power of two, and at most half of them in use. */
const MIN_SLOTS = 1 << 10;
/**
 * Slots looked at beyond the first, on average per point, before the table gives up. Points spread
 * well need fewer than two; only ones made to collide need more.
 */
const EXTRA_LOOKS = 8;

function hashPoint(x: number, y: number, z: number): number {
    let hash =
        Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(y | 0, 0x85ebca77) ^ Math.imul(z | 0, 0xc2b2ae3d);
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
    return hash ^ (hash >>> 13);
}

export class VertexWelder {
    /** Vertex indices plus one, by the hash of their points; 0 is free. */
    private slots: Int32Array;
    private used = 0;
    /** How many more slots may be looked at before the points go to `named`. */
    private patience = MIN_SLOTS;
    /** Vertex indices by the text of their points: slower, but not for some points only. */
    private readonly named = new Map<string, number>();
    private readonly hash: typeof hashPoint;
    /** For {@link expect}: the first slots of its points, and what it read, so the reads stay. */
    private homes = new Int32Array(0);
    protected lastRead = 0;

    /** `points` is about how many different points to expect; `hash` is for tests. */
    constructor(points = 0, hash = hashPoint) {
        let slots = MIN_SLOTS;
        while (slots < 2 * points && slots < 1 << 30) slots *= 2;
        this.slots = new Int32Array(slots);
        this.hash = hash;
    }

    /**
     * The first vertex at this point, or -1 if there is none, which makes `next` the one. `coords`
     * holds the coordinates of the vertices so far, three each.
     */
    find(coords: Float64Array, x: number, y: number, z: number, next: number): number {
        // NaN differs from itself, so the table would not find it.
        if (this.slots.length === 0 || x !== x || y !== y || z !== z) {
            return this.findNamed(x, y, z, next);
        }
        if (2 * this.used >= this.slots.length) this.grow(coords);
        const { slots } = this;
        const mask = slots.length - 1;
        this.patience += EXTRA_LOOKS;
        for (let at = this.hash(x, y, z) & mask; ; at = (at + 1) & mask) {
            const vertex = slots[at] - 1;
            if (vertex < 0) {
                slots[at] = next + 1;
                this.used++;
                return -1;
            }
            const from = 3 * vertex;
            if (coords[from] === x && coords[from + 1] === y && coords[from + 2] === z) {
                return vertex;
            }
            if (--this.patience < 0) {
                this.nameAll(coords);
                return this.findNamed(x, y, z, next);
            }
        }
    }

    /**
     * Reads the places {@link find} will look at for the next `count` points, so that the processor
     * fetches these from a large table together instead of waiting for one after the other. Changes
     * nothing else.
     */
    expect(coords: Float64Array, points: Float64Array, count: number) {
        const { slots } = this;
        if (slots.length === 0) return;
        if (this.homes.length < count) this.homes = new Int32Array(count);
        const { homes } = this;
        const mask = slots.length - 1;
        let read = 0;
        for (let i = 0; i < count; i++) {
            homes[i] = this.hash(points[3 * i], points[3 * i + 1], points[3 * i + 2]) & mask;
            read ^= slots[homes[i]];
        }
        for (let i = 0; i < count; i++) {
            const vertex = slots[homes[i]] - 1;
            if (vertex >= 0) read ^= coords[3 * vertex];
        }
        this.lastRead = read;
    }

    private findNamed(x: number, y: number, z: number, next: number): number {
        const name = `${x},${y},${z}`;
        const vertex = this.named.get(name);
        if (vertex !== undefined) return vertex;
        this.named.set(name, next);
        return -1;
    }

    private grow(coords: Float64Array) {
        const old = this.slots;
        const slots = new Int32Array(2 * old.length);
        const mask = slots.length - 1;
        for (const entry of old) {
            if (entry === 0) continue;
            const from = 3 * (entry - 1);
            let at = this.hash(coords[from], coords[from + 1], coords[from + 2]) & mask;
            while (slots[at] !== 0) {
                at = (at + 1) & mask;
                this.patience--;
            }
            slots[at] = entry;
        }
        this.slots = slots;
    }

    private nameAll(coords: Float64Array) {
        for (const entry of this.slots) {
            if (entry === 0) continue;
            const from = 3 * (entry - 1);
            this.findNamed(coords[from], coords[from + 1], coords[from + 2], entry - 1);
        }
        this.slots = new Int32Array(0);
    }
}
