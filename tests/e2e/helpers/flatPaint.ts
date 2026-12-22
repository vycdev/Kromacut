import { expect, test, type Page } from '@playwright/test';
import type * as THREE from 'three';
import { build3DModel, downloadModelFile, read3mfModelXml, setSwitchState } from './model3d';
import {
    collectPageErrors,
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
    TWO_COLOR_PROFILE_PATH,
} from './workspace';

declare global {
    interface Window {
        __FLAT_PAINT_TEST_EXPORT?: string;
    }
}

async function geometryState(page: Page) {
    return page.evaluate(() => {
        const root = (window as unknown as { __KROMACUT_LAST_MESH: THREE.Group })
            .__KROMACUT_LAST_MESH;
        const meshes = root.children as THREE.Mesh[];
        const visible = meshes.filter((mesh) => mesh.visible);
        const zs = visible.flatMap((mesh) => {
            const pos = mesh.geometry.getAttribute('position');
            return Array.from({ length: pos.count }, (_, i) => pos.getZ(i));
        });
        return {
            min: zs.length ? Math.min(...zs) : null,
            max: zs.length ? Math.max(...zs) : null,
            visible: visible.length,
            exportUnchanged:
                JSON.stringify(
                    meshes.map((mesh) =>
                        Array.from(mesh.geometry.userData.kromacutExportGeometry.positions)
                    )
                ) === window.__FLAT_PAINT_TEST_EXPORT,
        };
    });
}

async function exportMeshes(page: Page) {
    const xml = await read3mfModelXml((await downloadModelFile(page, '3mf')).bytes);
    return xml.match(/<mesh>[\s\S]*?<\/mesh>/g);
}

/**
 * Builds a Flat Paint model face down and face up with one smoothing strength, and checks its
 * faces, layer cuts and export. Each strength has its own spec file, because CI splits the @smoke
 * suite by file.
 */
export async function checkFlatPaintLayerCuts(page: Page, strength: 'None' | 'Medium') {
    const errors = collectPageErrors(page);
    await initAppStorage(page, {
        clearStorage: false,
        storage: {
            'kromacut:3d-print-settings': {
                pixelSize: 0.4,
                layerHeight: 0.08,
                slicerFirstLayerHeight: 0.16,
                smoothMeshingStrength: 'none',
            },
        },
        e2eHook: true,
    });
    await page.goto('/app');
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 32;
        const ctx = canvas.getContext('2d')!;
        // Dense diagonal contacts used to expand independently for each color.
        // Bands also exercise long merged backing slabs and intermediate colors.
        for (let y = 0; y < 32; y++)
            for (let x = 0; x < 48; x++) {
                const v = y < 16 ? ((x + y) % 2 ? 255 : 0) : Math.round((x * 255) / 47);
                ctx.fillStyle = `rgb(${v},${v},${v})`;
                ctx.fillRect(x, y, 1, 1);
            }
        return canvas.toDataURL().split(',')[1];
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'flat-preview.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH);
    await page.getByTestId('autopaint-flat-paint').click();
    // Smoothing is stored as None. Another strength is chosen after a build without it, so that
    // changing the strength of a finished model stays covered.
    if (strength !== 'None') await build3DModel(page);
    await page.getByTestId('print-smooth-meshing').click();
    await page.getByRole('option', { name: strength, exact: true }).click();
    for (const faceUp of [false, true]) {
        await setSwitchState(page, 'autopaint-flat-paint-face-up', faceUp);
        await page.waitForTimeout(600);
        await build3DModel(page);
        const info = await page.evaluate(() => {
            const root = (window as unknown as { __KROMACUT_LAST_MESH: THREE.Group })
                .__KROMACUT_LAST_MESH;
            const meshes = root.children as THREE.Mesh[];
            window.__FLAT_PAINT_TEST_EXPORT = JSON.stringify(
                meshes.map((mesh) =>
                    Array.from(mesh.geometry.userData.kromacutExportGeometry.positions)
                )
            );
            return {
                top: Math.max(...meshes.map((mesh) => Number(mesh.userData.topZ))),
                parts: meshes.length,
            };
        });
        const range = page.getByTestId('layer-preview-range');
        const low = range.getByRole('slider').nth(0);
        const high = range.getByRole('slider').nth(1);
        const layers = Number(await high.getAttribute('aria-valuemax'));
        expect(layers).toBe(Math.round((info.top - 0.16) / 0.08) + 1);
        expect(info.parts).toBeGreaterThan(layers);
        await expect(
            page.getByText(new RegExp(`^[\\d.]+ × .* mm \\(${layers} physical layers\\)$`))
        ).toBeVisible();
        // Inspect the actual flat surface: total top-cap area must equal
        // the image footprint. Overlapping black/white masks exceeded it.
        const face = await page.evaluate(
            ({ faceUp, top }) => {
                const root = (window as unknown as { __KROMACUT_LAST_MESH: THREE.Group })
                    .__KROMACUT_LAST_MESH;
                const plane = faceUp ? top : 0.16;
                let area = 0;
                const colors = new Set<string>();
                for (const mesh of root.children as THREE.Mesh[]) {
                    if (mesh.userData.kromacutExportGroup === 'flat-paint:carrier') continue;
                    const p = mesh.geometry.getAttribute('position');
                    const ids = mesh.geometry.index!;
                    for (let i = 0; i < ids.count; i += 3) {
                        const a = ids.getX(i),
                            b = ids.getX(i + 1),
                            c = ids.getX(i + 2);
                        if (![a, b, c].every((id) => Math.abs(p.getZ(id) - plane) < 1e-6)) continue;
                        const signedArea =
                            ((p.getX(b) - p.getX(a)) * (p.getY(c) - p.getY(a)) -
                                (p.getY(b) - p.getY(a)) * (p.getX(c) - p.getX(a))) /
                            2;
                        if ((faceUp && signedArea > 0) || (!faceUp && signedArea < 0)) {
                            area += Math.abs(signedArea);
                            colors.add(
                                (mesh.material as THREE.MeshStandardMaterial).color.getHexString()
                            );
                            if (!mesh.visible)
                                throw new Error('Artwork face is hidden after building');
                        }
                    }
                }
                return { area, colors: colors.size };
            },
            { faceUp, top: info.top }
        );
        if (strength === 'None') expect(face.area).toBeCloseTo(48 * 32 * 0.4 * 0.4, 4);
        expect(face.colors).toBeGreaterThan(2);
        const fullExport = await exportMeshes(page);
        await high.focus();
        for (let layer = layers - 1; layer >= 1; layer--) {
            await high.press('ArrowLeft');
            await expect(high).toHaveAttribute('aria-valuenow', String(layer));
            await expect
                .poll(async () => (await geometryState(page)).max)
                .toBeCloseTo(0.16 + (layer - 1) * 0.08, 6);
            expect((await geometryState(page)).exportUnchanged).toBe(true);
        }
        await high.press('ArrowLeft');
        await expect.poll(async () => (await geometryState(page)).visible).toBe(0);
        expect(await exportMeshes(page)).toEqual(fullExport);
        await high.focus();
        await high.press('End');
        await low.focus();
        await low.press('ArrowRight');
        await expect.poll(async () => (await geometryState(page)).min).toBeCloseTo(0.16, 6);
        await page.getByTestId('preview-render-mode-trigger').click();
        await page.getByTestId('preview-render-mode-wireframe').locator('..').click();
        await low.press('ArrowRight');
        await expect.poll(async () => (await geometryState(page)).min).toBeCloseTo(0.24, 6);
        await low.press('Home');
        await page.getByTestId('preview-render-mode-trigger').click();
        await page.getByTestId('preview-render-mode-shaded').locator('..').click();
        await expect.poll(async () => (await geometryState(page)).min).toBeCloseTo(0, 6);
        if (faceUp && strength === 'None') {
            // Face-up colors occupy the last physical layer. Cutting it off
            // can expose dark backing. Build must restore the artwork even
            // when all input settings are unchanged, rather than keep that cut.
            await high.press('ArrowLeft');
            const previousMeshId = await page.evaluate(
                () =>
                    (window as unknown as { __KROMACUT_LAST_MESH: THREE.Group })
                        .__KROMACUT_LAST_MESH.children[0].uuid
            );
            await build3DModel(page);
            await expect(high).toHaveAttribute('aria-valuenow', String(layers));
            await expect.poll(async () => (await geometryState(page)).max).toBeCloseTo(info.top, 6);
            expect(
                await page.evaluate(
                    () =>
                        (window as unknown as { __KROMACUT_LAST_MESH: THREE.Group })
                            .__KROMACUT_LAST_MESH.children[0].uuid
                )
            ).not.toBe(previousMeshId);
        }
        await page.screenshot({
            path: test.info().outputPath(`flat-${strength}-${faceUp ? 'up' : 'down'}.png`),
        });
    }
    expect(errors).toEqual([]);
}
