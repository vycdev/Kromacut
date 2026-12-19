import { expect, test, type Page } from '@playwright/test';
import type * as THREE from 'three';
import { build3DModel, downloadModelFile, read3mfModelXml } from './helpers/model3d';
import { uploadRectsPng } from './helpers/testImages';
import {
    collectPageErrors,
    filamentProfilePath,
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
} from './helpers/workspace';

type E2EWindow = Window & {
    __KROMACUT_LAST_MESH: THREE.Group;
};

async function build(page: Page) {
    const built = await build3DModel<{ settings?: { regionStacks?: boolean } }>(page);
    const meshInfo = await page.evaluate(() => {
        const root = (window as unknown as E2EWindow).__KROMACUT_LAST_MESH;
        const meshes = root.children as THREE.Mesh[];
        return {
            stlUnavailable: root.userData.kromacutStlUnavailable,
            parts: meshes.map((mesh) => ({
                group: String(mesh.userData.kromacutExportGroup),
                kind: mesh.userData.kromacutPartName as string,
                baseZ: Number(mesh.userData.baseZ),
                topZ: Number(mesh.userData.topZ),
            })),
        };
    });
    return { regionStacks: built.settings?.regionStacks, ...meshInfo };
}

/** Mesh objects in the exported 3MF, with edges not shared by exactly two triangles. */
async function exportObjects(page: Page) {
    const xml = await read3mfModelXml((await downloadModelFile(page, '3mf')).bytes);
    return Array.from(xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g))
        .filter((match) => match[2].includes('<mesh>'))
        .map((match) => {
            const edges = new Map<string, number>();
            for (const t of match[2].matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" \/>/g)) {
                const [a, b, c] = [Number(t[1]), Number(t[2]), Number(t[3])];
                for (const [p, q] of [
                    [a, b],
                    [b, c],
                    [c, a],
                ]) {
                    const key = p < q ? `${p}|${q}` : `${q}|${p}`;
                    edges.set(key, (edges.get(key) ?? 0) + 1);
                }
            }
            return {
                name: /name="([^"]*)"/.exec(match[1])?.[1] ?? '',
                badEdges: [...edges.values()].filter((count) => count !== 2).length,
            };
        });
}

test('@smoke per-region stacks build relief and Flat Paint models with one 3MF object per filament', async ({
    page,
}) => {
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
    // Saturated blocks that no single shared filament order serves well.
    const colors = ['#D83400', '#6300C5', '#F7D000', '#00B8C4', '#F4F4F4', '#1A1A1A'];
    await uploadRectsPng(
        page,
        'region-stacks.png',
        36,
        24,
        colors.map((color, i) => [(i % 3) * 12, Math.floor(i / 3) * 12, 12, 12, color] as const)
    );
    await openAutoPaintTab(page);
    await importFilamentProfile(page, filamentProfilePath('8_Colors.kapp'));

    await page.getByTestId('autopaint-region-stacks').click();
    await expect(page.getByTestId('autopaint-region-stacks-max-filaments')).toHaveValue('4');
    await page.waitForTimeout(600);

    // Relief: every column stays on the plate and ends at its own stack's height.
    const relief = await build(page);
    expect(relief.regionStacks).toBe(true);
    expect(relief.stlUnavailable).toBe(true);
    expect(relief.parts.length).toBeGreaterThan(0);
    expect(relief.parts.every((part) => part.group.startsWith('region-stacks:filament:'))).toBe(
        true
    );
    expect(Math.min(...relief.parts.map((part) => part.baseZ))).toBe(0);
    await expect(page.getByText('Per-region stacks multi-material print')).toBeVisible();
    const range = page.getByTestId('layer-preview-range');
    const layers = Number(await range.getByRole('slider').nth(1).getAttribute('aria-valuemax'));
    const top = Math.max(...relief.parts.map((part) => part.topZ));
    expect(layers).toBe(Math.round((top - 0.16) / 0.08) + 1);
    await expect(
        page.getByText(new RegExp(`^[\\d.]+ × .* mm \\(${layers} physical layers\\)$`))
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('region-stacks-relief.png') });
    const reliefObjects = await exportObjects(page);
    expect(reliefObjects.length).toBe(new Set(relief.parts.map((part) => part.group)).size);
    for (const object of reliefObjects) expect(object.badEdges, object.name).toBe(0);

    // Flat Paint: the same stacks padded with foundation into one uniform slab.
    await page.getByTestId('autopaint-flat-paint').click();
    await page.waitForTimeout(600);
    const flat = await build(page);
    expect(flat.regionStacks).toBe(true);
    expect(flat.parts.some((part) => part.group === 'flat-paint:carrier')).toBe(true);
    const slabTop = Math.max(...flat.parts.map((part) => part.topZ));
    const footprint = flat.parts.filter((part) => part.group !== 'flat-paint:carrier');
    expect(footprint.every((part) => part.group.startsWith('flat-paint:filament:'))).toBe(true);
    expect(footprint.some((part) => Math.abs(part.topZ - slabTop) < 1e-9)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('region-stacks-flat.png') });
    const flatObjects = await exportObjects(page);
    expect(flatObjects.length).toBe(new Set(flat.parts.map((part) => part.group)).size);
    for (const object of flatObjects) expect(object.badEdges, object.name).toBe(0);

    // Multi-head routes through the shared sequence, so enabling it turns
    // per-region stacks off; the choice survives a reload.
    await page.getByTestId('autopaint-multi-head-mode').click();
    await expect(page.getByTestId('autopaint-region-stacks')).toHaveAttribute(
        'data-state',
        'unchecked'
    );
    await page.getByTestId('autopaint-region-stacks').click();
    await expect(page.getByTestId('autopaint-multi-head-mode')).toHaveAttribute(
        'data-state',
        'unchecked'
    );
    await page.waitForTimeout(600);
    await page.reload();
    await openAutoPaintTab(page);
    await expect(page.getByTestId('autopaint-region-stacks')).toHaveAttribute(
        'data-state',
        'checked'
    );
    expect(errors).toEqual([]);
});
