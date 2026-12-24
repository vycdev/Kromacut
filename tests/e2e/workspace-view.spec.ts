import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { storedImageSession } from './helpers/appStorage';
import { build3DModel } from './helpers/model3d';
import { uploadRectsPng } from './helpers/testImages';
import {
    chooseProjectAction,
    initAppStorage,
    nudgeAdjustment,
    renameProject,
    TWO_COLOR_PROFILE_PATH,
    undoButton,
} from './helpers/workspace';

async function openWithImage(page: Page) {
    await initAppStorage(page, {
        onceKey: 'workspace-view-test',
        storage: { 'kromacut.language.v1': 'en' },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'view.png', 60, 40, [
        [0, 0, 36, 40, '#202020'],
        [36, 0, 24, 40, '#d8d8d8'],
    ]);
    await expect(page.getByTestId('canvas-zoom')).toBeVisible();
}

async function openWithModel(page: Page) {
    await openWithImage(page);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(TWO_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('autopaint-results')).toBeVisible({ timeout: 90_000 });
    await build3DModel(page, { timeout: 60_000 });
}

test('@smoke the project title renames, marks unsaved edits and saves from the keyboard', async ({
    page,
}) => {
    await openWithImage(page);
    const title = page.getByTestId('project-menu');
    await expect(title).toHaveText('Untitled');
    await expect(page.getByTestId('project-unsaved')).toHaveCount(0);

    // Escape keeps the name, and leaving the field keeps what was typed.
    await chooseProjectAction(page, 'Rename');
    const field = page.getByRole('textbox', { name: 'Project name' });
    await field.fill('Dropped');
    await field.press('Escape');
    await expect(title).toHaveText('Untitled');
    await expect(title).toBeFocused();
    await renameProject(page, 'Bird');
    await expect(title).toBeFocused();
    await expect(page).toHaveTitle('Bird | Kromacut');

    await nudgeAdjustment(page);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await expect(page.getByTestId('project-unsaved')).toBeVisible();
    // The moved slider alone counts as unsaved; the applied image is a step of its own.
    await expect(undoButton(page)).toBeEnabled();

    const download = page.waitForEvent('download');
    await page.keyboard.press('ControlOrMeta+s');
    expect((await download).suggestedFilename()).toBe('Bird.kproj');
    await expect(page.getByText('Project saved.')).toBeVisible();
    await expect(page.getByTestId('project-unsaved')).toHaveCount(0);

    // Saving while renaming keeps the name just typed, and works with the menu open.
    await chooseProjectAction(page, 'Rename');
    await field.fill('Kakapo');
    const renamed = page.waitForEvent('download');
    await page.keyboard.press('ControlOrMeta+s');
    expect((await renamed).suggestedFilename()).toBe('Kakapo.kproj');
    await title.click();
    const fromMenu = page.waitForEvent('download');
    await page.keyboard.press('ControlOrMeta+s');
    expect((await fromMenu).suggestedFilename()).toBe('Kakapo.kproj');

    // Phones keep the title above the controls, as their header is full.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('aside').getByTestId('project-menu')).toContainText('Kakapo');
    await expect(page.locator('header').getByTestId('project-menu')).toHaveCount(0);
});

test('@smoke zoom buttons and pinching zoom the 2D image and Fit brings it back', async ({
    page,
}) => {
    await openWithImage(page);
    const value = page.getByTestId('canvas-zoom-value');
    const fit = page.getByTestId('canvas-zoom-fit');
    const percent = async () => Number.parseFloat(await value.innerText());
    await expect(fit).toBeDisabled();
    const fitted = await percent();

    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect.poll(percent).toBeCloseTo(fitted * 1.25, -1);
    await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await expect.poll(percent).toBeCloseTo(fitted / 1.25, -1);
    await fit.click();
    await expect.poll(percent).toBe(fitted);
    await expect(fit).toBeDisabled();

    // Two fingers moving apart to twice the distance double the zoom.
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const session = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', half?: number) =>
        session.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: half
                ? [
                      { x: x - half, y, id: 1 },
                      { x: x + half, y, id: 2 },
                  ]
                : [],
        });
    await touch('touchStart', 50);
    for (const half of [60, 80, 100]) await touch('touchMove', half);
    await touch('touchEnd');
    await expect.poll(percent).toBeCloseTo(fitted * 2, -1);
    await fit.click();
    await expect.poll(percent).toBe(fitted);
});

test('@smoke a finished build offers its download until a setting changes', async ({ page }) => {
    await openWithModel(page);
    const build = page.getByTestId('build-3d-model');
    const downloadButton = page.getByTestId('download-built-model');
    const download = page.waitForEvent('download');
    await downloadButton.click();
    expect((await download).suggestedFilename()).toMatch(/\.3mf$/);

    const pixelSize = page.getByTestId('print-pixel-size');
    const before = await pixelSize.inputValue();
    await pixelSize.fill('0.2');
    await pixelSize.blur();
    await expect(build).toHaveText('Build 3D model');
    await expect(downloadButton).toHaveCount(0);
    await pixelSize.fill(before);
    await pixelSize.blur();
    await expect(downloadButton).toBeVisible();
    await pixelSize.fill('0.2');
    await pixelSize.blur();
    // The browser tab counts along, and says so when nobody is looking.
    await page.evaluate(() => {
        const titles: string[] = [];
        Object.assign(window, { tabTitles: titles });
        new MutationObserver(() => titles.push(document.title)).observe(document.head, {
            childList: true,
            subtree: true,
        });
        document.hasFocus = () => false;
    });
    await build3DModel(page, { timeout: 60_000 });
    await expect(downloadButton).toBeVisible();
    const titles = await page.evaluate(
        () => (window as unknown as { tabTitles: string[] }).tabTitles
    );
    expect(titles.some((title) => /^\d+% · /.test(title))).toBe(true);
    await expect(page).toHaveTitle(/^Ready · /);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page).toHaveTitle(/^Kromacut app/);
});

test('@smoke Layer preview plays the print, and the 2D image can be hidden', async ({ page }) => {
    await openWithModel(page);
    const play = page.getByTestId('layer-preview-play');
    const layer = page.getByTestId('layer-preview-layer');
    const label = /Layer (\d+) of (\d+)/;
    const total = Number((await layer.innerText()).match(label)![2]);
    const shown = async () => Number((await layer.innerText()).match(label)![1]);
    expect(total).toBeGreaterThan(2);
    expect(await shown()).toBe(total);
    await expect(page.getByTestId('layer-preview-filament')).toHaveText('White');

    await play.click();
    await expect(play).toHaveAccessibleName('Pause');
    await expect.poll(shown, { intervals: [20] }).toBeLessThan(total);
    await expect(play).toHaveAccessibleName('Play layers', { timeout: 15_000 });
    expect(await shown()).toBe(total);

    // Moving a handle stops playback where it is put.
    await play.click();
    const top = page.getByRole('slider', { name: 'Preview top layer cutoff', exact: true });
    await top.press('Home');
    await top.press('ArrowRight');
    await expect(play).toHaveAccessibleName('Play layers');
    expect(await shown()).toBe(1);

    const image = page.getByTestId('model-image');
    await expect(image).toBeVisible();
    await page.getByRole('button', { name: 'Hide 2D image' }).click();
    await expect(image).toHaveCount(0);
    const speed = page.getByTestId('layer-preview-speed');
    await speed.click();
    await expect(speed).toHaveAccessibleName('Play speed: 2×');
    await page.reload();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await build3DModel(page, { timeout: 60_000 });
    await expect(speed).toHaveText('2×');
    await expect(page.getByRole('button', { name: 'Show 2D image' })).toBeVisible();
    await expect(image).toHaveCount(0);
});

test('@smoke Results turn on Enhanced color matching and name a shared source once', async ({
    page,
}) => {
    await openWithModel(page);
    await page.getByTestId('preview-view-results').click();
    const results = page.getByTestId('autopaint-results');
    await expect(results.getByTestId('autopaint-results-shared-method')).toHaveText(
        'Source Simulated'
    );
    await expect(
        results.getByTestId('autopaint-results-color').first().getByText('Simulated')
    ).toHaveCount(0);

    // It is on by default, so the report offers it only once it is off.
    await page.getByRole('switch', { name: 'Enhanced color matching', exact: true }).click();
    await results.getByRole('button', { name: 'Turn on Enhanced color matching' }).click();
    await expect(
        page.getByRole('switch', { name: 'Enhanced color matching', exact: true })
    ).toBeChecked();
    await expect(results.getByTestId('autopaint-results-basis-note')).toHaveCount(0, {
        timeout: 60_000,
    });
});

test('@smoke the 3D view jumps, steps, enlarges the image, saves a picture and fills the screen', async ({
    page,
}) => {
    await openWithModel(page);
    const view = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(view('Tilted')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('model-size-width')).toHaveText('6 mm');
    await expect(page.getByTestId('model-size-depth')).toHaveText('4 mm');
    await expect(page.getByTestId('model-size-width')).toBeVisible();
    await view('Top').click();
    await expect(view('Top')).toHaveAttribute('aria-pressed', 'true');

    // Turning the print by hand leaves the chosen view, and Fit returns to it.
    const canvas = (await page.locator('#preview-pane-model canvas').first().boundingBox())!;
    const [x, y] = [canvas.x + canvas.width / 2, canvas.y + canvas.height / 2];
    await page.mouse.move(x, y);
    await expect(page.getByTestId('model-spot')).toContainText(/Layer \d+ of \d+/);
    await page.mouse.down();
    await expect(page.getByTestId('model-spot')).toHaveCount(0);
    await page.mouse.move(x + 80, y, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator('[data-testid^="3d-view-"][aria-pressed="true"]')).toHaveCount(0);
    await page.getByTestId('fit-3d-view').click();
    await expect(view('Top')).toHaveAttribute('aria-pressed', 'true');

    // Double-clicking the model moves closer; double-clicking beside it fits it again.
    const widthLine = async () => {
        const line = page.getByTestId('model-size-labels').locator('path').first();
        return (await line.getAttribute('d'))!.replace(/\.\d+/g, '');
    };
    // Fit glides there; the view is fitted once the line stands still.
    let fitted = '';
    await expect
        .poll(async () => {
            const last = fitted;
            fitted = await widthLine();
            return fitted === last;
        })
        .toBe(true);
    await page.mouse.dblclick(x, y);
    await expect.poll(widthLine).not.toBe(fitted);
    // The small print now fills the pane, so step back to have a spot beside it.
    await page.mouse.wheel(0, 3000);
    await page.mouse.dblclick(canvas.x + 6, y);
    await expect.poll(widthLine).toBe(fitted);

    const layer = page.getByTestId('layer-preview-layer');
    const before = (await layer.textContent())!;
    const forward = view('One layer forward');
    await expect(forward).toBeDisabled();
    await view('One layer back').click();
    await expect(layer).not.toHaveText(before);
    await forward.click();
    await expect(layer).toHaveText(before);
    await expect(page.getByTestId('layer-preview-swap').first()).toBeVisible();

    // Resting the mouse on the print names the spot, until a key turns the view.
    const model = (await page.locator('#preview-pane-model canvas').first().boundingBox())!;
    const spot = page.getByTestId('model-spot');
    await page.mouse.move(model.x + model.width / 2, model.y + model.height * 0.45, { steps: 3 });
    await expect(spot).toContainText(/Layer \d+ of \d+/);
    await page.keyboard.press('1');
    await expect(spot).toHaveCount(0);

    // One layer at a time: both handles stay around the layer the arrows step through.
    const range = () =>
        page
            .getByTestId('layer-preview-range')
            .getByRole('slider')
            .evaluateAll((thumbs) => thumbs.map((x) => Number(x.getAttribute('aria-valuenow'))));
    const [, topHeight] = await range();
    const single = page.getByTestId('layer-preview-single');
    await single.click();
    await expect(single).toHaveAttribute('aria-pressed', 'true');
    const [lastBottom] = await range();
    expect(lastBottom).toBeGreaterThan(0);
    await view('One layer back').click();
    await expect.poll(async () => (await range())[1]).toBeCloseTo(lastBottom, 5);
    await expect(layer).not.toHaveText(before);
    await forward.click();
    await expect(layer).toHaveText(before);
    await single.click();
    await expect.poll(range).toEqual([0, topHeight]);

    // The same from the keyboard. A button clicked before keeps the focus, but Space plays.
    await page.keyboard.press('4');
    await expect(view('Bottom')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('3');
    await expect(view('Front')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(layer).not.toHaveText(before);
    await page.keyboard.press('ArrowRight');
    await expect(layer).toHaveText(before);
    await view('Top').click();
    await page.keyboard.press('Space');
    await expect(view('Pause')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(view('Play layers')).toBeVisible();
    // Reached with Tab, the button is what Space presses.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await expect(view('Front')).toHaveAttribute('aria-pressed', 'true');
    await expect(view('Play layers')).toBeVisible();

    const enlarge = view('Enlarge 2D image');
    await enlarge.click();
    const enlarged = page.getByRole('dialog', { name: '2D image' });
    await expect(enlarged).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(enlarged).toHaveCount(0);
    await expect(enlarge).toBeFocused();

    // The picture holds the drawn model, not an empty frame, and what was asked for beside it.
    const savePicture = async () => {
        const saved = page.waitForEvent('download');
        await page.getByTestId('save-picture-file').click();
        const download = await saved;
        expect(download.suggestedFilename()).toMatch(/^kromacut-3d-.*\.png$/);
        const png = readFileSync(await download.path()).toString('base64');
        return page.evaluate(async (data) => {
            const image = await createImageBitmap(
                await (await fetch(`data:image/png;base64,${data}`)).blob()
            );
            const canvas = new OffscreenCanvas(image.width, image.height);
            const context = canvas.getContext('2d')!;
            context.drawImage(image, 0, 0);
            const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
            return {
                width: image.width,
                colors: new Set(new Uint32Array(pixels.buffer)).size,
                cornerAlpha: pixels[3],
            };
        }, png);
    };
    await view('Save a picture').click();
    const cutOut = await savePicture();
    expect(cutOut.colors).toBeGreaterThan(2);
    expect(cutOut.cornerAlpha).toBe(0);
    await view('Save a picture').click();
    await page.getByRole('switch', { name: 'Transparent background' }).click();
    const plain = await savePicture();
    expect(plain.cornerAlpha).toBe(255);
    // Without a background, the empty space around the model goes too.
    expect(cutOut.width).toBeLessThan(plain.width);
    await view('Save a picture').click();
    await page.getByRole('switch', { name: 'Double resolution' }).click();
    expect((await savePicture()).width).toBe(plain.width * 2);

    const sidebar = page.getByTestId('workspace-sidebar');
    const width = async () =>
        (await page.locator('#preview-pane-model canvas').first().boundingBox())!.width;
    const narrow = await width();
    await view('Full screen').click();
    await expect(sidebar).toBeHidden();
    await expect.poll(width).toBeGreaterThan(narrow + 100);
    await page.keyboard.press('Escape');
    await expect(sidebar).toBeVisible();
    await expect(view('Full screen')).toBeFocused();
    await expect.poll(width).toBe(narrow);
});

test('@smoke keys that 2D and 3D share act only in the open one', async ({ page }) => {
    await openWithModel(page);
    const view = (name: string) => page.getByRole('button', { name, exact: true });
    const layer = page.getByTestId('layer-preview-layer');
    const all = (await layer.textContent())!;
    const measure = page.getByTestId('touchup-tool-measure');
    const zoom = page.getByTestId('canvas-zoom-value');

    // The keys of the 2D tools and zoom do nothing in 3D.
    await page.keyboard.press('2');
    await expect(view('Top')).toHaveAttribute('aria-pressed', 'true');
    for (const key of ['+', '-', '0', 'r', 'b', 'c']) await page.keyboard.press(key);
    await expect(view('Top')).toHaveAttribute('aria-pressed', 'true');
    await view('2D image').click();
    await expect(zoom).not.toHaveText('100%');
    const fitted = await zoom.innerText();
    await expect(measure).toHaveAttribute('aria-pressed', 'false');

    // In 2D, 1 is 100%, Space moves the image and the other 3D keys rest.
    await page.keyboard.press('1');
    await expect(zoom).toHaveText('100%');
    await page.keyboard.press('0');
    await page.keyboard.press('r');
    await expect(measure).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('canvas-preview').hover();
    for (const key of ['Space', 'ArrowLeft', '3', 'f']) await page.keyboard.press(key);
    await expect(zoom).toHaveText(fitted);
    await expect(measure).toHaveAttribute('aria-pressed', 'true');

    // Back in 3D nothing moved, and the open 2D tool takes no key.
    await view('3D model').click();
    await expect(view('Top')).toHaveAttribute('aria-pressed', 'true');
    await expect(layer).toHaveText(all);
    await expect(view('Play layers')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(view('Pause')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(view('Play layers')).toBeVisible();
    await page.keyboard.press('1');
    await expect(view('Tilted')).toHaveAttribute('aria-pressed', 'true');
    await view('2D image').click();
    await expect(measure).toHaveAttribute('aria-pressed', 'true');
    await expect(zoom).toHaveText(fitted);
});

test.describe('with touch', () => {
    test.use({ hasTouch: true });
    test('@smoke a double tap on the 3D model moves closer', async ({ page }) => {
        await openWithModel(page);
        await page.getByRole('button', { name: 'Top', exact: true }).click();
        const width = page.getByTestId('model-size-labels').locator('path').first();
        const line = async () => (await width.getAttribute('d'))!.replace(/\.\d+/g, '');
        let fitted = '';
        await expect
            .poll(async () => {
                const last = fitted;
                fitted = await line();
                return fitted === last;
            })
            .toBe(true);
        const pane = (await page.locator('#preview-pane-model canvas').first().boundingBox())!;
        const [x, y] = [pane.x + pane.width / 2, pane.y + pane.height / 2];
        // `touchscreen.tap` waits for the page, which draws slowly without a graphics card: the
        // second tap would come too late for a double tap.
        const touch = await page.context().newCDPSession(page);
        const send = (type: 'touchStart' | 'touchEnd') =>
            touch.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: type === 'touchStart' ? [{ x, y }] : [],
            });
        await Promise.all([
            send('touchStart'),
            send('touchEnd'),
            send('touchStart'),
            send('touchEnd'),
        ]);
        await expect.poll(line).not.toBe(fitted);
    });
});

test('@smoke the 2D image fills the screen, and Escape closes an open tool first', async ({
    page,
}) => {
    await openWithImage(page);
    const sidebar = page.getByTestId('workspace-sidebar');
    const button = page.getByTestId('full-screen-canvas');
    await expect(button).toHaveAccessibleName('Full screen');
    await button.click();
    await expect(sidebar).toBeHidden();
    await expect(button).toHaveAccessibleName('Exit full screen');
    await expect(page.getByTestId('canvas-zoom-fit')).toBeDisabled();

    const brush = page.getByRole('button', { name: 'Brush', exact: true });
    await page.keyboard.press('b');
    await expect(brush).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(brush).toHaveAttribute('aria-pressed', 'false');
    await expect(sidebar).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(sidebar).toBeVisible();
    await expect(button).toBeFocused();
});

test('@smoke on phones the picture can be dragged taller, and stays so', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWithImage(page);
    const handle = page.getByRole('separator', { name: 'Preview height' });
    const top = async () => (await handle.boundingBox())!.y;
    const usual = await top();
    const drag = async (by: number) => {
        const { x, y, width, height } = (await handle.boundingBox())!;
        await page.mouse.move(x + width / 2, y + height / 2);
        await page.mouse.down();
        await page.mouse.move(x + width / 2, y + height / 2 + by, { steps: 5 });
        await page.mouse.up();
    };
    await drag(100);
    await expect.poll(top).toBeCloseTo(usual + 100, 0);
    // The controls keep some room however far it goes.
    await drag(600);
    await expect(page.getByTestId('workspace-sidebar')).toBeInViewport({ ratio: 1 });
    await handle.press('ArrowUp');
    const set = await top();
    // The image comes back with the session, once that is saved.
    await expect.poll(async () => (await storedImageSession(page))?.record ?? null).not.toBeNull();
    await page.reload();
    await expect(page.getByTestId('canvas-zoom')).toBeVisible();
    await expect.poll(top).toBeCloseTo(set, 0);
    await handle.dblclick();
    await expect.poll(top).toBeCloseTo(usual, 0);
});

test('@smoke phones open Results on request, with the whole screen for them', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWithImage(page);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(TWO_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('preview-view-results')).toBeVisible({ timeout: 90_000 });
    // The settings and the build button stay in view when the first result arrives.
    await expect(page.getByTestId('autopaint-results')).toBeHidden();
    await build3DModel(page, { timeout: 60_000 });

    await page.getByTestId('preview-view-results').click();
    const pane = (await page.getByTestId('autopaint-results-pane').boundingBox())!;
    expect(pane.height).toBeGreaterThan(600);
    await expect(page.getByTestId('project-menu')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('download-3d-model')).toBeInViewport({ ratio: 1 });
    // View buttons are for the model only.
    await expect(page.getByTestId('preview-render-mode-trigger')).toHaveCount(0);
    await page.getByTestId('preview-view-model').click();
    await expect(page.getByTestId('build-3d-model')).toBeVisible();
});

test('@smoke Results colors sort by the worst match and remember it', async ({ page }) => {
    await openWithModel(page);
    await page.getByTestId('preview-view-results').click();
    const errors = async () =>
        (await page.getByTestId('autopaint-results-color').allInnerTexts()).map((text) =>
            Number(/ΔE ([\d.]+)/.exec(text)![1])
        );
    const worst = page.getByRole('button', { name: 'Worst match', exact: true });
    await worst.click();
    const sorted = await errors();
    expect(sorted).toEqual([...sorted].sort((a, b) => b - a));
    await page.reload();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(worst).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 });
});

test('@smoke canceling a build brings the previous model back, ready to download', async ({
    page,
}) => {
    // Hold mesh builds in flight while the flag is set, however fast the machine is.
    await page.addInitScript(() => {
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
            const message = args[0] as { type?: string; settings?: unknown } | null;
            const held = (window as unknown as { __holdBuilds?: boolean }).__holdBuilds;
            if (held && message?.type === 'build') return;
            (send as (...args: unknown[]) => void).apply(this, args);
        } as typeof send;
    });
    const holdBuilds = (held: boolean) =>
        page.evaluate((held) => Object.assign(window, { __holdBuilds: held }), held);
    await openWithImage(page);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(TWO_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('autopaint-results')).toBeVisible({ timeout: 90_000 });

    // Without a model yet, canceling goes back to the empty view.
    await holdBuilds(true);
    const build = page.getByTestId('build-3d-model');
    const cancel = page.getByTestId('progress-cancel');
    await build.click();
    await cancel.click();
    await expect(page.getByTestId('empty-3d-hint')).toBeVisible();
    await expect(build).toBeFocused();
    await holdBuilds(false);
    await build3DModel(page, { timeout: 60_000 });

    const downloadStl = async () => {
        const download = page.waitForEvent('download');
        await page.getByTestId('download-3d-model').click();
        await page.getByTestId('download-stl').click();
        return readFileSync(await (await download).path());
    };
    const size = page.getByTestId('model-size');
    const builtSize = (await size.textContent())!;
    const builtStl = await downloadStl();

    await page.getByLabel('Pixel size').fill('0.3');
    await holdBuilds(true);
    await build.click();
    await expect(size).toHaveCount(0);
    await cancel.click();
    await expect(size).toHaveText(builtSize);
    expect((await downloadStl()).equals(builtStl)).toBe(true);

    await holdBuilds(false);
    await build3DModel(page, { timeout: 60_000 });
    await expect(size).not.toHaveText(builtSize);
});

test('@smoke a rebuild that ends before the page redraws still offers its download', async ({
    page,
}) => {
    // Holds back React's next draw, as a busy page does.
    await page.addInitScript(() => {
        const { postMessage } = MessagePort.prototype;
        MessagePort.prototype.postMessage = function (this: MessagePort, ...message: [unknown]) {
            if (!document.documentElement.dataset.busy) return postMessage.apply(this, message);
            setTimeout(() => postMessage.apply(this, message), 1000);
        } as typeof postMessage;
    });
    await openWithModel(page);
    const download = page.getByTestId('download-built-model');
    await expect(download).toBeVisible();
    await page.evaluate(() => {
        document.documentElement.dataset.busy = 'true';
    });
    await page.getByRole('button', { name: 'Rebuild', exact: true }).click();
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
        delete document.documentElement.dataset.busy;
    });
    await expect(download).toBeVisible();
});
