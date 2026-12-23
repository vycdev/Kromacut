import { expect, type Download, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

interface E2EBuildRecord {
    status: string;
    triangleCount?: number;
    meshCount?: number;
    cropWidth?: number;
    cropHeight?: number;
    dimensions?: { width: number; height: number; depth: number };
    settings?: Record<string, unknown>;
    layerMetrics?: Array<{ activePixelCount: number }>;
}

interface E2EHookState<Build = E2EBuildRecord> {
    buildHistory: Build[];
    lastBuild?: Build;
}

export function buildHistoryCount(page: Page): Promise<number> {
    return page.evaluate(
        () =>
            (window as unknown as { __KROMACUT_E2E?: E2EHookState }).__KROMACUT_E2E?.buildHistory
                ?.length ?? 0
    );
}

export function lastBuildRecord<Build = E2EBuildRecord>(page: Page): Promise<Build | undefined> {
    return page.evaluate(
        () =>
            (window as unknown as { __KROMACUT_E2E?: E2EHookState<Build> }).__KROMACUT_E2E
                ?.lastBuild
    );
}

export async function waitForBuildAfter(
    page: Page,
    previousCount: number,
    options?: { timeout?: number }
): Promise<void> {
    await expect.poll(() => buildHistoryCount(page), options).toBeGreaterThan(previousCount);
}

/** Clicks Build 3D model, waits for a new entry in `__KROMACUT_E2E.buildHistory`, and returns `lastBuild`. */
export async function build3DModel<Build = E2EBuildRecord>(
    page: Page,
    options?: { timeout?: number }
): Promise<Build> {
    const previous = await buildHistoryCount(page);
    await expect(page.getByTestId('build-3d-model')).toBeEnabled();
    await page.getByTestId('build-3d-model').click();
    await waitForBuildAfter(page, previous, options);
    return (await lastBuildRecord<Build>(page))!;
}

/** Opens the download menu if needed, triggers an STL or 3MF download, and returns its bytes. */
export async function downloadModelFile(
    page: Page,
    format: 'stl' | '3mf'
): Promise<{ download: Download; bytes: Buffer }> {
    const item = page.getByTestId(`download-${format}`);
    if (!(await item.isVisible())) await page.getByTestId('download-3d-model').click();
    await expect(item).toBeVisible();
    const pending = page.waitForEvent('download');
    await item.click();
    const download = await pending;
    const bytes = await readFile((await download.path())!);
    return { download, bytes };
}

export async function read3mfModelXml(bytes: Buffer | Uint8Array): Promise<string> {
    const zip = await JSZip.loadAsync(bytes);
    return zip.file('3D/3dmodel.model')!.async('string');
}

/** The slicer settings a 3MF carries. */
export async function read3mfProjectSettings(
    bytes: Buffer | Uint8Array
): Promise<Record<string, unknown>> {
    const zip = await JSZip.loadAsync(bytes);
    return JSON.parse(await zip.file('Metadata/project_settings.config')!.async('string'));
}

export function parse3mfMeshXml(meshXml: string): { positions: Float32Array; indices: number[] } {
    const positions = Float32Array.from(
        [...meshXml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\s*\/>/g)].flatMap(
            (vertex) => vertex.slice(1).map(Number)
        )
    );
    const indices = [
        ...meshXml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"[^>]*\/>/g),
    ].flatMap((triangle) => triangle.slice(1).map(Number));
    return { positions, indices };
}

/** Verifies a binary STL header and byte length, returning its triangle count. */
export function expectValidBinaryStl(bytes: Buffer): number {
    const triangles = bytes.readUInt32LE(80);
    expect(triangles).toBeGreaterThan(0);
    expect(bytes.byteLength).toBe(84 + triangles * 50);
    return triangles;
}

export type DetailChoice = 'Keep shading' | 'Closest colors' | 'Dithering' | 'Color separation';

/** The Detail list under Enhanced color matching. */
export function detailPicker(page: Page) {
    return page.getByRole('combobox', { name: 'Detail', exact: true });
}

export async function chooseDetail(page: Page, choice: DetailChoice) {
    await detailPicker(page).click();
    await page.getByRole('option', { name: choice, exact: true }).click();
}

/** Toggles a Radix switch (`data-state="checked"|"unchecked"`) to `enabled`. */
export async function setSwitchState(page: Page, testId: string, enabled: boolean): Promise<void> {
    const control = page.getByTestId(testId);
    await expect(control).toBeEnabled();
    if (((await control.getAttribute('data-state')) === 'checked') !== enabled) {
        await control.click();
    }
    await expect(control).toHaveAttribute('data-state', enabled ? 'checked' : 'unchecked');
}
