import { expect, test, type Page } from '@playwright/test';
import {
    build3DModel,
    chooseDetail,
    downloadModelFile,
    expectValidBinaryStl,
    read3mfModelXml,
    setSwitchState,
} from './helpers/model3d';
import { uploadStripesPng } from './helpers/testImages';
import {
    collectPageErrors,
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';

type Build = {
    status: string;
    triangleCount: number;
    dimensions: { width: number; height: number; depth: number };
    settings: { heightDithering: boolean; enhancedColorMatch: boolean };
    layerMetrics: Array<{ activePixelCount: number }>;
};

async function rebuild(page: Page, enabled: boolean) {
    await chooseDetail(page, enabled ? 'Dithering' : 'Closest colors');
    const build = await build3DModel<Build>(page);
    expect(build.status).toBe('complete');
    expect(build.settings).toMatchObject({ heightDithering: enabled, enhancedColorMatch: true });
    return build;
}

async function geometry(page: Page) {
    const { bytes: stl } = await downloadModelFile(page, 'stl');
    expectValidBinaryStl(stl);
    const { bytes: threeMf } = await downloadModelFile(page, '3mf');
    const model = await read3mfModelXml(threeMf);
    return {
        stl: stl.subarray(80),
        meshes: model.match(/<mesh>[\s\S]*?<\/mesh>/g),
        materials: model.match(/<basematerials\b[\s\S]*?<\/basematerials>/g),
    };
}

for (const smooth of [false, true]) {
    test(`@smoke height dithering changes rebuilt preview and STL/3MF with ${smooth ? 'smooth' : 'greedy'} meshing`, async ({
        page,
    }) => {
        const errors = collectPageErrors(page);
        await initAppStorage(page, {
            storage: {
                [STORAGE_KEYS.autoPaint]: {
                    schemaVersion: 2,
                    filaments: [],
                    paintMode: 'manual',
                    enhancedColorMatch: true,
                    heightDithering: false,
                    preserveSeparation: false,
                    ditherLineWidth: 0.2,
                    optimizerAlgorithm: 'fast',
                    optimizerSeed: 42,
                },
                'kromacut:3d-print-settings': {
                    pixelSize: 0.2,
                    layerHeight: 0.08,
                    slicerFirstLayerHeight: 0.16,
                    smoothMeshing: smooth,
                },
            },
            e2eHook: true,
        });
        await page.goto('/app');
        await expect(page.getByTestId('image-file-input')).toBeAttached();
        await uploadStripesPng(
            page,
            'height-dithering.png',
            128,
            96,
            [0, 32, 64, 96, 128, 160, 192, 224].map((v) => `rgb(${v},${v},${v})`)
        );
        await openAutoPaintTab(page);
        await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH);
        await setSwitchState(page, 'autopaint-enhanced-color-match', true);
        // Let the debounced profile calculation begin before waiting for its idle state.
        await page.waitForTimeout(500);
        await expect(page.getByTestId('build-3d-model')).toBeEnabled();
        const plain = await rebuild(page, false);
        const plainGeometry = await geometry(page);
        expect(plainGeometry.meshes?.length).toBeGreaterThan(0);
        expect(plainGeometry.materials?.length).toBeGreaterThan(0);
        const dithered = await rebuild(page, true);
        const ditheredGeometry = await geometry(page);
        expect(dithered.triangleCount).toBeGreaterThan(plain.triangleCount);
        expect(dithered.layerMetrics.map((l) => l.activePixelCount)).not.toEqual(
            plain.layerMetrics.map((l) => l.activePixelCount)
        );
        expect(ditheredGeometry.stl.equals(plainGeometry.stl)).toBe(false);
        expect(ditheredGeometry.meshes).not.toEqual(plainGeometry.meshes);
        expect(ditheredGeometry.materials).toEqual(plainGeometry.materials);
        expect(dithered.dimensions).toEqual(plain.dimensions);
        await rebuild(page, false);
        await rebuild(page, true);
        expect((await geometry(page)).stl).toEqual(ditheredGeometry.stl);
        const width = page.getByTestId('print-effective-line-width');
        await width.fill('0.4');
        await width.blur();
        const wider = await rebuild(page, true);
        expect(wider.triangleCount).toBeLessThan(dithered.triangleCount);
        expect(wider.triangleCount).toBeGreaterThan(plain.triangleCount);
        const widerGeometry = await geometry(page);
        expect(widerGeometry.stl.equals(ditheredGeometry.stl)).toBe(false);
        expect(widerGeometry.meshes).not.toEqual(ditheredGeometry.meshes);
        await rebuild(page, false);
        const restored = await geometry(page);
        expect(restored.stl).toEqual(plainGeometry.stl);
        expect(restored.meshes).toEqual(plainGeometry.meshes);
        expect(errors).toEqual([]);
    });
}
