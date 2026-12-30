import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { pixelChecksum } from '../../src/lib/historySteps';
import { makeRectsPngFile } from './helpers/testImages';
import {
    canvasSize,
    chooseProjectAction,
    redoButton,
    resizeToHalf,
    undoButton,
} from './helpers/workspace';

// Large enough to be rebuilt in memory, with workers encoding the steps.
const WIDTH = 1200;
const HEIGHT = 900;
const TURNS = [
    'rotateRight',
    'flipHorizontal',
    'half',
    'flipVertical',
    'rotateLeft',
    'flipHorizontal',
    'rotateRight',
    'flipVertical',
];

/** An image of noise, opaque or with every alpha from 0 to 255. */
async function noiseFile(page: Page, partialAlpha: boolean) {
    const base64 = await page.evaluate(
        ({ width, height, partialAlpha }) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d')!;
            const image = ctx.createImageData(width, height);
            let seed = 7;
            for (let i = 0; i < image.data.length; i++) {
                seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
                image.data[i] = i % 4 === 3 && !partialAlpha ? 255 : seed >>> 16;
            }
            ctx.putImageData(image, 0, 0);
            return canvas.toDataURL('image/png').split(',')[1];
        },
        { width: WIDTH, height: HEIGHT, partialAlpha }
    );
    return { name: 'noise.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

/** The size and a hash of the 2D view. It can be scaled down; checksums cover the full image. */
const shownImage = (page: Page) =>
    page
        .getByTestId('image-dropzone')
        .locator('canvas')
        .first()
        .evaluate((canvas: HTMLCanvasElement) => {
            const { data } = canvas
                .getContext('2d')!
                .getImageData(0, 0, canvas.width, canvas.height);
            let hash = 0x811c9dc5;
            for (let i = 0; i < data.length; i++)
                hash = Math.imul(hash ^ data[i], 0x01000193) >>> 0;
            return `${canvas.width}x${canvas.height}:${hash}`;
        });

async function openProject(page: Page, buffer: Buffer) {
    await page.goto('/app');
    await page
        .getByTestId('project-file-input')
        .setInputFiles({ name: 'undo.kproj', mimeType: 'application/zip', buffer });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(undoButton(page)).toBeEnabled();
}

/** Edits an image, saves the project, and returns it with the image each step showed. */
async function editedProject(page: Page, partialAlpha: boolean) {
    await page.goto('/app');
    await page.getByTestId('image-file-input').setInputFiles(await noiseFile(page, partialAlpha));
    await expect(canvasSize(page, `${WIDTH} × ${HEIGHT} px`)).toBeVisible();
    const shown = [await shownImage(page)];
    for (const turn of TURNS) {
        if (turn === 'half') {
            await resizeToHalf(page);
        } else {
            await page.getByTestId('turn-image-menu').click();
            await page.getByTestId(`turn-image-${turn}`).click();
            await page.keyboard.press('Escape');
        }
        await expect.poll(() => shownImage(page)).not.toBe(shown.at(-1));
        // The redraw of the new size can come before its pixels.
        await expect(undoButton(page)).toBeEnabled();
        await page.waitForTimeout(150);
        shown.push(await shownImage(page));
    }
    const download = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    return { file: await readFile((await (await download).path())!), shown };
}

/** Counts the images the page decodes and encodes from here on; workers are not counted. */
const countImageWork = (page: Page) =>
    page.evaluate(() => {
        const work = { decodes: 0, encodes: 0 };
        Object.assign(window, { imageWork: work });
        const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
        Object.defineProperty(HTMLImageElement.prototype, 'src', {
            ...src,
            set(value: string) {
                if (String(value).startsWith('blob:')) work.decodes++;
                src.set!.call(this, value);
            },
        });
        const createBitmap = window.createImageBitmap;
        window.createImageBitmap = ((source: ImageBitmapSource, ...rest: []) => {
            if (source instanceof Blob) work.decodes++;
            return createBitmap(source, ...rest);
        }) as typeof createImageBitmap;
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args) {
            work.encodes++;
            toBlob.apply(this, args);
        };
    });

for (const partialAlpha of [false, true]) {
    test(`@smoke saved undo steps rebuild exactly (${partialAlpha ? 'half-transparent' : 'opaque'})`, async ({
        page,
        browserName,
    }) => {
        test.skip(
            partialAlpha && browserName === 'firefox',
            'Firefox changes half-transparent pixels when a project is saved'
        );
        test.setTimeout(120_000);
        const { file, shown } = await editedProject(page, partialAlpha);
        const expectShown = (step: number) =>
            expect.poll(() => shownImage(page)).toBe(shown.at(step));
        await openProject(page, file);
        await expectShown(-1);

        await countImageWork(page);
        const workers = page.workers().length;
        // Clicks during the rebuild do nothing, so this undoes one step.
        await undoButton(page).evaluate((button: HTMLButtonElement) => {
            for (let i = 0; i < 5; i++) button.click();
        });
        await expect(redoButton(page)).toBeEnabled();
        await expectShown(-2);
        const work = await page.evaluate(
            () =>
                (window as unknown as { imageWork: { decodes: number; encodes: number } }).imageWork
        );
        if (partialAlpha || browserName === 'firefox') {
            // Made one after the other through each step's PNG.
            expect(work.encodes).toBeGreaterThanOrEqual(TURNS.length - 1);
        } else {
            // Seven steps were rebuilt: one decode of the first image, two of the next step to
            // undo, and two or three to check and show the result, which the page encodes. A
            // decode and an encode per step made the first Undo slow.
            expect(work.decodes).toBeLessThanOrEqual(6);
            expect(work.encodes).toBe(1);
        }
        // Every worker ends with the step it made.
        expect(page.workers().length).toBeLessThanOrEqual(workers);

        // Every other step is ready too, so no more is rebuilt, and each shows what the edit did.
        for (let step = shown.length - 3; step >= 0; step--) {
            await undoButton(page).click();
            await expectShown(step);
        }
        await expect(undoButton(page)).toBeDisabled();
        for (let step = 1; step < shown.length; step++) {
            await redoButton(page).click();
            await expectShown(step);
        }
        // Every rebuilt step matched the checksum of the edit itself.
        await expect(page.getByTestId('history-notice')).toHaveCount(0);

        // Undo, then a new edit: it builds on the rebuilt step.
        await undoButton(page).click();
        await expectShown(-2);
        await page.getByTestId('turn-image-menu').click();
        await page.getByTestId('turn-image-flipVertical').click();
        await expectShown(-1);
        await expect(redoButton(page)).toBeDisabled();
    });
}

test('@smoke undo steps still rebuild when their encoding worker cannot run', async ({ page }) => {
    test.setTimeout(120_000);
    const { file, shown } = await editedProject(page, false);
    await page.route(/historyImage/, (route) => route.abort());
    await openProject(page, file);
    await undoButton(page).click();
    await expect.poll(() => shownImage(page)).toBe(shown.at(-2));
    await undoButton(page).click();
    await expect.poll(() => shownImage(page)).toBe(shown.at(-3));
    await expect(page.getByTestId('history-notice')).toHaveCount(0);
});

// A canvas can lose its pixels without an error, for example when memory runs out.
for (const [fault, script] of [
    ['draws nothing', 'OffscreenCanvasRenderingContext2D.prototype.putImageData = () => {};'],
    [
        'goes blank before it is encoded',
        `const encode = OffscreenCanvas.prototype.convertToBlob;
        OffscreenCanvas.prototype.convertToBlob = function (options) {
            this.getContext('2d').clearRect(0, 0, this.width, this.height);
            return encode.call(this, options);
        };`,
    ],
]) {
    test(`@smoke undo steps are not blank when the canvas of their worker ${fault}`, async ({
        page,
        browserName,
    }) => {
        test.setTimeout(120_000);
        const { file, shown } = await editedProject(page, false);
        let broken = 0;
        await page.route(/historyImage/, async (route) => {
            const response = await route.fetch();
            broken++;
            await route.fulfill({ response, body: `${script}\n${await response.text()}` });
        });
        await openProject(page, file);
        for (let step = shown.length - 2; step >= 0; step--) {
            await undoButton(page).click();
            await expect.poll(() => shownImage(page)).toBe(shown.at(step));
        }
        await expect(page.getByTestId('history-notice')).toHaveCount(0);
        // Firefox rebuilds without the worker.
        if (browserName !== 'firefox') expect(broken).toBeGreaterThan(0);
    });
}

/** A project whose undo steps are `images[0]` and then `steps`. */
function projectWith(images: Buffer[], steps: object[]) {
    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: { name: 'Undo' } })
    );
    archive.file('image.png', images[0]);
    images.forEach((image, index) => archive.file(`images/${index}.png`, image));
    archive.file(
        'history.json',
        JSON.stringify({
            format: 'kromacut-history',
            version: 1,
            appVersion: '9.0.0',
            past: [{ kind: 'image', image: 0 }, ...steps],
            future: [],
        })
    );
    return archive.generateAsync({ type: 'nodebuffer' });
}

test('@smoke rebuilt marks keep the image before them', async ({ page }) => {
    await page.goto('/app');
    const plain = await makeRectsPngFile(page, 'plain.png', WIDTH, HEIGHT, [
        [0, 0, WIDTH, HEIGHT, '#8848B1'],
    ]);
    // A mark's own pixels are not used, so another color here would show if they were.
    const patch = await makeRectsPngFile(page, 'patch.png', 1, 1, [[0, 0, 1, 1, '#30A060']]);
    const checksum = (width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        new Uint32Array(data.buffer).fill(0xffb14888);
        return pixelChecksum({ data, width, height });
    };
    const [upright, turned] = [await checksum(WIDTH, HEIGHT), await checksum(HEIGHT, WIDTH)];
    const mark = { kind: 'patch', x: 0, y: 0, image: 1, mark: true };
    await openProject(
        page,
        await projectWith(
            [plain.buffer, patch.buffer],
            [
                { ...mark, checksum: upright },
                { kind: 'op', op: { type: 'rotateRight' }, checksum: turned },
                { ...mark, checksum: turned },
                { ...mark, checksum: turned },
                { kind: 'op', op: { type: 'flipVertical' }, checksum: turned },
            ]
        )
    );
    await undoButton(page).click();
    await expect(canvasSize(page, `${HEIGHT} × ${WIDTH} px`)).toBeVisible();
    for (let i = 0; i < 5; i++) {
        await expect(undoButton(page)).toBeEnabled();
        await undoButton(page).click();
    }
    await expect(undoButton(page)).toBeDisabled();
    await expect(canvasSize(page, `${WIDTH} × ${HEIGHT} px`)).toBeVisible();
    await expect(page.getByTestId('history-notice')).toHaveCount(0);
});

test('@smoke a damaged undo step goes with the steps after it, and the ones before stay', async ({
    page,
}) => {
    await page.goto('/app');
    const { buffer } = await makeRectsPngFile(page, 'base.png', WIDTH, HEIGHT, [
        [0, 0, WIDTH, HEIGHT, '#8848B1'],
        [0, 0, 300, 300, '#30A060'],
    ]);
    const op = (value: object) => ({ kind: 'op', op: value, checksum: '0'.repeat(32) });
    const notice = page.getByTestId('history-notice');
    await openProject(
        page,
        await projectWith(
            [buffer],
            [
                op({ type: 'rotateRight' }),
                op({ type: 'crop', x: 0, y: 0, width: 900, height: 1150 }),
                op({ type: 'crop', x: 25, y: 0, width: 900, height: 1150 }),
                op({ type: 'flipVertical' }),
            ]
        )
    );
    await undoButton(page).click();
    await expect(notice).toHaveText(/\(2\)/);
    await expect(canvasSize(page, '900 × 1150 px')).toBeVisible();
    await undoButton(page).click();
    await expect(canvasSize(page, '900 × 1200 px')).toBeVisible();
    await undoButton(page).click();
    await expect(undoButton(page)).toBeDisabled();

    // Steps that rebuild to other pixels than the saved ones are kept, with a warning.
    await openProject(
        page,
        await projectWith([buffer], [op({ type: 'rotateRight' }), op({ type: 'flipVertical' })])
    );
    await undoButton(page).click();
    await expect(canvasSize(page, '900 × 1200 px')).toBeVisible();
    await expect(notice).toContainText('9.0.0');
});
