import { expect, test } from '@playwright/test';
import type * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { flatPaintPrecisionFixture } from '../flatPaintPrecisionFixture';
import { createFlatPaintMesher } from '../../src/lib/flatPaintMeshing';
import { inspectMeshIntegrity } from '../meshDiagnostics';
import { build3DModel, lastBuildRecord } from './helpers/model3d';
import { uploadStripesPng } from './helpers/testImages';
import { initAppStorage, openAutoPaintTab } from './helpers/workspace';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';

test('@smoke face-up finishes precision-sensitive caps and recovers cleanly from a failed build', async ({
    page,
}) => {
    await initAppStorage(page, {
        clearStorage: false,
        storage: {
            'kromacut:3d-print-settings': {
                pixelSize: 0.04,
                layerHeight: 0.08,
                slicerFirstLayerHeight: 0.16,
                smoothMeshingStrength: 'medium',
            },
            [STORAGE_KEYS.autoPaint]: {
                filaments: [
                    { id: 'white', color: '#ffffff', td: 0.6 },
                    { id: 'black', color: '#000000', td: 0.016 },
                ],
                schemaVersion: 2,
                paintMode: 'autopaint',
                flatPaint: true,
                flatPaintFaceUp: true,
                omitAtRiskPixels: false,
                enhancedColorMatch: false,
                optimizerSeed: 27,
            },
        },
        e2eHook: true,
    });
    await page.goto('/app');
    const fixture = flatPaintPrecisionFixture();
    const png = await page.evaluate(
        ({ width, height, counts }) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d')!;
            const pixels = ctx.createImageData(width, height);
            counts.forEach((label, index) => {
                // Face-up maps image rows into Cartesian Y; retain the failing
                // boundary's absolute print coordinates after that transform.
                const offset =
                    ((height - 1 - Math.floor(index / width)) * width + (index % width)) * 4;
                pixels.data.fill(label === 1 ? 0 : 255, offset, offset + 3);
                pixels.data[offset + 3] = 255;
            });
            ctx.putImageData(pixels, 0, 0);
            return canvas.toDataURL().split(',')[1];
        },
        { ...fixture, counts: Array.from(fixture.counts) }
    );
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'flat-paint-precision.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await openAutoPaintTab(page);
    const build = async () => {
        await page.getByTestId('build-3d-model').click();
        await expect(async () => {
            const warning = page.getByRole('button', { name: 'Build anyway', exact: true });
            if (await warning.isVisible()) await warning.click();
            expect((await lastBuildRecord(page))?.status).toBeDefined();
        }).toPass();
    };
    await build();
    await expect
        .poll(async () =>
            ['complete', 'failed'].includes((await lastBuildRecord(page))?.status ?? '')
        )
        .toBe(true);
    expect(await lastBuildRecord(page)).toMatchObject({
        status: 'complete',
        cropWidth: fixture.width,
        cropHeight: fixture.height,
        settings: { flatPaintFaceUp: true, smoothMeshingStrength: 'medium' },
    });
    await expect(page.getByTestId('layer-preview-range')).toBeVisible();
    const surface = await page.evaluate(() => {
        const root = (window as unknown as { __KROMACUT_LAST_MESH: THREE.Group })
            .__KROMACUT_LAST_MESH;
        const meshes = root.children as THREE.Mesh[];
        const maxZ = Math.max(...meshes.map((mesh) => mesh.userData.topZ as number));
        const face = meshes.filter((mesh) => Math.abs(mesh.userData.topZ - maxZ) < 1e-6);
        let area = 0;
        for (const mesh of face) {
            const pos = mesh.geometry.getAttribute('position');
            const index = mesh.geometry.getIndex()!;
            for (let i = 0; i < index.count; i += 3) {
                const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
                if ([a, b, c].every((v) => Math.abs(pos.getZ(v) - maxZ) < 1e-6)) {
                    area +=
                        ((pos.getX(b) - pos.getX(a)) * (pos.getY(c) - pos.getY(a)) -
                            (pos.getY(b) - pos.getY(a)) * (pos.getX(c) - pos.getX(a))) /
                        2;
                }
            }
        }
        return {
            area,
            colors: face.map((mesh) =>
                (mesh.material as THREE.MeshStandardMaterial).color.getHexString()
            ),
            carrier: meshes.some(
                (mesh) => mesh.userData.kromacutExportGroup === 'flat-paint:carrier'
            ),
        };
    });
    expect(new Set(surface.colors).size).toBe(2);
    expect(surface.carrier).toBe(false);
    const options = { yieldIntervalMs: Infinity, onYield: async () => undefined };
    const meshMask = await createFlatPaintMesher(
        fixture.counts,
        fixture.width,
        fixture.height,
        fixture.pixelSize,
        'medium',
        options
    );
    const footprint = await meshMask(new Uint8Array(fixture.counts.length).fill(1), options);
    expect(surface.area).toBeCloseTo(inspectMeshIntegrity(footprint).signedVolume, 6);

    // Fail after one part has already been added, then retry unchanged settings.
    await page.evaluate(() => {
        const root = (window as unknown as { __KROMACUT_LAST_MESH: THREE.Group })
            .__KROMACUT_LAST_MESH;
        const prototype = Object.getPrototypeOf(
            (root.children[0] as THREE.Mesh).geometry
        ) as THREE.BufferGeometry;
        const original = prototype.setAttribute;
        let parts = 0;
        prototype.setAttribute = function (name, attribute) {
            if (name === 'position' && ++parts === 2) {
                prototype.setAttribute = original;
                throw new Error('Injected failure after the first Flat Paint part');
            }
            return original.call(this, name, attribute);
        };
        Object.assign(window, { __FLAT_PAINT_FAILED_ROOT: root });
    });
    await build();
    await expect(page.getByTestId('model-build-error')).toContainText('Injected failure');
    await expect(page.getByTestId('layer-preview-range')).toBeHidden();
    expect({
        status: (await lastBuildRecord(page))?.status,
        ...(await page.evaluate(() => ({
            parts: (window as unknown as { __FLAT_PAINT_FAILED_ROOT: THREE.Group })
                .__FLAT_PAINT_FAILED_ROOT.children.length,
            exportAvailable: !!(window as unknown as { __KROMACUT_LAST_MESH?: THREE.Group })
                .__KROMACUT_LAST_MESH,
        }))),
    }).toEqual({ status: 'failed', parts: 0, exportAvailable: false });
    await build();
    await expect(page.getByTestId('model-build-error')).toBeHidden();
    await expect(page.getByTestId('layer-preview-range')).toBeVisible();
    expect((await lastBuildRecord(page))?.status).toBe('complete');
});

test('@smoke enhanced matching preserves the artwork across both Flat Paint orientations', async ({
    page,
}) => {
    const { filaments } = JSON.parse(
        await readFile('tests/assets/filament-profiles/8_Colors_Calibrated_Frontlit.kfil', 'utf8')
    ) as { filaments: unknown[] };
    await initAppStorage(page, {
        clearStorage: false,
        storage: {
            'kromacut:3d-print-settings': {
                pixelSize: 0.4,
                layerHeight: 0.08,
                slicerFirstLayerHeight: 0.2,
                smoothMeshingStrength: 'none',
            },
            [STORAGE_KEYS.autoPaint]: {
                filaments,
                schemaVersion: 2,
                paintMode: 'autopaint',
                autoPaintMaxHeight: 1.6,
                enhancedColorMatch: true,
                preserveSeparation: true,
                separationMaxDeltaE: 15,
                failOnSeparationError: false,
                transitionOpacity: 0.8,
                optimizerSeed: 27,
                flatPaint: true,
                flatPaintFaceUp: false,
            },
        },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadStripesPng(page, 'eight-colors.png', 128, 128, [
        '#ffffff',
        '#000000',
        '#ff7eb4',
        '#f7d000',
        '#d83400',
        '#6300c5',
        '#00b8c4',
        '#04bb00',
    ]);
    await openAutoPaintTab(page);
    await expect(page.getByTestId('autopaint-enhanced-color-match')).toHaveAttribute(
        'data-state',
        'checked'
    );
    await expect(page.getByTestId('autopaint-preserve-separation')).toHaveAttribute(
        'data-state',
        'checked'
    );
    let previousColors: string[] | undefined;
    for (const faceUp of [false, true]) {
        if (faceUp) await page.getByTestId('autopaint-flat-paint-face-up').click();
        await build3DModel(page);
        const surface = await page.evaluate((faceUp) => {
            const meshes = (window as unknown as { __KROMACUT_LAST_MESH: THREE.Group })
                .__KROMACUT_LAST_MESH.children as THREE.Mesh[];
            const top = Math.max(...meshes.map((mesh) => Number(mesh.userData.topZ)));
            const face = meshes.filter((mesh) =>
                faceUp
                    ? Math.abs(mesh.userData.topZ - top) < 1e-6
                    : Math.abs(mesh.userData.baseZ - 0.2) < 1e-6 &&
                      Math.abs(mesh.userData.topZ - 0.28) < 1e-6
            );
            return {
                colors: face
                    .map((mesh) =>
                        (mesh.material as THREE.MeshStandardMaterial).color.getHexString()
                    )
                    .sort(),
                visible: face.every((mesh) => mesh.visible),
                carrier: meshes.some(
                    (mesh) => mesh.userData.kromacutExportGroup === 'flat-paint:carrier'
                ),
            };
        }, faceUp);
        expect(surface.visible).toBe(true);
        expect(surface.carrier).toBe(!faceUp);
        expect(new Set(surface.colors).size).toBe(8);
        if (previousColors) expect(surface.colors).toEqual(previousColors);
        previousColors = surface.colors;
    }
    await page.screenshot({ path: test.info().outputPath('enhanced-face-up.png') });
});
