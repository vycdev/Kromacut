import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync } from 'fflate';
import JSZip from 'jszip';
import { StreamingZipWriter, crc32 } from '../src/lib/zipWriter.ts';

const DATE = new Date(Date.UTC(2026, 10, 28, 12, 30, 10));

function patternBytes(length: number, seed: number) {
    const bytes = new Uint8Array(length);
    let state = seed;
    for (let i = 0; i < length; i++) {
        state = (state * 1103515245 + 12345) >>> 0;
        // Mostly text-like so deflate has something to find.
        bytes[i] = i % 7 === 0 ? state >>> 24 : 0x61 + (i % 23);
    }
    return bytes;
}

async function bytesOf(blob: Blob) {
    return new Uint8Array(await blob.arrayBuffer());
}

function writeSample(zip: StreamingZipWriter, large: Uint8Array) {
    zip.addFile('[Content_Types].xml', '<Types/>');
    zip.addDirectory('_rels/');
    zip.addFile('_rels/.rels', '<Relationships/>');
    zip.addFile('empty.txt', '');
    const entry = zip.beginFile('3D/3dmodel.model');
    for (let offset = 0; offset < large.length; offset += 1_000_003) {
        entry.write(large.subarray(offset, offset + 1_000_003));
    }
    entry.close();
    zip.addFile('Metadata/naïve.config', 'ünïcode');
}

test('crc32 matches the standard check value and continues across chunks', () => {
    const bytes = new TextEncoder().encode('123456789');
    assert.equal(crc32(bytes), 0xcbf43926);
    assert.equal(crc32(bytes.subarray(4), crc32(bytes.subarray(0, 4))), 0xcbf43926);
    assert.equal(crc32(new Uint8Array(0)), 0);
});

for (const forceZip64 of [false, true]) {
    test(`streamed ZIP${forceZip64 ? '64' : ''} archives read back in JSZip and fflate`, async () => {
        const large = patternBytes(5_500_000, 7);
        const zip = new StreamingZipWriter({ date: DATE, forceZip64 });
        writeSample(zip, large);
        const blob = zip.finish();
        assert.equal(blob.type, 'application/zip');
        const bytes = await bytesOf(blob);

        const jszip = await JSZip.loadAsync(bytes, { checkCRC32: true });
        assert.deepEqual(Object.keys(jszip.files), [
            '[Content_Types].xml',
            '_rels/',
            '_rels/.rels',
            'empty.txt',
            '3D/3dmodel.model',
            'Metadata/naïve.config',
        ]);
        assert.equal(jszip.files['_rels/'].dir, true);
        assert.equal(await jszip.file('[Content_Types].xml')!.async('string'), '<Types/>');
        assert.equal(await jszip.file('empty.txt')!.async('string'), '');
        assert.equal(await jszip.file('Metadata/naïve.config')!.async('string'), 'ünïcode');
        assert.deepEqual(await jszip.file('3D/3dmodel.model')!.async('uint8array'), large);
        assert.equal(jszip.files['3D/3dmodel.model'].date.getTime(), DATE.getTime());

        const files = unzipSync(bytes);
        assert.deepEqual(files['3D/3dmodel.model'], large);
        assert.equal(new TextDecoder().decode(files['_rels/.rels']), '<Relationships/>');

        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const hasSignature = (signature: number) =>
            bytes.some((_, i) => i + 4 <= bytes.length && view.getUint32(i, true) === signature);
        assert.equal(hasSignature(0x06064b50), forceZip64, 'Zip64 end of central directory');
        assert.equal(hasSignature(0x07064b50), forceZip64, 'Zip64 locator');
        // Compression actually ran on the streamed entry.
        assert.ok(bytes.length < large.length / 2);
    });
}

test('the streaming ZIP writer rejects overlapping, duplicate and late entries', () => {
    const zip = new StreamingZipWriter();
    const entry = zip.beginFile('a.txt');
    assert.throws(() => zip.addFile('b.txt', 'b'), /still open/);
    assert.throws(() => zip.finish(), /still open/);
    entry.write(new Uint8Array([1, 2, 3]));
    entry.close();
    assert.throws(() => entry.write(new Uint8Array([4])), /already closed/);
    assert.throws(() => zip.addFile('a.txt', 'again'), /Duplicate/);
    assert.throws(() => zip.addDirectory('folder'), /must end with/);
    zip.finish();
    assert.throws(() => zip.addFile('c.txt', 'c'), /already finished/);
    assert.throws(() => zip.finish(), /already finished/);
});
