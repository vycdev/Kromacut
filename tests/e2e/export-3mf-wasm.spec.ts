import { expect, test } from '@playwright/test';
import { build3DModel, downloadModelFile, read3mfModelXml } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { uploadRectsPng, type CanvasRect } from './helpers/testImages';
import { initAppStorage, setWasmEnabled } from './helpers/workspace';

test('@smoke a 3MF download uses WebAssembly unless it is turned off, with the same model', async ({
    page,
}) => {
    const wasmRequests: string[] = [];
    const warnings: string[] = [];
    page.on('request', (request) => {
        if (request.url().endsWith('.wasm')) wasmRequests.push(request.url());
    });
    page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
    });
    await initAppStorage(page, { e2eHook: true });
    await page.goto('/app');
    // Single pixels make a model with enough triangles for the kernel out of a small image.
    const colors = ['#101010', '#808080', '#f0f0f0'];
    const size = 128;
    const rects: CanvasRect[] = Array.from({ length: size * size }, (_, i) => [
        i % size,
        Math.floor(i / size),
        1,
        1,
        colors[((i * i * 7) % 1013) % 3],
    ]);
    await uploadRectsPng(page, 'pixels.png', size, size, rects);

    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
    const fetched = page.waitForEvent('requestfinished', (request) =>
        request.url().endsWith('.wasm')
    );
    const { triangleCount } = await build3DModel(page);
    expect(triangleCount).toBeGreaterThan(50_000);
    // The build gets the kernels ready; an export would not wait long for them.
    await fetched;
    const model = async () => {
        const { bytes } = await downloadModelFile(page, '3mf');
        const xml = await read3mfModelXml(bytes);
        return { size: bytes.length, xml: xml.replace(/ p:UUID="[^"]*"/g, '') };
    };
    const wasm = await model();
    await setWasmEnabled(page, false);
    const js = await model();
    expect(wasmRequests).toHaveLength(1);
    expect(warnings.filter((text) => text.includes('3MF export'))).toEqual([]);
    expect(wasm.xml === js.xml, 'same model').toBe(true);
    // Only the compression differs, far more than the random UUIDs could make it.
    expect(Math.abs(wasm.size / js.size - 1)).toBeGreaterThan(0.01);
});
