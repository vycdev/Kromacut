import { expect, test, type Locator, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { build3DModel } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { renderRectsPng, uploadRectsPng } from './helpers/testImages';
import { initAppStorage } from './helpers/workspace';

/** Opens 3D with a picture: two blocks, or a busy one whose build takes many steps. */
async function open3D(page: Page, busy = false, storage: Record<string, string> = {}) {
    await initAppStorage(page, {
        storage: { 'kromacut.language.v1': 'en', ...storage },
        e2eHook: true,
    });
    await page.goto('/app');
    if (busy) {
        const buffer = await renderRectsPng(page, 320, 320, [
            [0, 0, 320, 320, '#ffffff'],
            ...Array.from({ length: 30_000 }, (_, i) => {
                // Scattered specks, the same in every run.
                const speck = Math.imul(i, 2654435761) >>> 8;
                return [speck % 320, (speck >> 9) % 320, 1, 1, '#202020'] as const;
            }),
        ]);
        await page
            .getByTestId('image-file-input')
            .setInputFiles({ name: 'busy.png', mimeType: 'image/png', buffer });
    } else {
        await uploadRectsPng(page, 'scene.png', 60, 40, [
            [0, 0, 36, 40, '#202020'],
            [36, 0, 24, 40, '#d8d8d8'],
        ]);
    }
    await expect(page.getByTestId('canvas-zoom')).toBeVisible();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
}

const sceneCanvas = (page: Page) => page.locator('canvas[data-engine^="three.js"]');

/** Whether both top corners of a message can be seen, also where others ignore the pointer. */
const uncovered = (message: Locator) =>
    message.evaluate((element) => {
        document
            .querySelectorAll<HTMLElement>('[data-covers-model]')
            .forEach((label) => (label.style.pointerEvents = 'auto'));
        const { left, right, top } = element.getBoundingClientRect();
        return [left + 8, right - 8].every((x) =>
            element.contains(document.elementFromPoint(x, top + 8))
        );
    });

/** Drawing buffer pixels per CSS pixel. */
const sharpness = (page: Page) =>
    sceneCanvas(page).evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth);

test('@smoke the 3D preview stays sharp when the window moves to a denser screen', async ({
    page,
}) => {
    await open3D(page);
    await build3DModel(page, { timeout: 60_000 });
    expect(await sharpness(page)).toBeCloseTo(1, 1);
    const screen = await page.context().newCDPSession(page);
    for (const deviceScaleFactor of [2, 1]) {
        await screen.send('Emulation.setDeviceMetricsOverride', {
            width: 1440,
            height: 1000,
            deviceScaleFactor,
            mobile: false,
        });
        await expect.poll(() => sharpness(page)).toBeCloseTo(deviceScaleFactor, 1);
    }
});

for (const worker of [true, false]) {
    test(`@smoke a wireframe build ${worker ? '' : 'without the mesh worker '}finishes in a hidden tab`, async ({
        page,
    }) => {
        await page.addInitScript((worker) => {
            // The tab hides, and so gets no more animation frames, right after Build is clicked.
            let isHidden = false;
            const hidden = () => isHidden;
            window.addEventListener('click', (event) => {
                if (!(event.target as Element).closest('[data-testid="build-3d-model"]')) return;
                isHidden = true;
                document.dispatchEvent(new Event('visibilitychange'));
            });
            const requestFrame = window.requestAnimationFrame.bind(window);
            window.requestAnimationFrame = (callback) =>
                requestFrame((time) => {
                    if (!hidden()) callback(time);
                });
            Object.defineProperty(document, 'hidden', { get: hidden });
            if (worker) return;
            const RealWorker = window.Worker;
            window.Worker = class extends RealWorker {
                constructor(url: string | URL, options?: WorkerOptions) {
                    if (String(url).includes('meshBuild')) throw new Error('blocked');
                    super(url, options);
                }
            };
        }, worker);
        const warnings: string[] = [];
        page.on('console', (message) => warnings.push(message.text()));
        await open3D(page, true, { 'kromacut:3d-preview-mode': 'wireframe' });
        await build3DModel(page, { timeout: 60_000 });
        const builtOnPage = warnings.some((text) => text.includes('building on the page'));
        expect(builtOnPage).toBe(!worker);
    });
}

test('@smoke a lost graphics context explains itself, and the model comes back with it', async ({
    page,
}) => {
    await open3D(page);
    await build3DModel(page, { timeout: 60_000 });
    const sizeLines = page.getByTestId('model-size-labels');
    await expect(sizeLines).toBeVisible();
    const extension = await sceneCanvas(page).evaluateHandle(
        (canvas: HTMLCanvasElement) =>
            canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    );
    await extension.evaluate((context) => context.loseContext());
    const notice = page.getByTestId('preview-failure');
    await expect(notice).toContainText('3D preview unavailable');
    // Neither the toolbar nor the model's labels cover it, and no size lines float around.
    expect(await uncovered(notice)).toBe(true);
    await expect(page.getByTestId('model-size')).toHaveCount(0);
    // Browsers paint a lost canvas white, which glares in the dark theme.
    await expect(sceneCanvas(page)).toBeHidden();
    await expect(sizeLines).toHaveCount(0);

    await extension.evaluate((context) => context.restoreContext());
    await expect(notice).toHaveCount(0);
    await expect(sizeLines).toBeVisible();
    await expect(page.getByTestId('model-size')).toBeVisible();
    await expect(sceneCanvas(page)).toBeVisible();

    // A build that fails meanwhile is reported too, not hidden behind the first message.
    await extension.evaluate((context) => context.loseContext());
    await expect(notice).toBeVisible();
    await page.evaluate(() => {
        CanvasRenderingContext2D.prototype.getImageData = () => {
            throw new RangeError('Out of memory');
        };
    });
    await page.getByTestId('build-3d-model').click();
    const failure = page.getByTestId('model-build-error');
    await expect(failure).toContainText('3D model could not be built');
    expect(await uncovered(failure)).toBe(true);
    expect(await uncovered(notice)).toBe(true);
    // On a small phone both still fit in the pane, scrolling if they must.
    await page.setViewportSize({ width: 320, height: 568 });
    await failure.getByText('Not enough memory').scrollIntoViewIfNeeded();
    await expect(failure.getByText('Not enough memory')).toBeInViewport({ ratio: 0.9 });
});

test('@smoke the view buttons fit a small phone in every language', async ({ page }) => {
    await open3D(page);
    await build3DModel(page, { timeout: 60_000 });
    await page.setViewportSize({ width: 320, height: 568 });
    const player = page.getByRole('group', { name: 'Layer preview', exact: true });
    const buttons = page.getByTestId(/^3d-view-/);
    for (const language of readdirSync('src/locales')) {
        const file = `src/locales/${language}/printing.json`;
        const { view } = JSON.parse(readFileSync(file, 'utf8')).threeDView;
        // Changing the language would drop the model, so only the names change.
        await buttons.evaluateAll(
            (all, view) =>
                all.forEach((button) => {
                    button.textContent = view[button.dataset.testid!.replace('3d-view-', '')];
                }),
            view
        );
        // The buttons change size with a short transition.
        await expect(async () => {
            const playerTop = (await player.boundingBox())!.y;
            for (const button of await buttons.all()) {
                const box = (await button.boundingBox())!;
                expect(box.x, language).toBeGreaterThan(0);
                expect(box.y + box.height, language).toBeLessThan(playerTop);
                const lines = await button.evaluate((element) => {
                    const text = document.createRange();
                    text.selectNodeContents(element);
                    return text.getClientRects().length;
                });
                expect(lines, language).toBe(1);
            }
        }).toPass({ timeout: 5_000 });
    }
});
