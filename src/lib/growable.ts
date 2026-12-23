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
