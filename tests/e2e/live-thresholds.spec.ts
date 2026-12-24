import { expect, test, type Page, type Locator } from '@playwright/test';
import type { ImageEditRequest, ImageEditResponse } from '../../src/types/imageEditing';
import { fingers } from './helpers/touch';
import { canvasSize } from './helpers/workspace';

async function fixture(page: Page, width = 48) {
    await page.goto('/app');
    const png = await page.evaluate((width) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = 30;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#303030';
        ctx.fillRect(0, 0, width / 2, 30);
        ctx.fillStyle = 'rgba(155, 155, 155, 0.5)';
        ctx.fillRect(width / 2, 0, width / 2, 30);
        return canvas.toDataURL().split(',')[1];
    }, width);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'two-values.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(canvasSize(page, `${width} × 30 px`)).toBeVisible();
}

const pixel = (canvas: Locator) =>
    canvas.evaluate((element: HTMLCanvasElement) => {
        const data = element
            .getContext('2d')!
            .getImageData(Math.floor(element.width * 0.75), element.height >> 1, 1, 1).data;
        return [...data];
    });

const editButton = (page: Page) => page.getByTestId('threshold-open');
const thresholdDialog = (page: Page) => page.getByRole('dialog', { name: 'Color thresholds' });

async function openEditor(page: Page) {
    await editButton(page).click();
    const dialog = thresholdDialog(page);
    await expect(dialog).toBeVisible();
    return dialog;
}

async function blackAndWhite(dialog: Locator) {
    await dialog.getByLabel('Color 1', { exact: true }).fill('#000000');
    await dialog.getByLabel('Color 2', { exact: true }).fill('#ffffff');
}

test('@smoke threshold handles preview, compare, apply at full resolution and undo with alpha', async ({
    page,
}) => {
    await fixture(page, 960);
    const dialog = await openEditor(page);
    const preview = dialog.getByTestId('threshold-preview');
    const count = dialog.getByRole('spinbutton', { name: 'Number of colors' });
    // A two-color image seeds two bands from its own colors.
    await expect(count).toHaveValue('2');
    await count.fill('');
    await count.pressSequentially('16');
    await count.press('Enter');
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(15);
    await count.fill('99');
    await expect(count).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(15);
    await count.fill('2');
    await expect(count).toHaveAttribute('aria-invalid', 'false');
    // A typed count applies on Enter or blur, not on every keystroke.
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(15);
    await count.blur();
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(1);
    await blackAndWhite(dialog);
    const boundary = dialog.getByLabel('Boundary 1 value', { exact: true });
    await boundary.fill('');
    await boundary.pressSequentially('170');
    await expect(preview).toHaveAttribute('width', '800');
    await expect.poll(async () => (await pixel(preview))[3]).toBeGreaterThan(100);
    const opacity = (await pixel(preview))[3];
    await expect.poll(() => pixel(preview)).toEqual([0, 0, 0, opacity]);
    expect(opacity).toBeGreaterThan(100);
    expect(opacity).toBeLessThan(150);
    await boundary.fill('100');
    await expect.poll(() => pixel(preview)).toEqual([255, 255, 255, opacity]);
    const original = dialog.getByRole('switch', { name: 'Show original' });
    await original.click();
    await expect(original).toBeChecked();
    await expect.poll(async () => (await pixel(preview))[0]).toBeGreaterThan(140);
    expect((await pixel(preview))[0]).toBeLessThan(165);
    await original.click();
    await dialog.getByRole('button', { name: 'Apply thresholds', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const image = page.getByTestId('image-dropzone').locator('canvas').first();
    await expect.poll(() => pixel(image)).toEqual([255, 255, 255, opacity]);
    await expect(canvasSize(page, '960 × 30 px')).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await pixel(image))[0]).toBeLessThan(165);
    await expect.poll(async () => (await pixel(image))[3]).toBe(opacity);
});

test('@smoke threshold handles move by dragging and with the arrow keys', async ({ page }) => {
    await fixture(page, 960);
    const dialog = await openEditor(page);
    const preview = dialog.getByTestId('threshold-preview');
    await blackAndWhite(dialog);
    const handle = dialog.getByRole('slider', { name: 'Boundary 1', exact: true });
    const field = dialog.getByLabel('Boundary 1 value', { exact: true });
    const colorBands = dialog.getByTestId('threshold-colors').locator('span');
    await expect(colorBands).toHaveCount(2);
    await expect(colorBands.first()).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await expect(colorBands.last()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(handle).toHaveAttribute('aria-valuenow', '128');

    await handle.focus();
    await handle.press('ArrowRight');
    await expect(field).toHaveValue('129');
    await handle.press('ArrowLeft');
    await handle.press('ArrowLeft');
    await expect(field).toHaveValue('127');
    await expect(handle).toBeFocused();
    // The 155-brightness half is above 127, so it previews white.
    await expect.poll(async () => (await pixel(preview)).slice(0, 3)).toEqual([255, 255, 255]);

    const track = (await dialog.getByTestId('threshold-slider').boundingBox())!;
    const thumb = (await handle.boundingBox())!;
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * 0.9, thumb.y + thumb.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => Number(await field.inputValue())).toBeGreaterThan(200);
    await expect(handle).toHaveAttribute('aria-valuenow', await field.inputValue());
    const band = (await colorBands.first().boundingBox())!;
    const moved = (await handle.boundingBox())!;
    expect(band.x + band.width).toBeCloseTo(moved.x + moved.width / 2, 0);
    // Dragged above 155, the same half now previews black.
    await expect.poll(async () => (await pixel(preview)).slice(0, 3)).toEqual([0, 0, 0]);

    // A click in the brightness curve moves the nearest triangle there.
    const curve = (await dialog.getByTestId('threshold-curve').boundingBox())!;
    await page.mouse.click(curve.x + curve.width / 2, curve.y + curve.height / 2);
    await expect(field).toHaveValue('128');
});

test.describe('on a phone', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

    test('@smoke a swipe over the threshold slider changes nothing at the end of the scroll', async ({
        page,
    }) => {
        await fixture(page);
        const dialog = await openEditor(page);
        const handle = dialog.getByRole('slider').first();
        // The dialog slides in, and its slider is in view without scrolling.
        await dialog.evaluate((element) =>
            Promise.all(element.getAnimations().map(({ finished }) => finished))
        );
        await expect(handle).toBeInViewport({ ratio: 1 });
        const before = (await handle.getAttribute('aria-valuenow'))!;
        const box = (await handle.boundingBox())!;
        const [x, y] = [box.x - 20, box.y + box.height / 2];
        const touch = await fingers(page);
        await touch.down([x, y]);
        for (const by of [20, 40, 60, 80]) await touch.move([x, y + by]);
        await touch.lift();
        // A tap at the same place moves it.
        await expect(handle).toHaveAttribute('aria-valuenow', before);
        await touch.down([x, y]);
        await touch.lift();
        await expect(handle).not.toHaveAttribute('aria-valuenow', before);
    });
});

test('@smoke band colors keep their order, so inverted maps work, and added bands blend', async ({
    page,
}) => {
    await fixture(page, 960);
    const dialog = await openEditor(page);
    const preview = dialog.getByTestId('threshold-preview');
    // A bright first band and a black second band must not be re-sorted by brightness.
    await dialog.getByLabel('Color 1', { exact: true }).fill('#ffff00');
    await dialog.getByLabel('Color 2', { exact: true }).fill('#000000');
    await dialog.getByLabel('Color 1', { exact: true }).focus();
    await expect(dialog.getByLabel('Color 2', { exact: true })).toHaveValue('#000000');
    await expect(dialog.getByLabel('Pick color 1', { exact: true })).toHaveCSS(
        'background-color',
        'rgb(255, 255, 0)'
    );
    // The 155-brightness half is above the 128 boundary: the second (black) band.
    await expect.poll(async () => (await pixel(preview)).slice(0, 3)).toEqual([0, 0, 0]);

    await blackAndWhite(dialog);
    await dialog.getByRole('spinbutton', { name: 'Number of colors' }).fill('3');
    await dialog.getByRole('spinbutton', { name: 'Number of colors' }).press('Enter');
    await expect(dialog.getByLabel('Color 1', { exact: true })).toHaveValue('#000000');
    await expect(dialog.getByLabel('Color 2', { exact: true })).toHaveValue('#808080');
    await expect(dialog.getByLabel('Color 3', { exact: true })).toHaveValue('#ffffff');
});

const bandColors = (dialog: Locator) =>
    dialog
        .getByRole('textbox', { name: /^Color \d+$/ })
        .evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value.toUpperCase()));

test('@smoke typing a multi-digit color count keeps custom colors', async ({ page }) => {
    await fixture(page);
    const dialog = await openEditor(page);
    const count = dialog.getByRole('spinbutton', { name: 'Number of colors' });
    await count.fill('8');
    await count.press('Enter');
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(7);
    await dialog.getByLabel('Color 4', { exact: true }).fill('#ff00ff');
    await dialog.getByLabel('Color 6', { exact: true }).fill('#00ffff');

    // The "3" of "32" is only a draft, so it never drops colors 3 to 7.
    await count.fill('');
    await count.pressSequentially('3');
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(7);
    await count.pressSequentially('2');
    await count.press('Enter');
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(31);
    const colors = await bandColors(dialog);
    expect(colors).toHaveLength(32);
    expect(colors).toContain('#FF00FF');
    expect(colors).toContain('#00FFFF');

    // The stepper still commits at once.
    await count.press('ArrowDown');
    await expect(count).toHaveValue('31');
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(30);
    // Firefox calls a step a replacement.
    await count.evaluate((input: HTMLInputElement) => {
        input.stepDown();
        input.dispatchEvent(
            new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' })
        );
    });
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(29);
});

test('@smoke reopening the threshold editor starts from evenly spaced boundaries', async ({
    page,
}) => {
    await fixture(page);
    let dialog = await openEditor(page);
    const field = () => thresholdDialog(page).getByLabel('Boundary 1 value', { exact: true });
    await field().fill('');
    await field().pressSequentially('200');
    await expect(dialog.getByRole('slider', { name: 'Boundary 1' })).toHaveAttribute(
        'aria-valuenow',
        '200'
    );
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // Same image and same band count, but a new session.
    dialog = await openEditor(page);
    await expect(field()).toHaveValue('128');
    await expect(dialog.getByRole('slider', { name: 'Boundary 1' })).toHaveAttribute(
        'aria-valuenow',
        '128'
    );
});

test('@smoke the editor reads pending adjustments and takes a saved palette', async ({ page }) => {
    await fixture(page, 960);
    const exposure = page.getByRole('slider').first();
    await exposure.focus();
    await exposure.press('End');
    await expect(exposure).toHaveAttribute('aria-valuenow', '3');
    await exposure.press('Tab');

    const dialog = await openEditor(page);
    const preview = dialog.getByTestId('threshold-preview');
    // The adjusted image is captured as a PNG and decoded: +3 stops lifts 155 to white.
    const original = dialog.getByRole('switch', { name: 'Show original' });
    await expect(preview).toHaveAttribute('width', '800');
    await original.click();
    await expect.poll(async () => (await pixel(preview))[0]).toBeGreaterThan(240);
    await original.click();

    await dialog.getByRole('combobox', { name: 'Saved / brand palettes' }).click();
    await page.getByRole('option', { name: 'Primary (4)', exact: true }).click();
    const count = dialog.getByRole('spinbutton', { name: 'Number of colors' });
    await expect(count).toHaveValue('4');
    await expect(dialog.getByTestId('threshold-marker')).toHaveCount(3);
    expect([...(await bandColors(dialog))].sort()).toEqual(
        ['#F44336', '#2196F3', '#4CAF50', '#FFEB3B'].sort()
    );
    await dialog.getByRole('button', { name: 'Apply thresholds', exact: true }).click();
    await expect(dialog).toHaveCount(0);
});

test('@smoke closing the threshold editor returns focus to Edit thresholds', async ({ page }) => {
    await fixture(page);
    const trigger = editButton(page);
    const dialog = await openEditor(page);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await openEditor(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // Escape closes an open color picker first, and the editor only on the next press.
    await openEditor(page);
    await dialog.getByRole('button', { name: 'Pick color 1', exact: true }).click();
    const picker = page.getByRole('dialog').filter({ hasText: 'Hex' });
    await expect(picker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
});

test('@smoke an unreduced image starts the editor from a black, gray and white ramp', async ({
    page,
}) => {
    await page.goto('/app');
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d')!;
        const gradient = ctx.createLinearGradient(0, 0, 64, 0);
        gradient.addColorStop(0, '#000000');
        gradient.addColorStop(1, '#ff8000');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 64, 64);
        return canvas.toDataURL().split(',')[1];
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'gradient.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(canvasSize(page, '64 × 64 px')).toBeVisible();
    const dialog = await openEditor(page);
    await expect(dialog.getByRole('spinbutton', { name: 'Number of colors' })).toHaveValue('3');
    await expect(dialog.getByLabel('Color 1', { exact: true })).toHaveValue('#000000');
    await expect(dialog.getByLabel('Color 2', { exact: true })).toHaveValue('#808080');
    await expect(dialog.getByLabel('Color 3', { exact: true })).toHaveValue('#ffffff');
});

type ApplyHold = {
    applyId: number;
    cancelled: boolean;
    held: Array<() => void>;
};

test('@smoke cancelling full-resolution threshold Apply discards its finished result', async ({
    page,
}) => {
    await page.addInitScript(() => {
        const state: ApplyHold = { applyId: -1, cancelled: false, held: [] };
        (window as unknown as { applyHold: ApplyHold }).applyHold = state;
        const NativeWorker = Worker;
        window.Worker = class extends NativeWorker {
            constructor(url: URL | string, options?: WorkerOptions) {
                super(url, options);
                if (!String(url).includes('imageEditing.worker')) return;
                const post = this.postMessage.bind(this);
                this.postMessage = (
                    request: ImageEditRequest,
                    transfer?: Transferable[] | StructuredSerializeOptions
                ) => {
                    if (
                        request.kind === 'render' &&
                        request.output === 'png' &&
                        request.snapshot.thresholds
                    )
                        state.applyId = request.id;
                    if (request.kind === 'cancel' && request.id === state.applyId) {
                        // Let the worker finish anyway, so the page receives a late result.
                        state.cancelled = true;
                        return;
                    }
                    if (Array.isArray(transfer)) post(request, transfer);
                    else post(request, transfer);
                };
                // Hold the Apply result until the test releases it after Cancel.
                let handler: ((event: MessageEvent<ImageEditResponse>) => void) | null = null;
                Object.defineProperty(this, 'onmessage', {
                    get: () => handler,
                    set: (next) => {
                        handler = next;
                    },
                });
                this.addEventListener('message', (event: MessageEvent<ImageEditResponse>) => {
                    if (event.data.id === state.applyId)
                        state.held.push(() => handler?.call(this, event));
                    else handler?.call(this, event);
                });
            }
        };
    });
    await fixture(page);
    const hold = () =>
        page.evaluate(() => {
            const { applyId, cancelled, held } = (window as unknown as { applyHold: ApplyHold })
                .applyHold;
            return { applyId, cancelled, held: held.length };
        });
    const canvas = page.getByTestId('image-dropzone').locator('canvas').first();
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    const before = await pixel(canvas);
    const undoBefore = await undo.isEnabled();

    const dialog = await openEditor(page);
    await blackAndWhite(dialog);
    await dialog.getByRole('button', { name: 'Apply thresholds', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Applying…', exact: true })).toBeDisabled();
    // The full-resolution render has finished; only its delivery is held.
    await expect.poll(async () => (await hold()).held).toBe(1);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await hold()).cancelled).toBe(true);

    await page.evaluate(() =>
        (window as unknown as { applyHold: ApplyHold }).applyHold.held.splice(0).forEach((f) => f())
    );
    await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 50)))
    );
    expect(await pixel(canvas)).toEqual(before);
    expect(await undo.isEnabled()).toBe(undoBefore);
    await expect(editButton(page)).toBeEnabled();
});
