import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync } from 'fflate';
import JSZip from 'jszip';
import { crc32Combine } from '../src/lib/crc32.ts';
import { StreamingZipWriter, crc32, endZip64, entryZip64 } from '../src/lib/zipWriter.ts';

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

test('the CRC-32 of two parts makes that of the whole', () => {
    const bytes = patternBytes(100_000, 3);
    for (const at of [0, 1, 7, 4096, 65_537, 99_999, 100_000]) {
        const [first, second] = [bytes.subarray(0, at), bytes.subarray(at)];
        assert.equal(crc32Combine(crc32(first), crc32(second), second.length), crc32(bytes));
    }
    // Lengths past 32 bits, against the same zeros taken in steps.
    const zeros = new Uint8Array(1 << 20);
    let step = { crc: crc32(zeros), length: zeros.length };
    const whole = { ...step };
    while (step.length < 2 ** 33) {
        step = { crc: crc32Combine(step.crc, step.crc, step.length), length: 2 * step.length };
        whole.crc = crc32Combine(whole.crc, step.crc, step.length);
        whole.length += step.length;
    }
    assert.equal(
        crc32Combine(step.crc, whole.crc, whole.length),
        crc32Combine(whole.crc, step.crc, step.length)
    );
});

test('stored pieces join into one entry', async () => {
    const bytes = patternBytes(50_000, 5);
    const piece = (from: number, to?: number) => {
        const entry = new StreamingZipWriter().beginFile('piece', { store: true });
        entry.write(bytes.subarray(from, to));
        return entry.detach();
    };
    const zip = new StreamingZipWriter({ date: DATE });
    const entry = zip.beginFile('whole.bin', { store: true });
    entry.write(bytes.subarray(0, 10));
    entry.append(piece(10, 30_000));
    entry.append(piece(30_000));
    entry.close();
    const read = await JSZip.loadAsync(await bytesOf(zip.finish()), { checkCRC32: true });
    assert.deepEqual(await read.file('whole.bin')!.async('uint8array'), bytes);

    // fflate leaves a block open between writes, so nothing can follow it.
    const deflated = new StreamingZipWriter().beginFile('text');
    deflated.write(bytes);
    assert.throws(() => deflated.append(piece(0)), /open deflate block/);
    assert.throws(() => deflated.detach(), /stored/);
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

test('stored entries keep their bytes uncompressed and read back', async () => {
    const zip = new StreamingZipWriter({ date: DATE });
    const payload = patternBytes(300_000, 3);
    const reused = new Uint8Array(1000);
    const entry = zip.beginFile('Metadata/image.png', { store: true });
    for (let offset = 0; offset < payload.length; offset += reused.length) {
        // The caller reuses its buffer; the entry must keep its own copy.
        reused.set(payload.subarray(offset, offset + reused.length));
        entry.write(reused.subarray(0, Math.min(reused.length, payload.length - offset)));
    }
    entry.close();
    zip.addFile('small.png', new Uint8Array([1, 2, 3]), { store: true });
    zip.addFile('text.txt', 'deflated');
    const bytes = await bytesOf(zip.finish());

    const jszip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    assert.deepEqual(await jszip.file('Metadata/image.png')!.async('uint8array'), payload);
    assert.deepEqual(await jszip.file('small.png')!.async('uint8array'), new Uint8Array([1, 2, 3]));
    assert.deepEqual(unzipSync(bytes)['Metadata/image.png'], payload);
    // Method 0 in the local header, and the archive holds the payload as is.
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    assert.equal(view.getUint32(0, true), 0x04034b50);
    assert.equal(view.getUint16(8, true), 0);
    assert.ok(bytes.length > payload.length);
});

test('an aborted entry leaves no trace and frees its name', async () => {
    const zip = new StreamingZipWriter({ date: DATE });
    zip.addFile('first.txt', 'one');
    const entry = zip.beginFile('broken.png', { store: true });
    entry.write(new Uint8Array(5000).fill(7));
    entry.abort();
    assert.throws(() => entry.write(new Uint8Array([1])), /already closed/);
    entry.abort();
    entry.close();
    zip.addFile('last.txt', 'two');
    const bytes = await bytesOf(zip.finish());
    const jszip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    assert.deepEqual(Object.keys(jszip.files), ['first.txt', 'last.txt']);
    assert.ok(bytes.length < 5000, 'the aborted bytes are not in the archive');

    const reuse = new StreamingZipWriter();
    reuse.beginFile('again.txt').abort();
    reuse.addFile('again.txt', 'works');
    const reread = await JSZip.loadAsync(await bytesOf(reuse.finish()));
    assert.equal(await reread.file('again.txt')!.async('string'), 'works');
});

test('Zip64 starts exactly where a 32-bit field would hold its 0xFFFFFFFF marker', () => {
    const max = 0xffffffff;
    assert.deepEqual(entryZip64(max - 1, max - 1, max - 1), { sizes: false, offset: false });
    assert.deepEqual(entryZip64(max, 0, 0), { sizes: true, offset: false });
    assert.deepEqual(entryZip64(0, max, 0), { sizes: true, offset: false });
    assert.deepEqual(entryZip64(0, 0, max), { sizes: false, offset: true });
    assert.equal(endZip64(0xfffe, max - 1, max - 1, false), false);
    assert.equal(endZip64(0xffff, 0, 0, false), true);
    assert.equal(endZip64(1, max, 0, false), true);
    assert.equal(endZip64(1, 0, max, false), true);
    // An entry over 4 GB that compresses small still needs the Zip64 end records.
    assert.equal(endZip64(1, 100, 1000, true), true);
});

for (const count of [0xfffe, 0xffff]) {
    test(`an archive of ${count} entries ${count < 0xffff ? 'stays plain' : 'uses Zip64'} and reads back`, async () => {
        const zip = new StreamingZipWriter({ date: DATE });
        for (let i = 0; i < count; i++) zip.addDirectory(`d${i}/`);
        const bytes = await bytesOf(zip.finish());
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const end = bytes.length - 22;
        assert.equal(view.getUint32(end, true), 0x06054b50);
        assert.equal(view.getUint16(end + 10, true), count < 0xffff ? count : 0xffff);
        // A Zip64 locator sits right before the classic end record.
        assert.equal(view.getUint32(end - 20, true) === 0x07064b50, count === 0xffff);
        const jszip = await JSZip.loadAsync(bytes);
        assert.equal(Object.keys(jszip.files).length, count);
        assert.ok(jszip.files[`d${count - 1}/`].dir);
    });
}

test('an entry over 4 GB that compresses small gets the Zip64 end records', async () => {
    const zip = new StreamingZipWriter({ date: DATE });
    zip.addFile('big.bin', 'stand-in');
    // Writing 4 GB takes too long here: give the recorded entry that size instead.
    (zip as unknown as { records: { size: number }[] }).records[0].size = 2 ** 32 + 5;
    const bytes = await bytesOf(zip.finish());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.length - 22;
    assert.equal(view.getUint32(end - 20, true), 0x07064b50, 'Zip64 locator');
    const zip64End = Number(view.getBigUint64(end - 20 + 8, true));
    assert.equal(view.getUint32(zip64End, true), 0x06064b50, 'Zip64 end record');
    assert.equal(Number(view.getBigUint64(zip64End + 32, true)), 1, 'entry count');
    assert.equal(view.getUint16(end + 10, true), 0xffff);
});
