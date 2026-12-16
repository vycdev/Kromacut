// CRC-32 as ZIP and PNG use it. Kept apart from zipWriter so the PNG import check can
// use it without loading fflate.

let crcTables: Uint32Array | undefined;

/** Four 256-entry tables, so the CRC can consume four bytes per step. */
function crc32Tables(): Uint32Array {
    if (crcTables) return crcTables;
    crcTables = new Uint32Array(1024);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTables[n] = c >>> 0;
    }
    for (let n = 0; n < 256; n++) {
        let c = crcTables[n];
        for (let table = 1; table < 4; table++) {
            c = crcTables[c & 0xff] ^ (c >>> 8);
            crcTables[table * 256 + n] = c;
        }
    }
    return crcTables;
}

/** Continues a CRC-32 over `bytes`; start from 0. */
export function crc32(bytes: Uint8Array, crc = 0): number {
    const t = crc32Tables();
    let c = ~crc;
    let i = 0;
    for (const end = bytes.length - 3; i < end; i += 4) {
        c ^= bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
        c =
            t[768 + (c & 0xff)] ^
            t[512 + ((c >>> 8) & 0xff)] ^
            t[256 + ((c >>> 16) & 0xff)] ^
            t[c >>> 24];
    }
    for (; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return ~c >>> 0;
}
