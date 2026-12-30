export function stableHash32(value: string): number {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index++) {
        hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
    }
    return hash >>> 0;
}

/** Items of a long list turned into text at a time, so that its whole text never exists. */
const LIST_CHUNK = 512;

/**
 * FNV-1a over 64 bits, fed in pieces. Its prime is 2^40 + 0x1b3, so every step fits in 32-bit
 * numbers: the low half is kept as two 16-bit parts, whose products leave room for the carry.
 */
class StableHash64 {
    private high = 0xcbf29ce4 | 0;
    private middle = 0x8422;
    private low = 0x2325;

    add(text: string): void {
        let { high, middle, low } = this;
        for (let index = 0; index < text.length; index++) {
            low ^= text.charCodeAt(index);
            const lowProduct = low * 0x1b3;
            const middleProduct = middle * 0x1b3 + (lowProduct >>> 16);
            high =
                (Math.imul(high, 0x1b3) + (middleProduct >>> 16) + ((middle << 24) | (low << 8))) |
                0;
            middle = middleProduct & 0xffff;
            low = lowProduct & 0xffff;
        }
        this.high = high;
        this.middle = middle;
        this.low = low;
    }

    digest(): string {
        const low = ((this.middle << 16) | this.low) >>> 0;
        return [this.high >>> 0, low].map((half) => half.toString(16).padStart(8, '0')).join('');
    }
}

function isLongList(value: unknown): value is unknown[] {
    return Array.isArray(value) && value.length > LIST_CHUNK;
}

function holdsLongList(value: unknown): value is object {
    return (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value) &&
        !('toJSON' in value) &&
        Object.values(value).some(isLongList)
    );
}

/** Hashes what `JSON.stringify(value)` returns, a chunk at a time where a long list is in it. */
function addJson(hash: StableHash64, value: unknown): void {
    if (isLongList(value)) {
        for (let start = 0; start < value.length; start += LIST_CHUNK) {
            hash.add(start === 0 ? '[' : ',');
            hash.add(JSON.stringify(value.slice(start, start + LIST_CHUNK)).slice(1, -1));
        }
        hash.add(']');
    } else if (holdsLongList(value)) {
        let separator = '{';
        for (const [key, item] of Object.entries(value)) {
            // An item JSON leaves out, such as undefined, gives '{}'.
            const member = isLongList(item)
                ? `${JSON.stringify(key)}:`
                : JSON.stringify({ [key]: item }).slice(1, -1);
            if (!member) continue;
            hash.add(separator + member);
            if (isLongList(item)) addJson(hash, item);
            separator = ',';
        }
        hash.add('}');
    } else {
        hash.add(JSON.stringify(value));
    }
}

/**
 * Deterministic, browser-safe 64-bit fingerprint of a value's JSON, for cache and integrity keys.
 * Fingerprints are saved and compared, so the same value must keep giving the same one.
 */
export function fingerprintJson(prefix: string, value: unknown): string {
    const hash = new StableHash64();
    addJson(hash, value);
    return `${prefix}-${hash.digest()}`;
}
