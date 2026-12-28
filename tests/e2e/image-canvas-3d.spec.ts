import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';
import { decodePng } from '../imageFixtures';
import { inspectMeshIntegrity } from '../meshDiagnostics';
import {
    buildHistoryCount,
    downloadModelFile,
    lastBuildRecord,
    parse3mfMeshXml,
    read3mfModelXml,
} from './helpers/model3d';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import {
    currentSize,
    nudgeAdjustment,
    testAssetPath,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';

/** Decodes of the imported file (`bitmaps`), and of images loaded by URL or edited (`images`). */
type Reads = { bitmaps: number; closes: number; images: number };
type Build = {
    status: string;
    meshCount: number;
    layerMetrics: Array<{ activePixelCount: number }>;
};
type Diagnostics = { lastBuild?: Build; buildHistory: Build[] };

async function prepare(page: Page, fallback = false) {
    await page.addInitScript(({ fallback, key }) => {
        localStorage.clear();
        localStorage.setItem(
            key,
            JSON.stringify({ schemaVersion: 2, filaments: [], paintMode: 'manual' })
        );
        localStorage.setItem(
            'kromacut:3d-print-settings',
            JSON.stringify({
                pixelSize: 0.2,
                layerHeight: 0.12,
                slicerFirstLayerHeight: 0.2,
                smoothMeshing: false,
            })
        );
        Object.assign(window, {
            __KROMACUT_E2E: { buildHistory: [] },
            canonicalReads: { bitmaps: 0, closes: 0, images: 0 },
        });
        const reads = (window as unknown as { canonicalReads: Reads }).canonicalReads;
        const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
        Object.defineProperty(HTMLImageElement.prototype, 'src', {
            ...src,
            set(value: string) {
                if (value.startsWith('blob:')) reads.images++;
                src.set!.call(this, value);
            },
        });
        if (fallback) {
            Object.defineProperty(window, 'createImageBitmap', { value: undefined });
        } else {
            const bitmap = window.createImageBitmap.bind(window);
            window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
                const image = await bitmap(...args);
                if (args[0] instanceof File) {
                    reads.bitmaps++;
                    const close = image.close.bind(image);
                    image.close = () => {
                        reads.closes++;
                        close();
                    };
                } else if (args[0] instanceof Blob) {
                    reads.images++;
                }
                return image;
            }) as typeof createImageBitmap;
        }
    }, { fallback, key: STORAGE_KEYS.autoPaint });
    await page.goto('/app');
}

const reads = (page: Page) =>
    page.evaluate(() => (window as unknown as { canonicalReads: Reads }).canonicalReads);

async function importFixture(page: Page, bits: number) {
    // Both halves are opaque, closely spaced Display P3 colors. The 8-bit RGB
    // values are (34,40,201) and (33,39,201); the 16-bit values are
    // (8716,10260,53230) and (8460,10004,53230). In Chromium, mixing bitmap
    // swatches with an <img> geometry decode assigns both halves to one layer.
    await page
        .getByTestId('image-file-input')
        .setInputFiles(testAssetPath(`close-colors-display-p3-${bits}.png`));
    await expect(currentSize(page)).toContainText('32 × 32');
    await expect(page.getByTestId('quantize-apply')).toBeEnabled();
}

async function build(page: Page) {
    const before = await buildHistoryCount(page);
    await expect(page.getByTestId('build-3d-model')).toBeEnabled();
    await page.getByTestId('build-3d-model').click();
    await expect
        .poll(() =>
            page.evaluate(
                () =>
                    (
                        window as unknown as { __KROMACUT_E2E: Diagnostics }
                    ).__KROMACUT_E2E.buildHistory.filter((entry) => entry.status === 'complete')
                        .length
            )
        )
        .toBeGreaterThan(before);
    // A built model replaces the empty-pane hint.
    await expect(page.getByTestId('empty-3d-hint')).toHaveCount(0);
    return (await lastBuildRecord<Build>(page))!;
}

async function expectLayers(page: Page) {
    const result = await build(page);
    expect(result.meshCount).toBe(2);
    expect(result.layerMetrics.map((layer) => layer.activePixelCount)).toEqual([1024, 512]);
}

/** The 3MF carries the build image losslessly, plus its thumbnails (#227). */
async function expectExportedImage(bytes: Buffer) {
    const zip = await JSZip.loadAsync(bytes);
    const png = async (path: string) => {
        const file = zip.file(path);
        expect(file, path).not.toBeNull();
        return decodePng(await file!.async('uint8array'), path);
    };
    const source = await png('Metadata/kromacut-source.png');
    expect([source.width, source.height]).toEqual([32, 32]);
    const colors = new Map<string, number>();
    for (let p = 0; p < source.rgba.length; p += 4) {
        const key = Array.from(source.rgba.subarray(p, p + 4)).join(',');
        colors.set(key, (colors.get(key) ?? 0) + 1);
    }
    // The two closely spaced halves stay apart, as they do in the model.
    expect([...colors.values()]).toEqual([512, 512]);
    for (const [path, size] of [
        ['Metadata/thumbnail.png', 512],
        ['Metadata/plate_1.png', 512],
        ['Metadata/plate_1_small.png', 128],
    ] as const) {
        const thumbnail = await png(path);
        expect([thumbnail.width, thumbnail.height], path).toEqual([size, size]);
    }
    const rels = await zip.file('_rels/.rels')!.async('string');
    expect(rels).toContain(
        'Target="/Metadata/thumbnail.png" Id="rel2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"'
    );
}

async function expectExportedLayers(page: Page) {
    const { bytes } = await downloadModelFile(page, '3mf');
    await expectExportedImage(bytes);
    const xml = await read3mfModelXml(bytes);
    const meshes = xml.match(/<mesh>[\s\S]*?<\/mesh>/g)!;
    expect(meshes).toHaveLength(2);
    for (const [index, mesh] of meshes.entries()) {
        const report = inspectMeshIntegrity(parse3mfMeshXml(mesh));
        expect(report.isValid, JSON.stringify(report)).toBe(true);
        expect(report.signedVolume).toBeCloseTo(
            (index === 0 ? 1024 : 512) * 0.2 * 0.2 * (index === 0 ? 0.2 : 0.12),
            4
        );
    }
}

test('@smoke a failed canvas read leaves a printable worker 3MF without dangling image references', async ({
    page,
}) => {
    await prepare(page);
    await importFixture(page, 8);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByRole('tab', { name: 'Manual', exact: true }).click();
    await expectLayers(page);
    // Fail only after the build, when the mesh worker requests the optional artwork.
    const warnings: string[] = [];
    page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
    });
    await page.evaluate(() => {
        const original = CanvasRenderingContext2D.prototype.getImageData;
        CanvasRenderingContext2D.prototype.getImageData = function (...args) {
            if (args[2] === 32 && args[3] === 32) throw new RangeError('canvas read failed');
            return original.apply(this, args);
        };
    });
    const { bytes } = await downloadModelFile(page, '3mf');
    expect(warnings.some((warning) => warning.includes('could not read canvas rows'))).toBe(true);
    const zip = await JSZip.loadAsync(bytes);
    expect(zip.file(/\.png$/)).toHaveLength(0);
    expect(await zip.file('_rels/.rels')!.async('string')).not.toContain('thumbnail');
    expect(await zip.file('Metadata/model_settings.config')!.async('string')).not.toContain(
        'thumbnail_file'
    );
    const meshes = (await read3mfModelXml(bytes)).match(/<mesh>[\s\S]*?<\/mesh>/g)!;
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes)
        expect(inspectMeshIntegrity(parse3mfMeshXml(mesh)).isValid).toBe(true);
});

for (const bits of [8, 16]) {
    for (const fallback of [false, true]) {
        test(`@smoke shared ${bits}-bit profiled pixels preserve manual 3D layers and exported regions (${fallback ? 'img fallback' : 'bitmap'})`, async ({
            page,
        }) => {
            await prepare(page, fallback);
            await importFixture(page, bits);
            const initialReads = fallback
                ? { bitmaps: 0, closes: 0, images: 1 }
                : { bitmaps: 1, closes: 1, images: 0 };
            expect(await reads(page)).toEqual(initialReads);
            await page.getByRole('button', { name: '3D model', exact: true }).click();
            await page.getByRole('tab', { name: 'Manual', exact: true }).click();
            await expectLayers(page);
            await expectExportedLayers(page);
            expect(await reads(page)).toEqual(initialReads);

            // Baking makes an ordinary sRGB history entry. Restoring the tagged
            // import must preserve the same palette and physical pixel regions.
            await page.getByRole('button', { name: '2D image', exact: true }).click();
            await nudgeAdjustment(page);
            await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
            await expect(page.getByTestId('quantize-apply')).toBeEnabled();
            await expect
                .poll(() => reads(page))
                .toEqual({ ...initialReads, images: initialReads.images + 1 });
            await page.getByRole('button', { name: '3D model', exact: true }).click();
            await expectLayers(page);
            await page.getByRole('button', { name: '2D image', exact: true }).click();
            await page.getByRole('button', { name: 'Undo', exact: true }).click();
            const undoReads = fallback
                ? { bitmaps: 0, closes: 0, images: 3 }
                : { bitmaps: 2, closes: 2, images: 1 };
            await expect.poll(() => reads(page)).toEqual(undoReads);
            await expect(page.getByTestId('quantize-apply')).toBeEnabled();
            await page.getByRole('button', { name: '3D model', exact: true }).click();
            await expectLayers(page);
            await expectExportedLayers(page);
            expect(await reads(page)).toEqual(undoReads);
            await page.getByRole('button', { name: '2D image', exact: true }).click();
            await page.getByRole('button', { name: 'Redo', exact: true }).click();
            const redoReads = { ...undoReads, images: undoReads.images + 1 };
            await expect.poll(() => reads(page)).toEqual(redoReads);
            await expect(page.getByTestId('quantize-apply')).toBeEnabled();
            await page.getByRole('button', { name: '3D model', exact: true }).click();
            await expectLayers(page);
            expect(await reads(page)).toEqual(redoReads);
        });
    }
}

test('@smoke Auto-paint analysis and Palette Proof read the shared profiled pixels', async ({
    page,
}) => {
    await prepare(page);
    await importFixture(page, 8);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByRole('tab', { name: 'Manual', exact: true }).click();
    const colors = await page
        .locator('[aria-label^="Color swatch: "]')
        .evaluateAll((elements) => elements.map((element) => element.getAttribute('title')!));
    expect(colors).toHaveLength(2);
    await page.getByRole('tab', { name: 'Auto-paint', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(TWO_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('build-3d-model')).toBeEnabled({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = page.getByRole('alertdialog');
    await preview.getByRole('button', { name: 'Result', exact: true }).click();
    const pixels = await preview
        .getByTestId('printable-detail-canvas')
        .evaluate((canvas: HTMLCanvasElement) => {
            const context = canvas.getContext('2d')!;
            return [8, 24].map(
                (x) =>
                    '#' +
                    Array.from(context.getImageData(x, 16, 1, 1).data)
                        .slice(0, 3)
                        .map((value) => value.toString(16).padStart(2, '0'))
                        .join('')
            );
        });
    expect(pixels.sort()).toEqual([...colors].sort());
    await preview.getByRole('button', { name: 'Close', exact: true }).first().click();
    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByRole('tab', { name: 'Palette Proof' }).click();
    const panel = dialog.getByTestId('palette-proof-panel');
    await panel.getByRole('button', { name: 'Choose from image', exact: true }).click();
    const image = panel.getByTestId('palette-proof-target-image');
    await expect.poll(() => image.evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBe(32);
    const box = (await image.boundingBox())!;
    await image.click({ position: { x: box.width / 4, y: box.height / 2 } });
    await image.click({ position: { x: (box.width * 3) / 4, y: box.height / 2 } });
    await expect(
        panel.getByTestId('palette-proof-selected-targets').locator('[data-selected-target-id]')
    ).toHaveCount(2);
    expect(await reads(page)).toEqual({ bitmaps: 1, closes: 1, images: 0 });
});
