import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';
import { fingers } from './helpers/touch';
import {
    canvasSize,
    fittedImage,
    initAppStorage,
    swatchTitles,
    undoButton,
} from './helpers/workspace';

interface EncodeControl {
    /** Encodes wait for `releaseEncodes`, as on a slow device. */
    holdEncodes?: boolean;
    heldEncodes: (() => void)[];
    /** Encodes give no image or throw, as when the device is out of memory. */
    failEncodes?: 'null' | 'throw';
    /** Lets fonts load, which text waits for while this is set. */
    loadFonts?: () => void;
}

const crop = (page: Page) => page.getByRole('button', { name: 'Crop', exact: true });
const cropBox = (page: Page) => page.locator('.crop-box');
const show = (page: Page, view: '2D image' | '3D model') =>
    page.getByRole('button', { name: view, exact: true }).click();
const counts = async (page: Page) =>
    (await swatchTitles(page)).map((title) => title?.replace(/\s+/g, ' '));

async function historySteps(page: Page) {
    await page.getByTestId('history-menu').click();
    const dialog = page.getByRole('dialog', { name: 'History' });
    const names = await dialog.getByRole('button').allTextContents();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    return names;
}

/** The middle of the preview, which is also the middle of a fitted image. */
async function middle(page: Page) {
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function paint(page: Page, dx = 0) {
    const { x, y } = await middle(page);
    await page.mouse.click(x + dx, y);
}

const holdEncodes = (page: Page) =>
    page.evaluate(() => {
        (window as unknown as EncodeControl).holdEncodes = true;
    });
const failEncodes = (page: Page, how?: 'null' | 'throw') =>
    page.evaluate((how) => {
        (window as unknown as EncodeControl).failEncodes = how;
    }, how);
/** Waits until an encode is held. */
const heldEncode = (page: Page) =>
    expect
        .poll(() => page.evaluate(() => (window as unknown as EncodeControl).heldEncodes.length))
        .toBeGreaterThan(0);
async function releaseEncodes(page: Page) {
    await heldEncode(page);
    await page.evaluate(() => {
        const control = window as unknown as EncodeControl;
        control.holdEncodes = false;
        control.heldEncodes.splice(0).forEach((run) => run());
    });
}

/** Makes React render its deferred updates some frames late, as on a busy machine. */
const renderLate = (page: Page) =>
    page.evaluate(() => {
        const post = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function (...args: unknown[]) {
            setTimeout(() => post.apply(this, args as Parameters<typeof post>), 200);
        };
    });

/** Opens the guides over the workspace and leaves them again after `inside`. */
async function behindGuides(page: Page, inside: () => Promise<void>) {
    await page.evaluate(() => {
        history.pushState(null, '', '/docs');
        dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByTestId('canvas-preview')).toBeHidden();
    await inside();
    await page.goBack();
    await expect(page.getByTestId('canvas-preview')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
    await initAppStorage(page, {
        onceKey: 'canvas-edits-test',
        storage: { 'kromacut.language.v1': 'en' },
    });
    await page.addInitScript(() => {
        const control = Object.assign(window as unknown as EncodeControl, { heldEncodes: [] });
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args: Parameters<typeof toBlob>) {
            if (control.failEncodes === 'throw') throw new Error('Out of memory');
            const encode = control.failEncodes
                ? () => args[0](null)
                : () => toBlob.apply(this, args);
            if (control.holdEncodes) control.heldEncodes.push(encode);
            else encode();
        };
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'view.png', 60, 40, [
        [0, 0, 36, 40, '#202020'],
        [36, 0, 24, 40, '#d8d8d8'],
    ]);
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
    await expect.poll(() => swatchTitles(page)).toHaveLength(2);
});

test('@smoke switching to 3D keeps a stroke that is still being saved', async ({ page }) => {
    await page.keyboard.press('b');
    await holdEncodes(page);
    await paint(page);
    await show(page, '3D model');
    await releaseEncodes(page);
    await expect(page.getByTestId('canvas-preview')).toBeHidden();
    await show(page, '2D image');
    await expect(undoButton(page)).toBeEnabled();
    await expect.poll(() => counts(page)).toContain('#000000 alpha:255 count:12');
});

test('@smoke switching to 3D places typed text, and closes Crop', async ({ page }) => {
    await page.keyboard.press('t');
    await paint(page);
    await page.keyboard.type('Hi');
    await show(page, '3D model');
    await expect(page.getByTestId('canvas-preview')).toBeHidden();
    await show(page, '2D image');
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Text');

    await crop(page).click();
    await expect(cropBox(page)).toBeVisible();
    await show(page, '3D model');
    await expect(page.getByTestId('canvas-preview')).toBeHidden();
    // An open crop refuses these, for no reason that shows in 3D.
    await expect(undoButton(page)).toBeEnabled();
    await page.getByTestId('project-menu').click();
    await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeEnabled();
    await page.keyboard.press('Escape');
    await show(page, '2D image');
    await expect(page.getByTestId('canvas-preview')).toBeVisible();
    await expect(cropBox(page)).toHaveCount(0);
});

test('@smoke switching to 3D finishes every turn asked for', async ({ page }) => {
    await holdEncodes(page);
    await page.getByRole('button', { name: 'Rotate or flip' }).click();
    await page.getByRole('button', { name: 'Rotate left' }).click();
    await page.getByRole('button', { name: 'Flip horizontally' }).click();
    await show(page, '3D model');
    await releaseEncodes(page);
    await expect(page.getByTestId('canvas-preview')).toBeHidden();
    await show(page, '2D image');
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Flip horizontally');
    await expect(canvasSize(page)).toHaveText('40 × 60 px');
});

test('@smoke a tool opened while 3D waits for a stroke closes too', async ({ page }) => {
    await page.keyboard.press('b');
    await holdEncodes(page);
    await paint(page);
    await show(page, '3D model');
    await page.keyboard.press('c');
    await expect(cropBox(page)).toBeVisible();
    await releaseEncodes(page);
    await expect(page.getByTestId('canvas-preview')).toBeHidden();
    await expect(undoButton(page)).toBeEnabled();
});

test('@smoke switching to 3D keeps a crop that is still being saved', async ({ page }) => {
    await crop(page).click();
    await page.getByTestId('crop-width').fill('30');
    await holdEncodes(page);
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await show(page, '3D model');
    await releaseEncodes(page);
    await expect(page.getByTestId('canvas-preview')).toBeHidden();
    await show(page, '2D image');
    await expect(canvasSize(page)).toHaveText('30 × 40 px');
    await expect(cropBox(page)).toHaveCount(0);
});

test('@smoke Undo takes back the newest strokes, even while they are being saved', async ({
    page,
}) => {
    await page.keyboard.press('b');
    await holdEncodes(page);
    await paint(page, -200);
    await paint(page);
    await paint(page, 200);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await releaseEncodes(page);
    await expect
        .poll(() => historySteps(page))
        .toEqual(['Opened view.png', '1 brush strokenow', '2 brush strokes']);

    // The tool paints again once they are done.
    await paint(page, 100);
    await expect.poll(() => historySteps(page)).toEqual(['Opened view.png', '2 brush strokesnow']);
});

test('@smoke edits wait for an Undo that waits for a stroke', async ({ page }) => {
    const reduce = page.getByTestId('quantize-apply');
    await expect(reduce).toBeEnabled();
    await page.keyboard.press('b');
    await holdEncodes(page);
    await paint(page);
    await page.keyboard.press('Control+z');
    // An edit now would keep the stroke that Undo is about to take back.
    await expect(reduce).toBeDisabled();
    await expect(page.getByTestId('adjustments-auto-light')).toBeDisabled();
    await page.keyboard.press('c');
    const applyCrop = page.getByRole('button', { name: 'Apply crop', exact: true });
    await expect(cropBox(page)).toBeVisible();
    await expect(applyCrop).toBeDisabled();
    await releaseEncodes(page);
    await expect(applyCrop).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect.poll(() => historySteps(page)).toEqual(['Opened view.pngnow', '1 brush stroke']);
    await expect(reduce).toBeEnabled();
});

test('@smoke Undo waits for a stroke that has yet to render, and Redo for Undo', async ({
    page,
}) => {
    await renderLate(page);
    await page.keyboard.press('b');
    await holdEncodes(page);
    await paint(page);
    await page.keyboard.press('Control+z');
    await releaseEncodes(page);
    await expect.poll(() => historySteps(page)).toEqual(['Opened view.pngnow', '1 brush stroke']);

    await holdEncodes(page);
    await expect
        .poll(async () => {
            await paint(page);
            return page.evaluate(() => (window as unknown as EncodeControl).heldEncodes.length);
        })
        .toBe(1);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+Shift+z');
    await releaseEncodes(page);
    // New strokes wait until both are done.
    await page.keyboard.press('e');
    await expect
        .poll(async () => {
            await paint(page);
            return (await historySteps(page)).at(-1);
        })
        .toContain('eraser');
    expect((await historySteps(page))[1]).toBe('1 brush stroke');
});

test('@smoke Undo takes back a turn that is still being made, and Save waits for both', async ({
    page,
}) => {
    await page.keyboard.press('b');
    await paint(page);
    await expect(undoButton(page)).toBeEnabled();
    await holdEncodes(page);
    await page.getByRole('button', { name: 'Rotate or flip' }).click();
    await page.getByRole('button', { name: 'Rotate left' }).click();
    await page.keyboard.press('Escape');
    // The image Undo brings back takes a while to open, as a large one does.
    await page.evaluate(() => {
        const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
        Object.defineProperty(HTMLImageElement.prototype, 'src', {
            ...src,
            set(value: string) {
                setTimeout(() => src.set!.call(this, value), 500);
            },
        });
        const decode = window.createImageBitmap.bind(window);
        window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
            await new Promise((resolve) => setTimeout(resolve, 500));
            return decode(...args);
        }) as typeof createImageBitmap;
    });
    await page.keyboard.press('Control+z');
    const download = page.waitForEvent('download');
    await page.keyboard.press('ControlOrMeta+s');
    await releaseEncodes(page);
    await download;
    expect(await historySteps(page)).toEqual([
        'Opened view.png',
        '1 brush strokenow',
        'Rotated left',
    ]);
});

test('@smoke Undo, a turn and Undo again happen in that order, also before 3D', async ({
    page,
}) => {
    await page.keyboard.press('b');
    await paint(page, -200);
    await expect(undoButton(page)).toBeEnabled();
    await holdEncodes(page);
    await paint(page);
    await page.keyboard.press('Control+z');
    await page.getByRole('button', { name: 'Rotate or flip' }).click();
    await page.getByRole('button', { name: 'Rotate left' }).click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await show(page, '3D model');
    await releaseEncodes(page);
    await expect(page.getByTestId('canvas-preview')).toBeHidden();
    await show(page, '2D image');
    await expect
        .poll(() => historySteps(page))
        .toEqual(['Opened view.png', '1 brush strokenow', 'Rotated left']);
});

test('@smoke taking back Remove image brings a stroke that was being saved', async ({ page }) => {
    await page.keyboard.press('b');
    await holdEncodes(page);
    await paint(page);
    const remove = page.getByRole('button', { name: 'Remove image', exact: true });
    await renderLate(page);
    // Pressed again as the stroke lands, which nothing shows yet.
    await remove.evaluate((button: HTMLButtonElement) => {
        const create = URL.createObjectURL;
        URL.createObjectURL = (source) => {
            URL.createObjectURL = create;
            setTimeout(() => button.click(), 10);
            return create.call(URL, source);
        };
    });
    await remove.click();
    // Crop goes with the image, or it would block Undo.
    await page.keyboard.press('c');
    await expect(cropBox(page)).toBeVisible();
    await releaseEncodes(page);
    await page
        .getByTestId('removed-image-note')
        .getByRole('button', { name: 'Undo Remove image', exact: true })
        .click();
    await expect.poll(() => counts(page)).toContain('#000000 alpha:255 count:12');
    expect(await historySteps(page)).toEqual(['Opened view.png', '1 brush strokenow']);
});

test('@smoke changing the tool ends a stroke and keeps what it drew', async ({ page }) => {
    const { x, y } = await middle(page);
    const dragAnd = async (key: string) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 40, y);
        await page.keyboard.press(key);
        await page.mouse.move(x + 200, y);
        await page.mouse.up();
    };
    await page.keyboard.press('m');
    await dragAnd('b');
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Important area');

    await dragAnd('Escape');
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Brush stroke');
    // Not the 200 px the pointer went on to after Escape.
    await expect.poll(() => counts(page)).toContain('#000000 alpha:255 count:20');
});

test('@smoke a second finger does not cut a stroke off from the history', async ({ page }) => {
    await page.keyboard.press('b');
    const { x, y } = await middle(page);
    await page.getByTestId('canvas-preview').evaluate(
        (preview, { x, y }) => {
            // Made-up pointers cannot be captured.
            preview.setPointerCapture = () => {};
            const send = (type: string, pointerId: number, clientX: number) =>
                preview.dispatchEvent(
                    new PointerEvent(type, {
                        bubbles: true,
                        cancelable: true,
                        pointerType: 'touch',
                        isPrimary: pointerId === 11,
                        pointerId,
                        clientX,
                        clientY: y,
                    })
                );
            send('pointerdown', 11, x);
            send('pointermove', 11, x + 30);
            send('pointerdown', 12, x + 30);
            send('pointerup', 12, x + 30);
            send('pointerup', 11, x + 30);
        },
        { x, y }
    );
    await expect(undoButton(page)).toBeEnabled();
    await expect
        .poll(async () => (await counts(page)).some((title) => title?.startsWith('#000000')))
        .toBe(true);
});

test('@smoke pinching with a tool on zooms and leaves the image alone', async ({ page }) => {
    const { x, y } = await middle(page);
    const touch = await fingers(page);
    const zoom = page.getByTestId('canvas-zoom-value');
    for (const tool of ['b', 'g', 'e']) {
        await page.keyboard.press(tool);
        const before = await zoom.innerText();
        // The first finger lands a moment before the second.
        await touch.down([x - 40, y]);
        await touch.down([x - 40, y], [x + 40, y]);
        for (const half of [50, 60, 70, 80]) await touch.move([x - half, y], [x + half, y]);
        await touch.lift();
        await expect(zoom).not.toHaveText(before);
        await expect(undoButton(page)).toBeDisabled();
        await page.getByTestId('canvas-zoom-fit').click();
    }

    // One finger still paints: a tap leaves a dot, and a slide a line, however short.
    await page.keyboard.press('b');
    let black = 0;
    const painted = async () => {
        const count = async () =>
            Number(/#000000 .*count:(\d+)/.exec((await counts(page)).join('\n'))?.[1] ?? 0);
        await expect.poll(count).toBeGreaterThan(black);
        const added = (await count()) - black;
        black += added;
        return added;
    };
    // The middle of the image is the edge between two of its pixels.
    await touch.down([x - 2, y - 200]);
    await touch.lift();
    const dot = await painted();
    await touch.down([x - 2, y - 100]);
    await touch.move([x + 5, y - 100]);
    await touch.lift();
    const short = await painted();
    expect(short).toBeGreaterThan(dot);
    await touch.down([x - 40, y]);
    for (const by of [-20, 0, 20, 40]) await touch.move([x + by, y]);
    await touch.lift();
    expect(await painted()).toBeGreaterThan(short);

    // A thumb that holds the tablet beside the image does not turn painting into a zoom.
    const sidebar = (await page.getByTestId('workspace-sidebar').boundingBox())!;
    const thumb = [sidebar.x + 4, sidebar.y + sidebar.height - 4] as const;
    const before = await zoom.innerText();
    await touch.down(thumb);
    await touch.down(thumb, [x - 40, y + 100]);
    for (const by of [-20, 0, 20, 40]) await touch.move(thumb, [x + by, y + 100]);
    await touch.lift();
    expect(await painted()).toBeGreaterThan(short);
    await expect(zoom).toHaveText(before);

    // Without a tool, a pinch may reach beside the image.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('touchup-size')).toBeHidden();
    const left = [sidebar.x + sidebar.width - 30, y] as const;
    await touch.down([x, y]);
    await touch.down([x, y], left);
    for (const by of [20, 40, 60, 80]) await touch.move([x + by, y], left);
    await touch.lift();
    await expect(zoom).not.toHaveText(before);
});

test('@smoke a palm that lands before or during a pen stroke does not paint', async ({ page }) => {
    await page.keyboard.press('b');
    const { x, y } = await middle(page);
    await page.getByTestId('canvas-preview').evaluate(
        (preview, { x, y }) => {
            // Made-up pointers cannot be captured.
            preview.setPointerCapture = () => {};
            const send = (
                type: string,
                pointerType: 'pen' | 'touch',
                clientX: number,
                pointerId = 12
            ) =>
                preview.dispatchEvent(
                    new PointerEvent(type, {
                        bubbles: true,
                        cancelable: true,
                        pointerType,
                        isPrimary: true,
                        pointerId: pointerType === 'pen' ? 11 : pointerId,
                        clientX,
                        clientY: y,
                    })
                );
            send('pointerdown', 'touch', x + 120, 13);
            send('pointerdown', 'pen', x);
            send('pointermove', 'pen', x + 30);
            send('pointerdown', 'touch', x + 80);
            send('pointerup', 'pen', x + 30);
            send('pointerup', 'touch', x + 80);
            send('pointerup', 'touch', x + 120, 13);
        },
        { x, y }
    );
    await expect(undoButton(page)).toBeEnabled();
    await undoButton(page).click();
    await expect(undoButton(page)).toBeDisabled();
});

test('@smoke pressing the image leaves a size field, so shortcuts work again', async ({ page }) => {
    await page.keyboard.press('b');
    const size = page.getByTestId('touchup-size');
    await size.fill('8');
    await paint(page);
    await expect(undoButton(page)).toBeEnabled();
    await expect(size).not.toBeFocused();
    await page.keyboard.press('Control+z');
    await expect(undoButton(page)).toBeDisabled();
    await expect(size).toHaveValue('8');
});

test('@smoke the first stroke after picking a color has that color', async ({ page }) => {
    await page.keyboard.press('b');
    await page.getByTestId('touchup-color-chip').click();
    await page.getByRole('dialog').getByRole('textbox').fill('#ff0000');
    await paint(page);
    await expect.poll(() => counts(page)).toContain('#ff0000 alpha:255 count:12');
    expect((await counts(page)).some((title) => title?.startsWith('#000000'))).toBe(false);
});

test('@smoke Escape behind the guides leaves typed text and Crop alone', async ({ page }) => {
    await page.keyboard.press('t');
    await paint(page);
    await page.keyboard.type('Hi');
    await behindGuides(page, () => page.keyboard.press('Escape'));
    await expect(page.getByTestId('touchup-text-draft').getByRole('textbox')).toHaveValue('Hi');

    await crop(page).click();
    await expect(cropBox(page)).toBeVisible();
    await behindGuides(page, () => page.keyboard.press('Escape'));
    await expect(cropBox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cropBox(page)).toHaveCount(0);
});

test('@smoke text placed late, once its font has loaded, still lands before the next stroke', async ({
    page,
}) => {
    await page.evaluate(() => {
        document.fonts.check = () => false;
        document.fonts.load = () =>
            new Promise((resolve) => {
                (window as unknown as EncodeControl).loadFonts = () => resolve([]);
            });
    });
    await holdEncodes(page);
    await page.keyboard.press('b');
    await paint(page, 200);
    await page.keyboard.press('t');
    await paint(page);
    await page.keyboard.type('Hi');
    await page.getByRole('button', { name: 'Apply text' }).click();
    await page.evaluate(() => (window as unknown as EncodeControl).loadFonts!());
    await page.keyboard.press('e');
    await paint(page);
    await releaseEncodes(page);
    await expect
        .poll(() => historySteps(page))
        .toEqual(['Opened view.png', '1 brush stroke', 'Added text', '1 eraser strokenow']);
});

test('@smoke typed text does not land on the next image', async ({ page }) => {
    await page.keyboard.press('t');
    await paint(page);
    await page.keyboard.type('Hi');
    await uploadRectsPng(page, 'next.png', 50, 40, [[0, 0, 50, 40, '#202020']]);
    await expect(canvasSize(page)).toHaveText('50 × 40 px');
    await expect.poll(() => counts(page)).toEqual(['#202020 alpha:255 count:2000']);
    await expect(undoButton(page)).toBeDisabled();
});

test('@smoke a text box stays in place when the window changes', async ({ page }) => {
    await uploadRectsPng(page, 'tall.png', 20, 60, [[0, 0, 20, 60, '#202020']]);
    await expect(canvasSize(page)).toHaveText('20 × 60 px');
    await page.keyboard.press('t');
    await paint(page);
    await page.keyboard.type('Hi');
    const draft = page.getByTestId('touchup-text-draft');
    const fromMiddle = async () => (await draft.boundingBox())!.x - (await middle(page)).x;
    const before = await fromMiddle();
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width: width - 200, height });
    await expect.poll(async () => Math.abs((await fromMiddle()) - before)).toBeLessThan(2);
});

test('@smoke a text box stops following a drag the system canceled', async ({ page }) => {
    await page.keyboard.press('t');
    await paint(page);
    await page.keyboard.type('Hi');
    const draft = page.getByTestId('touchup-text-draft');
    const before = (await draft.boundingBox())!;
    await page.getByRole('button', { name: 'Move text' }).evaluate((handle) => {
        const init = { bubbles: true, cancelable: true, pointerId: 5, clientX: 100, clientY: 100 };
        handle.dispatchEvent(new PointerEvent('pointerdown', init));
        window.dispatchEvent(new PointerEvent('pointercancel', init));
        window.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: 10 }));
    });
    expect(await draft.boundingBox()).toEqual(before);
});

test('@smoke another image opens fitted, and an edit keeps the zoom', async ({ page }) => {
    const zoom = page.getByTestId('canvas-zoom-value');
    const { x, y } = await middle(page);
    const zoomIn = async () => {
        const before = await zoom.innerText();
        await page.mouse.move(x + 100, y + 20);
        for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
        await expect(zoom).not.toHaveText(before);
    };
    await zoomIn();
    await uploadRectsPng(page, 'wide.png', 300, 40, [[0, 0, 300, 40, '#202020']]);
    await expect(canvasSize(page)).toHaveText('300 × 40 px');
    const { scale } = await fittedImage(page, 300, 40);
    await expect(zoom).toHaveText(`${Math.round(scale * 100)}%`);

    await zoomIn();
    const zoomed = await zoom.innerText();
    await page.keyboard.press('b');
    await paint(page);
    await expect(undoButton(page)).toBeEnabled();
    await page.keyboard.press('Control+z');
    await expect(undoButton(page)).toBeDisabled();
    await expect(zoom).toHaveText(zoomed);
});

test('@smoke a typed crop size starts from where the box was dragged', async ({ page }) => {
    await crop(page).click();
    const width = page.getByTestId('crop-width');
    await page.getByTestId('crop-height').fill('10');
    await width.fill('10');
    const box = (await cropBox(page).boundingBox())!;
    const { x, y } = await middle(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 200, y, { steps: 4 });
    await page.mouse.up();
    const dragged = (await cropBox(page).boundingBox())!;
    expect(dragged.x - box.x).toBeGreaterThan(150);
    // The arrow keys move the box again, and typing keeps it there.
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await cropBox(page).boundingBox())!.x).toBeLessThan(dragged.x);
    await width.fill('8');
    await expect(page.getByTestId('crop-size')).toHaveText('8 × 10 px');
    expect((await cropBox(page).boundingBox())!.x - box.x).toBeGreaterThan(150);
});

test('@smoke Escape during a crop drag forgets the box', async ({ page }) => {
    await crop(page).click();
    const handle = (await page.locator('.crop-box .se').boundingBox())!;
    await page.mouse.move(handle.x + 9, handle.y + 9);
    await page.mouse.down();
    // Both in one frame, before the drag's last step has been drawn.
    await page.evaluate(({ x, y }) => {
        const init = { bubbles: true, pointerId: 1, clientX: x - 200, clientY: y - 100 };
        document.querySelector('.crop-box')!.dispatchEvent(new PointerEvent('pointermove', init));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }, handle);
    await expect(cropBox(page)).toHaveCount(0);
    await page.mouse.up();
    await crop(page).click();
    await expect(page.getByTestId('crop-size')).toHaveText('60 × 40 px');
});

test('@smoke an edit that cannot be saved says so', async ({ page }) => {
    const messages: string[] = [];
    page.on('dialog', (dialog) => {
        messages.push(dialog.message());
        void dialog.accept();
    });
    const failed = "That didn't work. Try again.";
    await page.getByTestId('shape-edge-tool-border').click();
    await expect(page.getByTestId('border-tool-status')).toContainText('Changes');
    await failEncodes(page, 'null');
    await page.getByTestId('border-tool-apply').click();
    await expect(page.getByTestId('border-tool-status')).toHaveText(failed);
    await page.keyboard.press('Escape');

    await crop(page).click();
    await page.keyboard.press('ArrowLeft');
    await failEncodes(page, 'throw');
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await expect.poll(() => messages).toEqual([failed]);
    await expect(cropBox(page)).toBeVisible();
    await page.keyboard.press('Escape');

    await page.keyboard.press('b');
    await failEncodes(page);
    await holdEncodes(page);
    await paint(page, -200);
    await heldEncode(page);
    // Only the second one fails. It is gone already, so Undo leaves the first one alone.
    await failEncodes(page, 'null');
    await paint(page);
    await page.keyboard.press('Control+z');
    await releaseEncodes(page);
    await expect.poll(() => messages).toEqual([failed, failed]);
    // Strokes wait until Undo is done.
    await expect
        .poll(async () => {
            await paint(page, 100);
            return messages.length;
        })
        .toBeGreaterThan(2);
    await expect(undoButton(page)).toBeEnabled();
    messages.length = 0;
    await page.getByRole('button', { name: 'Rotate or flip' }).click();
    await page.getByRole('button', { name: 'Rotate left' }).click();
    await expect.poll(() => messages).toContain(failed);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Brush stroke');
});

test('@smoke Recolor shows a typed transparent color as transparent', async ({ page }) => {
    await page.locator('button[title*="#202020"]').first().click();
    await page.getByRole('button', { name: /^Recolor/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit swatch color' });
    await dialog.getByRole('textbox').fill('#00ff0000');
    await expect(dialog.getByRole('slider', { name: 'Opacity' })).toHaveAttribute(
        'aria-valuenow',
        '0'
    );
});

test('@smoke tool settings stay inside a narrow preview', async ({ page }) => {
    const sticksOut = (testId: string) =>
        page.getByTestId(testId).evaluate((row) => {
            const { left, right } = row.getBoundingClientRect();
            return Array.from(row.querySelectorAll('button, input, [role="slider"]'))
                .map((control) => control.getBoundingClientRect())
                .some((box) => box.width > 0 && (box.left < left - 1 || box.right > right + 1));
        });
    await page.setViewportSize({ width: 640, height: 900 });
    for (const key of ['t', 'm']) {
        await page.keyboard.press(key);
        await expect(page.getByTestId('touchup-options')).toBeVisible();
        expect(await sticksOut('touchup-options'), key).toBe(false);
    }
    // The longest name of the crop button, next to Trim, which needs an empty margin.
    await page.evaluate(() => localStorage.setItem('kromacut.language.v1', 'uk'));
    await page.setViewportSize({ width: 375, height: 900 });
    await page.reload();
    await uploadRectsPng(page, 'view.png', 60, 40, [[10, 10, 30, 20, '#202020']]);
    await expect(canvasSize(page, /60 × 40/)).toBeVisible();
    await page.keyboard.press('c');
    await expect(page.getByTestId('crop-trim')).toBeVisible();
    expect(await sticksOut('crop-options')).toBe(false);
});

const pickSwatch = (page: Page, hex: string) =>
    page.locator(`button[title*="${hex}"][title*="count:"]`).click();

// Each starts while a brush stroke is still being saved, and lands on top of it.
const editsAfterStroke: {
    name: string;
    /** The history step's name; null when it changes nothing. */
    step: string | null;
    start: (page: Page) => Promise<void>;
    done?: (page: Page) => Promise<void>;
}[] = [
    {
        name: 'Clean edges',
        // Nothing to clean here, which its note says.
        step: null,
        start: (page) => page.getByTestId('color-cleanup-clean-edges').click(),
        done: (page) =>
            expect(
                page.getByTestId('color-cleanup').getByText('Clean edges: nothing to change')
            ).toBeVisible(),
    },
    {
        name: 'Border',
        step: 'Border',
        start: async (page) => {
            await page.getByTestId('shape-edge-tool-border').click();
            await page.getByTestId('border-tool-apply').click();
        },
    },
    {
        name: 'Round edges',
        step: 'Round edges',
        start: async (page) => {
            await page.getByTestId('shape-edge-tool-round-edges').click();
            await page.getByTestId('round-edges-apply').click();
        },
    },
    {
        name: 'Recolor',
        step: 'Color change',
        start: async (page) => {
            await pickSwatch(page, '#d8d8d8');
            await page.getByRole('button', { name: 'Recolor…', exact: true }).click();
            const dialog = page.getByRole('dialog', { name: 'Edit swatch color' });
            await dialog.getByRole('textbox').fill('#ff0000');
            await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
        },
    },
    {
        name: 'Merge',
        step: 'Color change',
        start: async (page) => {
            await pickSwatch(page, '#d8d8d8');
            await page.getByTestId('merge-target').first().click();
            await page.getByTestId('merge-apply').click();
        },
    },
];
for (const { name, step, start, done } of editsAfterStroke) {
    test(`@smoke ${name} waits for a stroke that is still being saved`, async ({ page }) => {
        await page.keyboard.press('b');
        await holdEncodes(page);
        await paint(page);
        await heldEncode(page);
        await start(page);
        await releaseEncodes(page);
        await done?.(page);
        const undo = undoButton(page);
        if (step) {
            await expect(undo).toHaveAttribute('title', `Undo ${step}`);
            await undo.click();
            // The tooltip takes the title while the pointer is there.
            await page.mouse.move(1, 1);
        }
        // The stroke is a step of its own, in the image the edit changed.
        await expect(undo).toHaveAttribute('title', 'Undo Brush stroke');
        await expect.poll(() => counts(page)).toContain('#000000 alpha:255 count:12');
    });
}

test('@smoke a recolor that fails says so and keeps the image', async ({ page }) => {
    const before = await counts(page);
    for (const how of ['null', 'throw'] as const) {
        await failEncodes(page, how);
        await pickSwatch(page, '#d8d8d8');
        await page.getByTestId('merge-target').first().click();
        const message = page.waitForEvent('dialog').then(async (dialog) => {
            await dialog.accept();
            return dialog.message();
        });
        await page.getByTestId('merge-apply').click();
        expect(await message).toContain('Could not process the image');
        expect(await counts(page)).toEqual(before);
        await expect(undoButton(page)).toBeDisabled();
    }
});

test('@smoke an edit goes on in a tab hidden right after it starts', async ({ page }) => {
    await page.evaluate(() => {
        // Hidden tabs get no more animation frames.
        let hidden = false;
        Object.defineProperty(document, 'hidden', { get: () => hidden });
        const requestFrame = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (callback) =>
            requestFrame((time) => {
                if (!hidden) callback(time);
            });
        window.addEventListener('click', (event) => {
            if (!(event.target as Element).closest('[data-testid="border-tool-apply"]')) return;
            hidden = true;
            document.dispatchEvent(new Event('visibilitychange'));
        });
    });
    await page.getByTestId('shape-edge-tool-border').click();
    await page.getByTestId('border-tool-apply').click();
    await expect(undoButton(page)).toHaveAttribute('title', /Border/);
});

test('@smoke closing Border while it waits for a stroke takes it back', async ({ page }) => {
    await page.keyboard.press('b');
    await holdEncodes(page);
    await paint(page);
    await heldEncode(page);
    await page.getByTestId('shape-edge-tool-border').click();
    await page.getByTestId('border-tool-apply').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('border-tool-apply')).toHaveCount(0);
    await releaseEncodes(page);
    await expect.poll(() => historySteps(page)).toEqual(['Opened view.png', '1 brush strokenow']);
    // The next edit is free to start, and follows the stroke.
    await page.getByTestId('shape-edge-tool-round-edges').click();
    await page.getByTestId('round-edges-apply').click();
    await expect
        .poll(() => historySteps(page))
        .toEqual(['Opened view.png', '1 brush stroke', 'Rounded edgesnow']);
});

test('@smoke Border and Round edges finish when 3D opens while they wait for a stroke', async ({
    page,
}) => {
    const tab3d = page.getByRole('button', { name: '3D model', exact: true });
    const steps = ['Opened view.png'];
    for (const [tool, apply, name, dx] of [
        ['shape-edge-tool-border', 'border-tool-apply', 'Added a border', 0],
        ['shape-edge-tool-round-edges', 'round-edges-apply', 'Rounded edges', 60],
    ] as const) {
        await page.keyboard.press('b');
        await holdEncodes(page);
        await paint(page, dx);
        await heldEncode(page);
        await page.getByTestId(tool).click();
        await page.getByTestId(apply).click();
        await tab3d.click();
        await releaseEncodes(page);
        await expect(tab3d).toHaveAttribute('aria-pressed', 'true');
        await page.getByRole('button', { name: '2D image', exact: true }).click();
        steps.push('1 brush stroke', name);
        await expect.poll(() => historySteps(page)).toEqual([...steps.slice(0, -1), `${name}now`]);
    }
});

test('@smoke a project file picked while another is being saved opens after it', async ({
    page,
}) => {
    const save = async () => {
        const download = page.waitForEvent('download');
        await page.keyboard.press('ControlOrMeta+s');
        return download;
    };
    const buffer = await readFile((await (await save()).path())!);
    await expect(page.getByText('Project saved.')).toBeVisible();

    await page.keyboard.press('b');
    await holdEncodes(page);
    await paint(page);
    await heldEncode(page);
    const saved = save();
    await expect(page.getByText('Working…')).toBeVisible();
    await page
        .getByTestId('project-file-input')
        .setInputFiles({ name: 'view.kproj', mimeType: 'application/zip', buffer });
    await releaseEncodes(page);
    await saved;
    await expect(page.getByRole('dialog', { name: 'Open project' })).toBeVisible();
});
