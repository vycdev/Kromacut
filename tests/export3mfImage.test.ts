import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import * as THREE from 'three';
import {
    exportObjectTo3MFBlob,
    KROMACUT_SOURCE_IMAGE,
    PLATE_SMALL_THUMBNAIL_PATH,
    PLATE_THUMBNAIL_PATH,
    SMALL_THUMBNAIL_SIZE,
    SOURCE_IMAGE_PATH,
    THUMBNAIL_PATH,
    THUMBNAIL_SIZE,
    type Export3MFOptions,
    type ReadSourceImage,
} from '../src/lib/export3mf.ts';
import type { RgbaImage } from '../src/lib/png.ts';
import { decodePng } from './imageFixtures.ts';
import {
    load3mfZip,
    parseMeshObjects,
    read3mfArchive,
    type ExportedArchiveXml,
} from './helpers/archive3mf.ts';

const IMAGE_PATHS = [
    THUMBNAIL_PATH,
    PLATE_THUMBNAIL_PATH,
    PLATE_SMALL_THUMBNAIL_PATH,
    SOURCE_IMAGE_PATH,
] as const;

const OPC_THUMBNAIL =
    'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail';

/** Colored bands with a transparent margin, like a quantized image on a cut-out. */
function sourceImage(width: number, height: number): RgbaImage {
    const data = new Uint8ClampedArray(width * height * 4);
    const colors = [
        [200, 30, 30],
        [30, 160, 60],
        [40, 60, 200],
        [240, 220, 40],
    ];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const p = (y * width + x) * 4;
            const margin = x < 2 || y < 2 || x >= width - 2 || y >= height - 2;
            const color = colors[Math.floor((x * colors.length) / width)];
            data[p] = margin ? 0 : color[0];
            data[p + 1] = margin ? 0 : color[1];
            data[p + 2] = margin ? 0 : color[2];
            data[p + 3] = margin ? 0 : 255;
        }
    }
    return { width, height, data };
}

function layeredRoot() {
    const root = new THREE.Group();
    ['#C81E1E', '#1EA03C', '#283CC8'].forEach((hex, i) => {
        const geometry = new THREE.BoxGeometry(4, 3, 0.2);
        geometry.translate(0, 0, 0.1 + i * 0.2);
        root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: hex })));
    });
    return root;
}

async function exportArchive(root: THREE.Object3D, options?: Export3MFOptions) {
    return read3mfArchive(await exportObjectTo3MFBlob(root, options), { checkCRC32: true });
}

async function readPng(archive: ExportedArchiveXml, path: string) {
    const file = archive.zip.file(path);
    assert.ok(file, `3MF should contain ${path}`);
    return decodePng(await file.async('uint8array'), path);
}

function relationships(relsXml: string) {
    return [...relsXml.matchAll(/<Relationship\b([^>]*)\/>/g)].map((match) => ({
        target: /Target="([^"]*)"/.exec(match[1])?.[1],
        id: /Id="([^"]*)"/.exec(match[1])?.[1],
        type: /Type="([^"]*)"/.exec(match[1])?.[1],
    }));
}

/** Every relationship and plate thumbnail points at a part that is in the package. */
async function assertPackageReferencesResolve(archive: ExportedArchiveXml) {
    const rels = relationships(await archive.readRequiredText('_rels/.rels'));
    const ids = rels.map((rel) => rel.id);
    assert.equal(new Set(ids).size, ids.length, 'relationship ids must be unique');
    for (const rel of rels) {
        assert.ok(rel.target?.startsWith('/'), `${rel.target} should be an absolute part name`);
        assert.ok(archive.zip.file(rel.target!.slice(1)), `${rel.target} should be in the 3MF`);
    }
    for (const match of archive.modelSettingsXml.matchAll(
        /key="thumbnail_file" value="([^"]*)"/g
    )) {
        assert.ok(archive.zip.file(match[1]), `${match[1]} should be in the 3MF`);
    }
    return rels;
}

function silenceWarnings(t: TestContext) {
    const warn = t.mock.method(console, 'warn', () => {});
    return () => warn.mock.callCount();
}

test('3MF export embeds the source image losslessly and links its thumbnails', async () => {
    const image = sourceImage(240, 90);
    const archive = await exportArchive(layeredRoot(), { sourceImage: image });

    const source = await readPng(archive, SOURCE_IMAGE_PATH);
    assert.equal(source.width, 240);
    assert.equal(source.height, 90);
    assert.deepEqual(source.rgba, new Uint8Array(image.data), 'source.png must be lossless');

    for (const [path, size] of [
        [THUMBNAIL_PATH, THUMBNAIL_SIZE],
        [PLATE_THUMBNAIL_PATH, THUMBNAIL_SIZE],
        [PLATE_SMALL_THUMBNAIL_PATH, SMALL_THUMBNAIL_SIZE],
    ] as const) {
        const thumbnail = await readPng(archive, path);
        assert.equal(thumbnail.width, size, `${path} width`);
        assert.equal(thumbnail.height, size, `${path} height`);
        // The artwork fills the width, centred on transparency above and below.
        const middle = (size / 2) * size * 4 + (size / 2) * 4;
        assert.equal(thumbnail.rgba[middle + 3], 255, `${path} shows the artwork`);
        assert.equal(thumbnail.rgba[3], 0, `${path} pads with transparency`);
    }

    // Orca-family slicers copy every Metadata/*.png out on load and fail on a subfolder.
    for (const name of Object.keys(archive.zip.files).filter((file) => file.endsWith('.png'))) {
        assert.match(name, /^Metadata\/[^/]+\.png$/, `${name} should sit directly in Metadata/`);
    }

    const contentTypes = await archive.readRequiredText('[Content_Types].xml');
    assert.match(contentTypes, /<Default Extension="png" ContentType="image\/png"\/>/);

    const rels = await assertPackageReferencesResolve(archive);
    const byType = (type: string) => rels.filter((rel) => rel.type === type);
    assert.deepEqual(
        byType(OPC_THUMBNAIL).map((rel) => rel.target),
        [`/${THUMBNAIL_PATH}`],
        'exactly one OPC package thumbnail'
    );
    assert.deepEqual(
        byType('http://schemas.bambulab.com/package/2021/cover-thumbnail-middle').map(
            (rel) => rel.target
        ),
        [`/${PLATE_THUMBNAIL_PATH}`]
    );
    assert.deepEqual(
        byType('http://schemas.bambulab.com/package/2021/cover-thumbnail-small').map(
            (rel) => rel.target
        ),
        [`/${PLATE_SMALL_THUMBNAIL_PATH}`]
    );
    assert.ok(
        rels.some(
            (rel) =>
                rel.target === '/3D/3dmodel.model' &&
                rel.type === 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel'
        ),
        'the model relationship stays'
    );
    assert.match(
        archive.modelSettingsXml,
        /<plate>[\s\S]*<metadata key="thumbnail_file" value="Metadata\/plate_1\.png"\/>[\s\S]*<\/plate>/
    );
});

test('3MF export without a source image adds no images or thumbnail references', async () => {
    const archive = await exportArchive(layeredRoot());
    for (const path of IMAGE_PATHS) assert.equal(archive.zip.file(path), null, path);
    const rels = await assertPackageReferencesResolve(archive);
    assert.deepEqual(
        rels.map((rel) => rel.target),
        ['/3D/3dmodel.model', '/Metadata/model_settings.config']
    );
    assert.doesNotMatch(archive.modelSettingsXml, /thumbnail_file/);
});

test('3MF export reads the build image from the model root, twice, and null opts out', async () => {
    const root = layeredRoot();
    const image = sourceImage(32, 32);
    let reads = 0;
    const read: ReadSourceImage = () => {
        reads++;
        return image;
    };
    root.userData[KROMACUT_SOURCE_IMAGE] = read;

    const archive = await exportArchive(root);
    assert.equal(reads, 2, 'once for the thumbnails, once for the full image after the model');
    for (const path of IMAGE_PATHS) assert.ok(archive.zip.file(path), path);
    assert.deepEqual((await readPng(archive, SOURCE_IMAGE_PATH)).rgba, new Uint8Array(image.data));

    reads = 0;
    const optedOut = await exportArchive(root, { sourceImage: null });
    assert.equal(reads, 0);
    for (const path of IMAGE_PATHS) assert.equal(optedOut.zip.file(path), null, path);

    // An explicit image wins over the root's reader.
    const explicit = sourceImage(8, 4);
    const overridden = await exportArchive(root, { sourceImage: explicit });
    assert.equal(reads, 0);
    assert.equal((await readPng(overridden, SOURCE_IMAGE_PATH)).width, 8);
});

test('3MF export still succeeds when the source image cannot be read', async (t) => {
    const warnings = silenceWarnings(t);
    const failures: Array<[string, ReadSourceImage]> = [
        [
            'throws',
            () => {
                throw new Error('canvas lost');
            },
        ],
        ['returns null', () => null],
        ['returns the wrong size', () => ({ width: 4, height: 4, data: new Uint8Array(10) })],
    ];
    for (const [label, read] of failures) {
        const archive = await exportArchive(layeredRoot(), { sourceImage: read });
        for (const path of IMAGE_PATHS)
            assert.equal(archive.zip.file(path), null, `${label}: ${path}`);
        await assertPackageReferencesResolve(archive);
        assert.equal(parseMeshObjects(archive.modelXml).length, 3, `${label}: model intact`);
    }
    assert.equal(warnings(), 4, 'a throw and a bad image warn twice each; null is silent');
});

test('3MF export keeps its thumbnails valid when only the second read fails', async (t) => {
    silenceWarnings(t);
    let reads = 0;
    const image = sourceImage(16, 16);
    const archive = await exportArchive(layeredRoot(), {
        sourceImage: () => {
            reads++;
            if (reads > 1) throw new Error('canvas lost');
            return image;
        },
    });
    assert.equal(archive.zip.file(SOURCE_IMAGE_PATH), null);
    for (const path of [THUMBNAIL_PATH, PLATE_THUMBNAIL_PATH, PLATE_SMALL_THUMBNAIL_PATH]) {
        await readPng(archive, path);
    }
    await assertPackageReferencesResolve(archive);
});

test('3MF export with a source image keeps the model and settings files unchanged', async () => {
    const options: Export3MFOptions = {
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
        layerFilamentColors: ['#FFFFFF', '#111111', '#00A0E0'],
        swapLayers: [{ layer: 3, color: '#111111' }],
    };
    const blank = (text: string) =>
        text
            .replace(/p:UUID="[^"]*"/g, 'p:UUID=""')
            .replace(/key="CreationDate" value="[^"]*"/g, '');
    const plain = await exportArchive(layeredRoot(), options);
    const withImage = await exportArchive(layeredRoot(), {
        ...options,
        sourceImage: sourceImage(64, 48),
    });

    assert.equal(blank(withImage.modelXml), blank(plain.modelXml));
    assert.deepEqual(withImage.projectSettings, plain.projectSettings);
    for (const path of ['Metadata/custom_gcode_per_layer.xml', 'Metadata/kromacut.config']) {
        assert.equal(
            blank(await withImage.readRequiredText(path)),
            blank(await plain.readRequiredText(path)),
            path
        );
    }
    assert.equal(
        withImage.modelSettingsXml.replace(/ {2}<metadata key="thumbnail_file"[^\n]*\n/, ''),
        plain.modelSettingsXml
    );
    assert.deepEqual(
        Object.keys(withImage.zip.files).filter((name) => !name.endsWith('.png')),
        Object.keys(plain.zip.files)
    );
});

test('3MF export reports image progress after the model, ending at 100%', async () => {
    const progress: number[] = [];
    const zipFiles: Array<string | null | undefined> = [];
    await exportObjectTo3MFBlob(layeredRoot(), {
        // Large enough for the encoder to report part-way.
        sourceImage: sourceImage(1400, 1000),
        onProgress: (value) => progress.push(value),
        onZipProgress: ({ currentFile }) => zipFiles.push(currentFile),
    });
    for (let i = 1; i < progress.length; i++) {
        assert.ok(progress[i] >= progress[i - 1], `progress went back at sample ${i}`);
    }
    assert.equal(progress.at(-1), 1);
    assert.ok(zipFiles.includes(SOURCE_IMAGE_PATH));
    assert.equal(zipFiles.at(-1), null);
});

test('3MF export streams a large source image through the ZIP intact', async () => {
    const image = sourceImage(2100, 1300);
    const blob = await exportObjectTo3MFBlob(layeredRoot(), { sourceImage: image });
    const zip = await load3mfZip(blob, { checkCRC32: true });
    const decoded = decodePng(await zip.file(SOURCE_IMAGE_PATH)!.async('uint8array'));
    assert.equal(decoded.width, 2100);
    assert.equal(decoded.height, 1300);
    assert.deepEqual(decoded.rgba, new Uint8Array(image.data));
});
