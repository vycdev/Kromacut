/**
 * The command line's file readers and argument parser on hand-built inputs: strict PNG decoding
 * (checksums, legal formats, decompression bombs, unusual layouts), chunked 3MF read-back, and
 * `--flag=value` / `--no-flag` switches.
 */
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { describe, test } from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { parseArgs, type OptionSpec } from '../cli/args.ts';
import { CliError, EXIT_CODES } from '../cli/errors.ts';
import { decodeImageBytes, encodePng, pngScanlineBytes } from '../cli/image.ts';
import { inspect3mf } from '../cli/meshReport.ts';

// ---------------------------------------------------------------- PNG builders

function chunk(type: string, data: Uint8Array, corruptCrc = false): Buffer {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4);
    const crc = crc32(data, crc32(Buffer.from(type, 'latin1'))) >>> 0;
    tail.writeUInt32BE(corruptCrc ? (crc ^ 1) >>> 0 : crc, 0);
    return Buffer.concat([head, data, tail]);
}

function ihdr(width: number, height: number, bitDepth: number, colorType: number, interlace = 0) {
    const data = Buffer.alloc(13);
    data.writeUInt32BE(width, 0);
    data.writeUInt32BE(height, 4);
    data[8] = bitDepth;
    data[9] = colorType;
    data[12] = interlace;
    return data;
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function png(parts: Buffer[]): Uint8Array {
    return new Uint8Array(Buffer.concat([SIGNATURE, ...parts, chunk('IEND', Buffer.alloc(0))]));
}

/** Rows of already packed samples, each prefixed with filter 0 (None). */
function scanlines(rows: number[][]): Buffer {
    return Buffer.concat(rows.map((row) => Buffer.from([0, ...row])));
}

function expectInvalid(bytes: Uint8Array, message: RegExp) {
    assert.throws(
        () => decodeImageBytes(bytes, 'test.png'),
        (error: unknown) =>
            error instanceof CliError &&
            error.exitCode === EXIT_CODES.INVALID_INPUT &&
            message.test(error.message)
    );
}

function pixel(image: ReturnType<typeof decodeImageBytes>, x: number, y: number) {
    const at = (y * image.width + x) * 4;
    return Array.from(image.data.subarray(at, at + 4));
}

describe('cli PNG decoding', () => {
    test('expected scanline length follows the header', () => {
        assert.equal(pngScanlineBytes(3, 2, 8, 6, 0), 2 * (1 + 12));
        assert.equal(pngScanlineBytes(3, 2, 1, 0, 0), 2 * (1 + 1));
        assert.equal(pngScanlineBytes(10, 1, 16, 2, 0), 1 + 60);
        // 2×2 interlaced: only passes 1 (1×1), 6 (1×1) and 7 (2×1) hold pixels.
        assert.equal(pngScanlineBytes(2, 2, 8, 0, 1), 2 + 2 + 3);
    });

    test('a decompression bomb is rejected before it inflates', () => {
        // A 4×4 header with far more zero rows behind it than it needs.
        const bomb = deflateSync(Buffer.alloc(64 * 1024));
        const bytes = png([chunk('IHDR', ihdr(4, 4, 8, 6)), chunk('IDAT', bomb)]);
        expectInvalid(bytes, /inflates past the \d+ bytes a 4×4 image needs/);
    });

    test('a chunk with a bad checksum is rejected', () => {
        const rows = scanlines([[1, 2, 3, 255]]);
        const good = png([chunk('IHDR', ihdr(1, 1, 8, 6)), chunk('IDAT', deflateSync(rows))]);
        assert.deepEqual(pixel(decodeImageBytes(good), 0, 0), [1, 2, 3, 255]);
        const bad = png([chunk('IHDR', ihdr(1, 1, 8, 6)), chunk('IDAT', deflateSync(rows), true)]);
        expectInvalid(bad, /IDAT chunk checksum mismatch/);
    });

    test('illegal bit depth and color type pairs are rejected', () => {
        for (const [bitDepth, colorType] of [
            [4, 2],
            [16, 3],
            [2, 6],
            [1, 4],
            [8, 5],
        ]) {
            const bytes = png([
                chunk('IHDR', ihdr(1, 1, bitDepth, colorType)),
                chunk('IDAT', deflateSync(scanlines([[0, 0, 0, 0, 0, 0, 0, 0]]))),
            ]);
            expectInvalid(bytes, /bit depth|color type/);
        }
    });

    test('truncated image data and a missing IHDR are rejected', () => {
        const short = png([
            chunk('IHDR', ihdr(2, 2, 8, 2)),
            chunk('IDAT', deflateSync(scanlines([[1, 2, 3, 4, 5, 6]]))),
        ]);
        expectInvalid(short, /truncated image data/);
        const headless = new Uint8Array(
            Buffer.concat([SIGNATURE, chunk('IDAT', deflateSync(Buffer.alloc(4)))])
        );
        expectInvalid(headless, /IHDR is not the first chunk/);
    });

    test('16-bit RGB keeps the high byte of each sample', () => {
        const rows = scanlines([
            [0x12, 0x34, 0xab, 0xcd, 0xff, 0x00, 0x00, 0xff, 0x80, 0x80, 0, 0],
        ]);
        const image = decodeImageBytes(
            png([chunk('IHDR', ihdr(2, 1, 16, 2)), chunk('IDAT', deflateSync(rows))])
        );
        assert.deepEqual(pixel(image, 0, 0), [0x12, 0xab, 0xff, 255]);
        assert.deepEqual(pixel(image, 1, 0), [0x00, 0x80, 0x00, 255]);
    });

    test('16-bit gray with alpha', () => {
        const rows = scanlines([[0xff, 0xff, 0x80, 0x00]]);
        const image = decodeImageBytes(
            png([chunk('IHDR', ihdr(1, 1, 16, 4)), chunk('IDAT', deflateSync(rows))])
        );
        assert.deepEqual(pixel(image, 0, 0), [255, 255, 255, 0x80]);
    });

    test('2-bit palette with tRNS transparency', () => {
        const palette = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255]);
        const alpha = Buffer.from([255, 0]); // entry 1 is transparent, entry 2 has no alpha
        // Indices 0,1,2,0 packed into one byte: 00 01 10 00.
        const rows = scanlines([[0b00011000]]);
        const image = decodeImageBytes(
            png([
                chunk('IHDR', ihdr(4, 1, 2, 3)),
                chunk('PLTE', palette),
                chunk('tRNS', alpha),
                chunk('IDAT', deflateSync(rows)),
            ])
        );
        assert.deepEqual(pixel(image, 0, 0), [255, 0, 0, 255]);
        assert.deepEqual(pixel(image, 1, 0), [0, 255, 0, 0]);
        assert.deepEqual(pixel(image, 2, 0), [0, 0, 255, 255]);
        assert.deepEqual(pixel(image, 3, 0), [255, 0, 0, 255]);
    });

    test('Adam7 interlacing places every pass', () => {
        // 3×3 gray, value = 10 * (y * 3 + x). Passes 2 and 3 start past the image.
        const v = (x: number, y: number) => 10 * (y * 3 + x);
        const passes = [
            [[v(0, 0)]], // pass 1
            [], // pass 2: x0=4
            [], // pass 3: y0=4
            [[v(2, 0)]], // pass 4
            [[v(0, 2), v(2, 2)]], // pass 5
            [[v(1, 0)], [v(1, 2)]], // pass 6
            [[v(0, 1), v(1, 1), v(2, 1)]], // pass 7
        ];
        const raw = Buffer.concat(passes.map((rows) => scanlines(rows)));
        assert.equal(raw.length, pngScanlineBytes(3, 3, 8, 0, 1));
        const image = decodeImageBytes(
            png([chunk('IHDR', ihdr(3, 3, 8, 0, 1)), chunk('IDAT', deflateSync(raw))])
        );
        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 3; x++) {
                assert.deepEqual(pixel(image, x, y), [v(x, y), v(x, y), v(x, y), 255]);
            }
        }
    });

    test('PNGs the CLI writes read back unchanged', () => {
        const data = new Uint8ClampedArray([1, 2, 3, 4, 250, 251, 252, 253]);
        const image = decodeImageBytes(encodePng({ width: 2, height: 1, data }));
        assert.deepEqual(Array.from(image.data), Array.from(data));
    });
});

// ---------------------------------------------------------------- 3MF read-back

/** A 3MF with one closed tetrahedron and one component object, written with odd spacing. */
function tetrahedron3mf(level: 0 | 6): Uint8Array {
    const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
 <!-- a comment with <angle> brackets > inside -->
 <resources>
  <basematerials id="1"><base name="Red &amp; &quot;Hot&quot;" displaycolor="#c8102eff"/></basematerials>
  <object id="2" name="Tétra > one" pid="1" pindex="0" type="model">
   <mesh>
    <vertices>
     <vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/>
     <vertex   y="1" x="0" z="0" />
     <vertex x="0" y="0" z="1"/>
    </vertices>
    <triangles>
     <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/>
     <triangle v1="1" v2="2" v3="3"/><triangle v3="2" v1="0" v2="3" />
    </triangles>
   </mesh>
  </object>
  <object id="3" type="model"><components><component objectid="2"/></components></object>
 </resources>
 <build><item objectid="3"/></build>
</model>`;
    return zipSync(
        {
            '3D/3dmodel.model': [strToU8(model), { level }],
            'Metadata/project_settings.config': [
                strToU8(JSON.stringify({ layer_height: '0.08', filament_colour: ['#C8102E'] })),
                { level },
            ],
            'Metadata/custom_gcode_per_layer.xml': [
                strToU8(
                    '<custom_gcodes_per_layer><layer top_z="0.4" type="2"/></custom_gcodes_per_layer>'
                ),
                { level },
            ],
        },
        { mtime: new Date('2026-01-01T00:00:00Z') }
    );
}

describe('cli 3MF read-back', () => {
    test('tags split across tiny chunks give the same report', async () => {
        const bytes = tetrahedron3mf(6);
        const whole = await inspect3mf(bytes, 'tetra.3mf');
        assert.equal(whole.objects.length, 1);
        const [object] = whole.objects;
        assert.equal(object.name, 'Tétra > one');
        assert.equal(object.color, '#C8102E');
        assert.equal(object.vertexCount, 4);
        assert.equal(object.triangleCount, 4);
        assert.equal(object.watertight, true);
        assert.equal(whole.buildItems, 1);
        assert.equal(whole.layerHeight, 0.08);
        assert.deepEqual(whole.pauseHeights, [0.4]);
        assert.deepEqual(whole.materials, [
            { name: 'Red &amp; &quot;Hot&quot;', color: '#C8102E' },
        ]);
        assert.deepEqual(whole.metadataFiles, [
            '3D/3dmodel.model',
            'Metadata/custom_gcode_per_layer.xml',
            'Metadata/project_settings.config',
        ]);
        for (const chunkSize of [1, 3, 7, 64]) {
            assert.deepEqual(await inspect3mf(bytes, 'tetra.3mf', { chunkSize }), whole);
        }
    });

    test('stored (uncompressed) entries read the same way', async () => {
        const stored = await inspect3mf(tetrahedron3mf(0), 'stored.3mf', { chunkSize: 5 });
        const deflated = await inspect3mf(tetrahedron3mf(6), 'deflated.3mf');
        assert.deepEqual(stored, deflated);
    });

    test('a corrupt or non-3MF archive is INVALID_INPUT, never an internal error', async () => {
        const bytes = tetrahedron3mf(6);
        const damaged = bytes.slice();
        // Flip bytes in the middle of the compressed model.
        for (let i = 200; i < 240; i++) damaged[i] ^= 0x5a;
        for (const [label, input] of [
            ['damaged.3mf', damaged],
            ['text.3mf', strToU8('not a zip')],
            ['empty.3mf', zipSync({ 'readme.txt': strToU8('hi') })],
        ] as const) {
            await assert.rejects(
                inspect3mf(input, label),
                (error: unknown) =>
                    error instanceof CliError && error.exitCode === EXIT_CODES.INVALID_INPUT,
                label
            );
        }
    });
});

// ---------------------------------------------------------------- argument parsing

describe('cli argument parsing', () => {
    const specs: OptionSpec[] = [
        { name: 'check', type: 'boolean', description: 'check', default: true },
        { name: 'colors', type: 'integer', description: 'colors', min: 2, max: 16 },
        { name: 'name', type: 'string', description: 'name', alias: 'n' },
        { name: 'order', type: 'list', description: 'order' },
    ];
    const check = (...argv: string[]) => parseArgs(argv, specs).options.check;
    const usageError = (error: unknown) =>
        error instanceof CliError && error.exitCode === EXIT_CODES.USAGE;

    test('switches: --flag, --no-flag and =true/=false on both forms', () => {
        assert.equal(check(), true);
        assert.equal(check('--check'), true);
        assert.equal(check('--no-check'), false);
        assert.equal(check('--check=true'), true);
        assert.equal(check('--check=false'), false);
        assert.equal(check('--no-check=true'), false);
        assert.equal(check('--no-check=false'), true);
        assert.throws(() => check('--check=maybe'), usageError);
        assert.throws(() => check('--no-check=1'), usageError);
    });

    test('values: --flag value, --flag=value, aliases and lists', () => {
        const { options } = parseArgs(
            ['--colors=4', '-n', 'a=b', '--order', '2,0', '--order=1'],
            specs
        );
        assert.equal(options.colors, 4);
        assert.equal(options.name, 'a=b');
        assert.deepEqual(options.order, ['2', '0', '1']);
        assert.equal(parseArgs(['--name='], specs).options.name, '');
        assert.throws(() => parseArgs(['--colors=4.5'], specs), usageError);
        assert.throws(() => parseArgs(['--colors=99'], specs), usageError);
        assert.throws(() => parseArgs(['--colors'], specs), usageError);
        assert.throws(() => parseArgs(['--no-colors'], specs), usageError);
        assert.throws(() => parseArgs(['--name', '--check'], specs), usageError);
    });
});
