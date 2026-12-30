import { expect, test, type Locator, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { build3DModel } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { renderRectsPng, uploadRectsPng } from './helpers/testImages';
import { importFilamentProfile, initAppStorage, openAutoPaintTab } from './helpers/workspace';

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

/** What the wireframe view draws, in the order of the model's layers. */
const wireframeLines = (page: Page) =>
    page.evaluate(() => {
        interface Drawn {
            name: string;
            uuid: string;
            visible: boolean;
            children: Drawn[];
            parent: Drawn;
            geometry: { attributes: { position: { count: number } } };
            material: { color: { getHexString(): string } };
        }
        const model = (window as unknown as { __KROMACUT_LAST_MESH: Drawn }).__KROMACUT_LAST_MESH;
        const overlay = model.parent.children.find(
            ({ name }) => name === 'KromacutPreviewWireframe'
        );
        return {
            layers: model.children.length,
            lines: (overlay?.children ?? []).map(({ uuid, visible, geometry, material }) => ({
                id: uuid,
                visible,
                points: geometry.attributes.position.count,
                color: material.color.getHexString(),
            })),
        };
    });

test('@smoke changing the preview colors recolors the wireframe without finding its edges again', async ({
    page,
}) => {
    await initAppStorage(page, { storage: { 'kromacut.language.v1': 'en' }, e2eHook: true });
    await page.goto('/app');
    // The filament stacked for this orange differs from the blended color.
    await uploadRectsPng(page, 'blend.png', 60, 40, [
        [0, 0, 36, 40, '#b05a2a'],
        [36, 0, 24, 40, '#d8d8d8'],
    ]);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, 'tests/assets/filament-profiles/8_Colors.kapp');
    await build3DModel(page, { timeout: 60_000 });

    await page.getByTestId('preview-render-mode-trigger').click();
    await page.getByTestId('preview-render-mode-wireframe').locator('..').click();
    const drawn = () => wireframeLines(page).then(({ layers, lines }) => layers - lines.length);
    await expect.poll(drawn).toBe(0);
    const blended = (await wireframeLines(page)).lines;
    expect(blended.every(({ visible, points }) => visible && points > 0)).toBe(true);

    const choose = async (mode: string) => {
        await page.getByTestId('preview-color-mode-trigger').click();
        await page.getByTestId(`preview-color-mode-${mode}`).locator('..').click();
    };
    const colors = () =>
        wireframeLines(page).then(({ lines }) => lines.map(({ color }) => color).join());
    const blendedColors = await colors();
    await choose('physical');
    await expect.poll(colors).not.toBe(blendedColors);
    const physical = (await wireframeLines(page)).lines;
    expect(physical.map(({ id }) => id)).toEqual(blended.map(({ id }) => id));
    await choose('simulated');
    await expect.poll(async () => (await wireframeLines(page)).lines).toEqual(blended);
});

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

test('@smoke the 3D preview draws only what changed, and never shows an old picture', async ({
    page,
}) => {
    await page.addInitScript(() => {
        const counter = window as unknown as { draws: number };
        counter.draws = 0;
        const { clear } = WebGL2RenderingContext.prototype;
        WebGL2RenderingContext.prototype.clear = function (mask) {
            counter.draws++;
            clear.call(this, mask);
        };
    });
    await open3D(page);
    await build3DModel(page, { timeout: 60_000 });
    const draws = () => page.evaluate(() => (window as unknown as { draws: number }).draws);
    /** Waits for glides and damping to end, after which nothing may be drawn. */
    const settle = async () => {
        let last = -1;
        await expect
            .poll(
                async () => {
                    const before = last;
                    last = await draws();
                    return last === before;
                },
                { intervals: [300] }
            )
            .toBe(true);
    };
    const canvas = sceneCanvas(page);
    const box = (await canvas.boundingBox())!;
    const center = [box.x + box.width / 2, box.y + box.height / 2] as const;
    const chooseInViewMenu = async (testId: string) => {
        await page.getByTestId('preview-render-mode-trigger').click();
        await page.getByTestId(testId).click({ force: true });
        await page.keyboard.press('Escape');
    };
    let last = '';
    const steps: Record<string, () => Promise<void>> = {
        build: async () => {},
        drag: async () => {
            await page.mouse.move(...center);
            await page.mouse.down();
            await page.mouse.move(center[0] + 120, center[1] - 40, { steps: 5 });
            await page.mouse.up();
        },
        zoom: async () => {
            await page.mouse.move(...center);
            await page.mouse.wheel(0, 400);
        },
        'quick view': () => page.getByTestId('3d-view-front').click(),
        height: () => chooseInViewMenu('relief-scale-3'),
        wireframe: () => chooseInViewMenu('preview-render-mode-wireframe'),
        layer: () => page.getByTestId('layer-preview-back').click(),
        camera: () => page.getByRole('button', { name: /orthographic camera/i }).click(),
        theme: () => page.evaluate(() => void document.documentElement.classList.toggle('dark')),
        'back from 2D': async () => {
            await page.getByRole('button', { name: '2D image', exact: true }).click();
            await page.setViewportSize({ width: 1300, height: 900 });
            await page.getByRole('button', { name: '3D model', exact: true }).click();
        },
        rebuild: () => build3DModel(page, { timeout: 60_000 }).then(() => {}),
    };
    for (const [name, step] of Object.entries(steps)) {
        await test.step(name, async () => {
            await step();
            // The pointer names the spot under it, which draws one pixel to find out.
            await page.mouse.move(2, 2);
            await settle();
            const shown = (await canvas.screenshot()).toString('base64');
            expect(shown === last, 'the step changes the picture').toBe(false);
            const idle = await draws();
            await page.waitForTimeout(500);
            expect(await draws()).toBe(idle);
            // This event redraws whatever the scene holds now.
            await canvas.dispatchEvent('webglcontextrestored');
            await expect.poll(draws).toBeGreaterThan(idle);
            await settle();
            last = (await canvas.screenshot()).toString('base64');
            expect(shown === last, 'a redraw shows the same picture').toBe(true);
        });
    }
});

test('@smoke stopping the camera on its way to a view no longer shows that view as chosen', async ({
    page,
}) => {
    await open3D(page);
    await build3DModel(page, { timeout: 60_000 });
    const box = (await sceneCanvas(page).boundingBox())!;
    const front = page.getByTestId('3d-view-front');
    // A slow machine may press only after the short glide has ended, where Front is right.
    await expect(async () => {
        await page.getByTestId('3d-view-top').click();
        await page.waitForTimeout(600);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await front.evaluate((button: HTMLElement) => button.click());
        await page.mouse.down();
        await page.mouse.up();
        await expect(front).toHaveAttribute('aria-pressed', 'false', { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
});
