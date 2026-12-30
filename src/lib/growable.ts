type NumberArray = Float64Array | Float32Array | Int32Array | Uint32Array | Int8Array;

/** Numbers in a typed array that doubles as it fills, so large meshes stay off the JS heap. */
export class Growable<T extends NumberArray> {
    /** Backing array; entries past `length` are unused. */
    data: T;
    length = 0;
    private readonly create: (length: number) => T;

    constructor(create: (length: number) => T) {
        this.create = create;
        this.data = create(1024);
    }

    push(value: number) {
        if (this.length === this.data.length) this.reserve(1);
        this.data[this.length++] = value;
    }

    /** Empties it for reuse, letting go of a large buffer. */
    clear() {
        this.length = 0;
        if (this.data.length > 1 << 16) this.data = this.create(1024);
    }

    /** Makes room for `count` more values, which the caller then writes to `data` itself. */
    reserve(count: number) {
        let capacity = this.data.length;
        while (capacity < this.length + count) capacity *= 2;
        if (capacity === this.data.length) return;
        const grown = this.create(capacity);
        grown.set(this.data);
        this.data = grown;
    }
}

export const growableInt32 = () => new Growable((length) => new Int32Array(length));
export const growableUint32 = () => new Growable((length) => new Uint32Array(length));
export const growableFloat32 = () => new Growable((length) => new Float32Array(length));
export const growableFloat64 = () => new Growable((length) => new Float64Array(length));

const PAGE_BITS = 4;
const PAGE_SIZE = 1 << PAGE_BITS;
const GROUP_BITS = 6;
const GROUP_SIZE = 1 << GROUP_BITS;

/** Empties a buffer down to its first `kept` values, all 0. Frees a large one. */
function clearToZeros(buffer: Growable<Int32Array>, kept: number) {
    const { data, length } = buffer;
    buffer.clear();
    if (buffer.data === data) data.fill(0, 0, length);
    buffer.length = kept;
}

/**
 * Integers by index, all 0 at first. Only short pages with something written to them take memory,
 * so a few values scattered over a large image stay cheap. Pages are found through groups, whose
 * places take little memory for the same reason.
 */
export class PagedInt32 {
    /** Each group's place in `pages`, in groups. Place 0 is for groups with nothing written. */
    private readonly groups: Int32Array;
    /** Each page's place in `data`, in pages. Place 0 is for pages with nothing written. */
    private readonly pages = growableInt32();
    private readonly data = growableInt32();
    /** Which groups have a place. */
    private readonly used = growableInt32();

    constructor(length: number) {
        this.groups = new Int32Array(Math.ceil(length / (PAGE_SIZE * GROUP_SIZE)));
        this.pages.length = GROUP_SIZE;
        this.data.length = PAGE_SIZE;
    }

    get(index: number) {
        const group = this.groups[index >> (PAGE_BITS + GROUP_BITS)];
        const page =
            this.pages.data[(group << GROUP_BITS) | ((index >> PAGE_BITS) & (GROUP_SIZE - 1))];
        return this.data.data[(page << PAGE_BITS) | (index & (PAGE_SIZE - 1))];
    }

    set(index: number, value: number) {
        const groupIndex = index >> (PAGE_BITS + GROUP_BITS);
        if (this.groups[groupIndex] === 0) {
            this.groups[groupIndex] = this.pages.length >> GROUP_BITS;
            this.used.push(groupIndex);
            this.pages.reserve(GROUP_SIZE);
            this.pages.length += GROUP_SIZE;
        }
        const place =
            (this.groups[groupIndex] << GROUP_BITS) | ((index >> PAGE_BITS) & (GROUP_SIZE - 1));
        if (this.pages.data[place] === 0) {
            this.pages.data[place] = this.data.length >> PAGE_BITS;
            this.data.reserve(PAGE_SIZE);
            this.data.length += PAGE_SIZE;
        }
        this.data.data[(this.pages.data[place] << PAGE_BITS) | (index & (PAGE_SIZE - 1))] = value;
    }

    /** Sets everything back to 0, at the cost of what was written. */
    clear() {
        for (let i = 0; i < this.used.length; i++) this.groups[this.used.data[i]] = 0;
        this.used.clear();
        clearToZeros(this.pages, GROUP_SIZE);
        clearToZeros(this.data, PAGE_SIZE);
    }
}
