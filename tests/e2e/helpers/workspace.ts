import { expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

export const testAssetPath = (relativePath: string) =>
    fileURLToPath(new URL(`../../assets/${relativePath}`, import.meta.url));

export const filamentProfilePath = (name: string) => testAssetPath(`filament-profiles/${name}`);

export const TWO_COLOR_PROFILE_PATH = filamentProfilePath('2_Colors.kapp');
export const FOUR_COLOR_PROFILE_PATH = filamentProfilePath('4_Colors.kapp');

interface AppInitOptions {
    /** Clear localStorage before writing `storage`. Defaults to `true`. */
    clearStorage?: boolean;
    /** Clear and seed storage only once per tab session so reloads keep changes. */
    onceKey?: string;
    /** localStorage entries to seed; non-string values are JSON-stringified. */
    storage?: Record<string, unknown>;
    /** Install `window.__KROMACUT_E2E = { buildHistory: [] }` on every document load. */
    e2eHook?: boolean;
}

/** Seeds localStorage (optionally once per tab session) and/or the E2E build hook before load. */
export async function initAppStorage(page: Page, options: AppInitOptions = {}): Promise<void> {
    const { clearStorage = true, onceKey, storage = {}, e2eHook = false } = options;
    const entries = Object.entries(storage).map(([key, value]) => [
        key,
        typeof value === 'string' ? value : JSON.stringify(value),
    ]);
    await page.addInitScript(
        ({ clearStorage, onceKey, entries, e2eHook }) => {
            if (e2eHook) {
                Object.assign(window, { __KROMACUT_E2E: { buildHistory: [] } });
            }
            if (onceKey && sessionStorage.getItem(onceKey)) return;
            if (clearStorage) localStorage.clear();
            for (const [key, value] of entries) localStorage.setItem(key, value);
            if (onceKey) sessionStorage.setItem(onceKey, '1');
        },
        { clearStorage, onceKey, entries, e2eHook }
    );
}

/** Collects `pageerror` messages on `page` into the returned array. */
export function collectPageErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    return errors;
}

/** The image's size in the Resize image card, without the size after a pending resize. */
export const currentSize = (page: Page) => page.getByTestId('image-resize-current');

/** Enabled whenever the 2D image tools are: no import, crop or other edit is running. */
export const imageToolsApply = (page: Page) => page.getByTestId('quantize-apply');

// Resize image can show the same dimensions, even while the canvas caption is hidden.
export const canvasSize = (page: Page, text: string | RegExp = /^\d+ × \d+ px$/) =>
    page.getByTestId('canvas-size').getByText(text, { exact: true });

/**
 * Where a `width`×`height` image sits in the 2D preview when it is fitted: its corner relative to
 * the preview, and the screen pixels per image pixel. Desktop sizes only.
 */
export async function fittedImage(page: Page, width: number, height: number) {
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    // The space kept for the toolbar and the zoom bar (`fitInsets` in CanvasPreview).
    const scale = Math.min((box.width - 2 * 24) / width, (box.height - 2 * 68) / height);
    return {
        box,
        scale,
        left: (box.width - width * scale) / 2,
        top: (box.height - height * scale) / 2,
    };
}

export const resizeApply = (page: Page) => page.getByTestId('image-resize-apply');

/** Sets Resize image to 50%. Every image starts at 100%, where Apply is disabled. */
export async function scaleToHalf(page: Page): Promise<void> {
    const slider = page.getByRole('slider', { name: 'Resize percentage', exact: true });
    await slider.focus();
    for (let i = 0; i < 5; i++) await slider.press('PageDown');
    await expect(slider).toHaveAttribute('aria-valuenow', '50');
}

export async function resizeToHalf(page: Page): Promise<void> {
    await scaleToHalf(page);
    await resizeApply(page).click();
}

export const undoButton = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
export const redoButton = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true });

/** Every swatch's color and pixel count, sorted, which pins the image's color histogram. */
export const swatchTitles = (page: Page) =>
    page
        .locator('button[title*="alpha:"][title*="count:"]')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('title')).sort());

/** Switches the workspace to 3D and selects the Auto-paint tab. */
export async function openAutoPaintTab(page: Page): Promise<void> {
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByRole('tab', { name: 'Auto-paint', exact: true }).click();
}

/** Types a height or size into Print settings and leaves the field, which applies it. */
export async function setPrintSetting(page: Page, testId: string, value: string) {
    await page.getByTestId(testId).fill(value);
    await page.getByTestId(testId).press('Tab');
}

/** Imports a filament profile into Auto-paint and waits for the import confirmation. */
export async function importFilamentProfile(
    page: Page,
    filePath: string,
    options?: { timeout?: number }
): Promise<void> {
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(filePath);
    await expect(page.getByText(/1 imported|1 overwritten/)).toBeVisible(options);
}

/** Chooses an action of the ⋯ menu beside the Auto-paint profile. */
export async function chooseProfileAction(page: Page, name: string): Promise<void> {
    await page.getByTestId('autopaint-profile-menu').click();
    await page.getByRole('menuitem', { name, exact: true }).click();
}

interface EncodedDigestsWindow {
    encodedDigests: Promise<string>[];
}

/** Records SHA-256 digests of every canvas of the given size passed to `toBlob`. */
export async function installEncodedCanvasDigests(
    page: Page,
    width: number,
    height: number
): Promise<void> {
    await page.addInitScript(
        ({ width, height }) => {
            localStorage.clear();
            const state = window as unknown as EncodedDigestsWindow;
            state.encodedDigests = [];
            const toBlob = HTMLCanvasElement.prototype.toBlob;
            HTMLCanvasElement.prototype.toBlob = function (...args: Parameters<typeof toBlob>) {
                if (this.width === width && this.height === height) {
                    const { data } = this.getContext('2d')!.getImageData(0, 0, width, height);
                    state.encodedDigests.push(
                        crypto.subtle
                            .digest('SHA-256', data)
                            .then((digest) =>
                                [...new Uint8Array(digest)]
                                    .map((byte) => byte.toString(16).padStart(2, '0'))
                                    .join('')
                            )
                    );
                }
                return toBlob.apply(this, args);
            };
        },
        { width, height }
    );
}

/** SHA-256 of the RGBA pixels of every matching canvas encoded so far, oldest first. */
export const encodedCanvasDigests = (page: Page) =>
    page.evaluate(() => Promise.all((window as unknown as EncodedDigestsWindow).encodedDigests));

/** Turns WebAssembly, which is on by default, off or back on in Settings. */
export async function setWasmEnabled(page: Page, enabled: boolean): Promise<void> {
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByTestId('settings-section-advanced').click();
    const wasmSwitch = page.getByTestId('settings-wasm-switch');
    await expect(wasmSwitch).toHaveAttribute('aria-checked', String(!enabled));
    await wasmSwitch.click();
    await expect(wasmSwitch).toHaveAttribute('aria-checked', String(enabled));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
}

/**
 * Moves Exposure one step. Apply adjustments stays disabled while every slider is at its
 * default, so a test that needs a baked history step changes one first.
 */
export async function nudgeAdjustment(page: Page): Promise<void> {
    const exposure = page.getByRole('slider', { name: 'Exposure', exact: true });
    await exposure.focus();
    await exposure.press('ArrowRight');
    await exposure.press('Tab'); // adjustment controls commit on blur
    await expect(
        page.getByRole('button', { name: 'Apply adjustments', exact: true })
    ).toBeEnabled();
}

/** Chooses an item of the project title's menu: Save project, Open project or Rename. */
export async function chooseProjectAction(page: Page, name: string): Promise<void> {
    await page.getByTestId('project-menu').click();
    await page.getByRole('button', { name, exact: true }).click();
}

/** Renames the project from its title's menu. */
export async function renameProject(page: Page, name: string): Promise<void> {
    await chooseProjectAction(page, 'Rename');
    const field = page.getByRole('textbox', { name: 'Project name' });
    await expect(field).toBeFocused();
    await field.fill(name);
    await field.press('Enter');
    await expect(page.getByTestId('project-menu')).toContainText(name);
}

/** Chooses Edit, Export or Delete from the ⋯ menu beside the Palette field. */
export async function choosePaletteAction(page: Page, name: string): Promise<void> {
    await page.getByTestId('palette-more').click();
    await page.getByRole('button', { name, exact: true }).click();
}

/** Opens a project file made of `state` and one image, and confirms the replacement. */
export async function openProjectArchive(
    page: Page,
    name: string,
    state: Record<string, unknown>,
    imageBytes: Buffer
) {
    const archive = new JSZip();
    archive.file('project.json', JSON.stringify({ format: 'kromacut-project', version: 1, state }));
    archive.file('image.png', imageBytes);
    await page.getByTestId('project-file-input').setInputFiles({
        name,
        mimeType: 'application/zip',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
}
