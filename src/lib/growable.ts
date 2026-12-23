type NumberArray = Float64Array | Float32Array | Int32Array | Int8Array;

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
export const growableFloat64 = () => new Growable((length) => new Float64Array(length));

const PAGE_BITS = 4;
const PAGE_SIZE = 1 << PAGE_BITS;

/**
 * Integers by index, all 0 at first. Only short pages with something written to them take memory,
 * so a few values scattered over a large image stay cheap.
 */
export class PagedInt32 {
    /** Each page's place in `data`, in pages. Place 0 stays all zeros, for pages never written. */
    private readonly pages: Int32Array;
    private readonly data = growableInt32();
    /** Which pages have a place. */
    private readonly used = growableInt32();

    constructor(length: number) {
        this.pages = new Int32Array(Math.ceil(length / PAGE_SIZE));
        this.data.length = PAGE_SIZE;
    }

    get(index: number) {
        return this.data.data[
            (this.pages[index >> PAGE_BITS] << PAGE_BITS) | (index & (PAGE_SIZE - 1))
        ];
    }

    set(index: number, value: number) {
        let page = this.pages[index >> PAGE_BITS];
        if (page === 0) {
            page = this.data.length >> PAGE_BITS;
            this.pages[index >> PAGE_BITS] = page;
            this.used.push(index >> PAGE_BITS);
            this.data.reserve(PAGE_SIZE);
            this.data.length += PAGE_SIZE;
        }
        this.data.data[(page << PAGE_BITS) | (index & (PAGE_SIZE - 1))] = value;
    }

    /** Sets everything back to 0, at the cost of the pages written, and frees a large buffer. */
    clear() {
        for (let i = 0; i < this.used.length; i++) this.pages[this.used.data[i]] = 0;
        this.used.clear();
        const { data } = this.data;
        const { length } = this.data;
        this.data.clear();
        if (this.data.data === data) data.fill(0, 0, length);
        this.data.length = PAGE_SIZE;
    }
}
