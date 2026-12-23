import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { Group, Mesh } from 'three';
import JSZip from 'jszip';
import { decodeProject } from '../../src/lib/projectFile';
import { FILAMENT_LIBRARY_ID } from '../../src/lib/reservedIds';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import { dropFile, makeRectsPngFile } from './helpers/testImages';
import {
    canvasSize,
    initAppStorage,
    openAutoPaintTab,
    openProjectArchive,
    redoButton,
    swatchTitles,
    undoButton,
    chooseProjectAction,
    renameProject,
    resizeToHalf,
} from './helpers/workspace';
import { build3DModel } from './helpers/model3d';
import { storedAutoPaint } from './helpers/appStorage';
import { downloadedPalette, routeCommunityCatalog } from './helpers/community';
import { chooseManualPaint } from './helpers/paintMode';

/** The swatches and a hash of the 2D preview, which together pin the image a step shows. */
const imageState = async (page: Page) => ({
    swatches: await swatchTitles(page),
    pixels: await page
        .getByTestId('image-dropzone')
        .locator('canvas')
        .first()
        .evaluate((canvas: HTMLCanvasElement) => {
            const data = canvas
                .getContext('2d')!
                .getImageData(0, 0, canvas.width, canvas.height).data;
            let hash = 0x811c9dc5;
            for (let i = 0; i < data.length; i++)
                hash = Math.imul(hash ^ data[i], 0x01000193) >>> 0;
            return `${canvas.width}x${canvas.height}:${hash}`;
        }),
});

/** The image state once two reads a frame apart agree, so a redraw in progress is not taken. */
async function settledImageState(page: Page) {
    let previous = await imageState(page);
    for (let attempt = 0; attempt < 20; attempt++) {
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
        const next = await imageState(page);
        if (JSON.stringify(next) === JSON.stringify(previous)) return next;
        previous = next;
    }
    return previous;
}

const image = (page: Page, width: number, height: number) =>
    makeRectsPngFile(page, 'fixture.png', width, height, [[0, 0, width, height, '#8848B1']]);

test('@smoke projects save the working image and settings and restore without changing print defaults', async ({
    page,
}) => {
    const key = 'kromacut:3d-print-settings';
    await page.addInitScript(() =>
        localStorage.setItem(
            'kromacut:3d-print-settings',
            JSON.stringify({
                layerHeight: 0.18,
                slicerFirstLayerHeight: 0.24,
                pixelSize: 0.13,
                smoothMeshingStrength: 'none',
            })
        )
    );
    await page.goto('/app');
    const input = page.getByTestId('image-file-input');
    await input.setInputFiles(await image(page, 23, 17));
    await expect(canvasSize(page, '23 × 17 px')).toBeVisible();
    await renameProject(page, 'Round trip');
    await page.locator('#final-colors').fill('9');
    await page.locator('#final-colors').blur();

    const downloadPromise = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('Round trip.kproj');
    const bytes = await readFile((await download.path())!);
    const stored = await decodeProject(new Blob([new Uint8Array(bytes)]));
    expect(stored.state.quantize.finalColors).toBe(9);
    expect(stored.state.print.pixelSize).toBe(0.13);

    await input.setInputFiles(await image(page, 11, 9));
    await expect(canvasSize(page, '11 × 9 px')).toBeVisible();
    const otherDefaults = JSON.stringify({
        layerHeight: 0.3,
        slicerFirstLayerHeight: 0.3,
        pixelSize: 0.2,
        smoothMeshingStrength: 'medium',
    });
    await page.evaluate(({ key, otherDefaults }) => localStorage.setItem(key, otherDefaults), {
        key,
        otherDefaults,
    });

    const projectInput = page.getByTestId('project-file-input');
    const load = { name: download.suggestedFilename(), mimeType: 'application/zip', buffer: bytes };
    await projectInput.setInputFiles(load);
    const dialog = page.getByRole('dialog', { name: 'Open project' });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(canvasSize(page, '11 × 9 px')).toBeVisible();

    await projectInput.setInputFiles(load);
    await dialog.getByRole('button', { name: 'Open project', exact: true }).click();
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await expect(canvasSize(page, '23 × 17 px')).toBeVisible();
    await expect(page.locator('#final-colors')).toHaveValue('9');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(page.getByTestId('print-pixel-size')).toHaveValue('0.13');
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(otherDefaults);
});

test('@smoke opening another project releases the previous 3D preview', async ({ page }) => {
    await initAppStorage(page, { e2eHook: true });
    await page.goto('/app');
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 23, 17));
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
    expect((await build3DModel(page)).status).toBe('complete');
    const previous = await page.evaluateHandle(() => {
        const group = (window as unknown as { __KROMACUT_LAST_MESH: Group }).__KROMACUT_LAST_MESH;
        const mesh = group.getObjectByProperty('isMesh', true) as Mesh;
        const state = { group, releases: 0 };
        mesh.geometry.addEventListener('dispose', () => state.releases++);
        return state;
    });

    const next = await image(page, 15, 11);
    await openProjectArchive(page, 'next.kproj', { name: 'Next' }, next.buffer);
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await expect
        .poll(() =>
            previous.evaluate(({ group, releases }) => {
                const app = window as unknown as { __KROMACUT_LAST_MESH?: Group };
                return {
                    releases,
                    remaining: group.children.length,
                    exported: app.__KROMACUT_LAST_MESH === group,
                };
            })
        )
        .toEqual({ releases: 1, remaining: 0, exported: false });
    await previous.dispose();
});

test('@smoke a corrupt project image leaves the current workspace and history intact', async ({
    page,
}) => {
    await page.goto('/app');
    const source = await image(page, 15, 11);
    await page.getByTestId('image-file-input').setInputFiles(source);
    await expect(canvasSize(page, '15 × 11 px')).toBeVisible();
    // A resize leaves a step to undo.
    await resizeToHalf(page);
    await expect(canvasSize(page, '8 × 6 px')).toBeVisible();
    await openProjectArchive(
        page,
        'corrupt.kproj',
        { name: 'Corrupt' },
        source.buffer.subarray(0, 24)
    );
    await expect(page.getByRole('alert')).toHaveText(
        "This file isn't a Kromacut project, or it is damaged. Your current session was kept."
    );
    await expect(canvasSize(page, '8 × 6 px')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
});

test('@smoke missing supplier palettes survive offline saves and reconnect without replacing other choices', async ({
    page,
}) => {
    const { requests } = await routeCommunityCatalog(page);
    await page.addInitScript(() =>
        localStorage.setItem('kromacut.palettes.selected', 'sup_elegoo-pla-rfid')
    );
    await page.goto('/app');
    const picker = page.locator('#palette-select');
    const apply = page.getByTestId('quantize-apply');
    const ids = ['g4', 'sup_bambu-pla-basic'];
    await openProjectArchive(
        page,
        'legacy.kproj',
        { appVersion: '4.4.0', quantize: { paletteIds: ids, palettes: [], finalColors: 32 } },
        (await image(page, 13, 11)).buffer
    );
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    const download = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const saved = await decodeProject(
        new Blob([new Uint8Array(await readFile((await (await download).path())!))])
    );
    expect(saved.state.quantize.paletteIds).toEqual(ids);
    expect(saved.state.quantize.palettes).toEqual([]);
    expect(saved.state.quantize.finalColors).toBe(32);
    expect(requests).toEqual([]);
    await expect(apply).toBeDisabled();
    const warning = page.getByRole('alert').filter({ hasText: 'Bambu Lab PLA Basic' });
    await warning.getByRole('button', { name: 'Community palettes…' }).click();
    await page.getByRole('button', { name: 'Download Bambu Lab PLA Basic', exact: true }).click();
    await expect(warning).toHaveCount(0);
    await expect(picker).toContainText('2 palettes');
    await expect(apply).toBeEnabled();
    expect(await page.evaluate(() => localStorage.getItem('kromacut.palettes.selected'))).toBe(
        'sup_elegoo-pla-rfid'
    );
});

test('@smoke a missing supplier default stays checked until explicitly removed', async ({
    page,
}) => {
    await page.addInitScript(() => {
        if (!localStorage.getItem('kromacut.palettes.selected'))
            localStorage.setItem('kromacut.palettes.selected', 'sup_bambu-pla-basic');
    });
    await page.goto('/app');
    const picker = page.locator('#palette-select');
    await expect(picker).toContainText('Bambu Lab PLA Basic');
    const warning = page.getByRole('alert').filter({ hasText: 'Community palettes' });
    await expect(warning).toBeVisible();
    await expect(warning).not.toContainText('Bambu Lab PLA Basic');
    await picker.click();
    const missing = page.getByRole('option', { name: /Bambu Lab PLA Basic/ });
    await expect(missing).toHaveAttribute('aria-selected', 'true');
    await missing.press('Space');
    await expect(page.getByRole('option', { name: 'Auto', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(picker).toHaveText('Auto');
});

test('@smoke project palette snapshots preserve existing palettes and find downloaded supplier palettes', async ({
    page,
}) => {
    await page.addInitScript((bambu) => {
        localStorage.setItem(
            'kromacut.palettes',
            JSON.stringify([
                {
                    id: 'same-id',
                    name: 'Library palette',
                    colors: ['#444444', '#777777'],
                    version: 2,
                    createdAt: 1,
                    updatedAt: 1,
                },
                bambu,
            ])
        );
    }, downloadedPalette('palettes/bambu-lab/pla-basic'));
    await page.goto('/app');
    const source = await image(page, 13, 11);
    const load = async (
        palette: { id: string; name: string; colors: string[] },
        snapshot: boolean = true
    ) => {
        await openProjectArchive(
            page,
            'palette.kproj',
            {
                name: 'Palette project',
                quantize: { paletteId: palette.id, ...(snapshot ? { palette } : {}) },
            },
            source.buffer
        );
        await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    };
    const storedPalettes = () =>
        page.evaluate(() => JSON.parse(localStorage.getItem('kromacut.palettes') ?? '[]'));

    await load({ id: 'same-id', name: 'Project palette', colors: ['#112233', '#445566'] });
    await expect(page.locator('#palette-select')).toContainText('Project palette');
    expect(await storedPalettes()).toMatchObject([
        { id: 'same-id', name: 'Library palette', colors: ['#444444', '#777777'] },
        { id: 'sup_bambu-pla-basic', name: 'Bambu Lab PLA Basic' },
        { name: 'Project palette', colors: ['#112233', '#445566'] },
    ]);

    // A project saved when supplier palettes were built in has only the id: the downloaded
    // palette with that id is used.
    await load({ id: 'sup_bambu-pla-basic', name: 'Unused', colors: [] }, false);
    await expect(page.locator('#palette-select')).toContainText('Bambu Lab PLA Basic (30)');
    expect(await storedPalettes()).toHaveLength(3);

    // A saved snapshot never overwrites the downloaded palette: it is added as a copy.
    await load({
        id: 'sup_bambu-pla-basic',
        name: 'Bambu prototype snapshot',
        colors: ['#103010', '#806040'],
    });
    await expect(page.locator('#palette-select')).toContainText('Bambu prototype snapshot');
    expect(await storedPalettes()).toHaveLength(4);
    expect((await storedPalettes())[1]).toMatchObject({
        id: 'sup_bambu-pla-basic',
        name: 'Bambu Lab PLA Basic',
    });

    // Deleted in another tab while it is checked here, it is still there when the project reopens.
    await load({ id: 'sup_bambu-pla-basic', name: 'Unused', colors: [] }, false);
    await expect(page.locator('#palette-select')).toContainText('Bambu Lab PLA Basic (30)');
    await page.evaluate(() => {
        const palettes = JSON.parse(localStorage.getItem('kromacut.palettes') ?? '[]');
        localStorage.setItem(
            'kromacut.palettes',
            JSON.stringify(palettes.filter((p: { id: string }) => p.id !== 'sup_bambu-pla-basic'))
        );
    });
    await load({ id: 'sup_bambu-pla-basic', name: 'Unused', colors: [] }, false);
    await expect(page.locator('#palette-select')).toContainText('Bambu Lab PLA Basic (30)');
});

test('@smoke an opened project keeps its adjustments and 3D options, and defaults save again after leaving it', async ({
    page,
}) => {
    const key = 'kromacut:3d-print-settings';
    const defaults = JSON.stringify({
        layerHeight: 0.2,
        slicerFirstLayerHeight: 0.2,
        pixelSize: 0.1,
        smoothMeshingStrength: 'none',
    });
    await page.addInitScript(
        ({ key, defaults, bambu }) => {
            localStorage.setItem(key, defaults);
            // The Bambu supplier palette, downloaded from Community palettes.
            if (localStorage.getItem('kromacut.palettes') === null) {
                localStorage.setItem('kromacut.palettes', JSON.stringify([bambu]));
            }
        },
        { key, defaults, bambu: downloadedPalette('palettes/bambu-lab/pla-basic') }
    );
    await page.goto('/app');
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 15, 11));
    await expect(canvasSize(page, '15 × 11 px')).toBeVisible();
    // A reset leaves the outgoing panel with a commit that must not land after the open.
    const exposure = page.getByRole('slider').first();
    await exposure.focus();
    await exposure.press('ArrowRight');
    await exposure.press('Tab');
    await page.getByRole('button', { name: 'Reset all adjustments', exact: true }).click();

    await openProjectArchive(
        page,
        'options.kproj',
        {
            name: 'Options',
            adjustments: { exposure: 2 },
            quantize: {
                paletteIds: ['sup_bambu-pla-basic', 'g4', 'mine'],
                palettes: [{ id: 'mine', name: 'My spools', colors: ['#103050', '#e0c080'] }],
                keepDetail: true,
            },
            print: { layerHeight: 0.16, slicerFirstLayerHeight: 0.16, pixelSize: 0.3 },
            working3D: {
                paintMode: 'autopaint',
                regionStacks: true,
                regionStacksMaxFilaments: 3,
                filaments: [
                    { id: 'white', color: '#FFFFFF', td: 0.5 },
                    { id: 'black', color: '#000000', td: 0.1 },
                ],
            },
        },
        (await image(page, 23, 17)).buffer
    );
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await expect(canvasSize(page, '23 × 17 px')).toBeVisible();
    await expect(exposure).toHaveAttribute('aria-valuenow', '2');
    await expect(page.locator('#keep-detail')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#palette-select')).toContainText('3 palettes');

    await openAutoPaintTab(page);
    await expect(page.getByTestId('autopaint-region-stacks')).toHaveAttribute(
        'aria-checked',
        'true'
    );
    await expect(page.getByTestId('autopaint-region-stacks-max-filaments')).toHaveValue('3');

    const downloadPromise = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const saved = await decodeProject(
        new Blob([new Uint8Array(await readFile((await (await downloadPromise).path())!))])
    );
    expect(saved.state.adjustments.exposure).toBe(2);
    expect(saved.state.quantize.keepDetail).toBe(true);
    expect(saved.state.quantize.paletteIds.slice(0, 2)).toEqual(['sup_bambu-pla-basic', 'g4']);
    expect(saved.state.quantize.palettes).toMatchObject([
        { id: 'sup_bambu-pla-basic', name: 'Bambu Lab PLA Basic' },
        { name: 'My spools', colors: ['#103050', '#E0C080'] },
    ]);
    expect(saved.state.working3D).toMatchObject({
        regionStacks: true,
        regionStacksMaxFilaments: 3,
    });
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(defaults);

    // Loading another image leaves the project; the settings in use save as defaults again.
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 9, 7));
    await expect(canvasSize(page, '9 × 7 px')).toBeVisible();
    await expect
        .poll(async () =>
            JSON.parse((await page.evaluate((key) => localStorage.getItem(key), key)) ?? '{}')
        )
        .toMatchObject({ layerHeight: 0.16, pixelSize: 0.3 });
});

test('@smoke a palette file still being read when a project opens neither selects itself nor changes the project palette', async ({
    page,
}) => {
    const installed = {
        id: 'late',
        name: 'Late palette',
        version: 2,
        createdAt: 1,
        updatedAt: 1,
        colors: ['#111111', '#222222', '#333333'],
    };
    await page.addInitScript((installed) => {
        localStorage.setItem('kromacut.palettes', JSON.stringify([installed]));
    }, installed);
    await page.goto('/app');
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 15, 11));
    await expect(canvasSize(page, '15 × 11 px')).toBeVisible();
    await page.evaluate(() => {
        const readAsText = FileReader.prototype.readAsText;
        FileReader.prototype.readAsText = function (file, encoding) {
            FileReader.prototype.readAsText = readAsText;
            (window as unknown as { releaseRead: () => void }).releaseRead = () =>
                readAsText.call(this, file, encoding);
        };
    });
    // An edited copy of the same palette, started before the project opens.
    await page.getByTestId('palette-import-input').setInputFiles({
        name: 'Late.kpal',
        mimeType: 'application/json',
        buffer: Buffer.from(
            JSON.stringify({
                ...installed,
                name: 'Late palette edited',
                colors: ['#ffffff', '#000000'],
            })
        ),
    });
    await expect.poll(() => page.evaluate(() => 'releaseRead' in window)).toBe(true);

    await openProjectArchive(
        page,
        'late.kproj',
        { name: 'Palette project', quantize: { paletteId: 'late', palette: installed } },
        (await image(page, 23, 17)).buffer
    );
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await expect(page.locator('#palette-select')).toContainText('Late palette');

    await page.evaluate(() => (window as unknown as { releaseRead: () => void }).releaseRead());
    // The edited file still imports, as a separate copy.
    await expect
        .poll(() =>
            page.evaluate(() =>
                JSON.parse(localStorage.getItem('kromacut.palettes') ?? '[]').map(
                    (palette: { id: string; name: string; colors: string[] }) => [
                        palette.id === 'late',
                        palette.name,
                        palette.colors.length,
                    ]
                )
            )
        )
        .toEqual([
            [true, 'Late palette', 3],
            [false, 'Late palette edited', 2],
        ]);
    await expect(page.locator('#palette-select')).not.toContainText('edited');
    await expect(page.locator('#palette-select')).toContainText('Late palette (3)');
});

test('@smoke projects save undo steps as edits and rebuild them exactly on Undo and Redo', async ({
    page,
}) => {
    await page.goto('/app');
    const input = page.getByTestId('image-file-input');
    await input.setInputFiles(
        await makeRectsPngFile(page, 'steps.png', 40, 30, [
            [0, 0, 20, 30, '#8848B1'],
            [20, 0, 20, 30, '#30A060'],
            [5, 5, 6, 6, '#F0E020'],
        ])
    );
    const size = (text: string) => canvasSize(page, `${text.replace('×', ' × ')} px`);
    await expect(size('40×30')).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();

    // Resize (Sharp), quantize, resize (Smooth), then undo the last resize.
    await page.getByTestId('image-resize-mode-sharp').click();
    await resizeToHalf(page);
    await expect(size('20×15')).toBeVisible();
    const resized = await settledImageState(page);
    const apply = page.getByTestId('quantize-apply');
    await page.locator('#final-colors').fill('2');
    await page.locator('#final-colors').blur();
    await apply.click();
    await expect.poll(async () => (await imageState(page)).swatches).not.toEqual(resized.swatches);
    await expect(apply).toBeEnabled();
    const quantized = await settledImageState(page);
    await page.getByTestId('image-resize-mode-smooth').click();
    await resizeToHalf(page);
    await expect(size('10×8')).toBeVisible();
    const shrunk = await settledImageState(page);
    await undoButton(page).click();
    await expect(size('20×15')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const download = await downloadPromise;
    const bytes = await readFile((await download.path())!);
    const stored = await decodeProject(new Blob([new Uint8Array(bytes)]));
    const history = stored.history!;
    // Only the first image is stored whole; the edits are saved as operations.
    expect(history.past.map((step) => step.kind)).toEqual(['image', 'op']);
    expect(history.past[1]).toMatchObject({
        op: { type: 'resize', width: 20, height: 15, mode: 'sharp' },
    });
    expect(history.current).toMatchObject({
        op: { type: 'quantize', target: { kind: 'auto', finalColors: 2 } },
    });
    expect(history.future).toHaveLength(1);
    expect(history.future[0]).toMatchObject({
        op: { type: 'resize', width: 10, height: 8, mode: 'smooth' },
    });
    expect(Object.keys((await JSZip.loadAsync(bytes)).files).sort()).toEqual([
        'history.json',
        'image.png',
        'images/',
        'images/0.png',
        'project.json',
        'thumbnail.png',
    ]);

    // Saved, so a new image starts a new project at once and drops the history.
    await input.setInputFiles(await image(page, 11, 9));
    await expect(size('11×9')).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();

    await page.getByTestId('project-file-input').setInputFiles({
        name: download.suggestedFilename(),
        mimeType: 'application/zip',
        buffer: bytes,
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(size('20×15')).toBeVisible();
    await expect.poll(() => imageState(page)).toEqual(quantized);
    await expect(undoButton(page)).toBeEnabled();
    await expect(redoButton(page)).toBeEnabled();

    // Undo replays the Sharp resize from the saved first image; Redo replays the Smooth one.
    await undoButton(page).click();
    await expect(size('20×15')).toBeVisible();
    await expect.poll(() => imageState(page)).toEqual(resized);
    await undoButton(page).click();
    await expect(size('40×30')).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();
    await redoButton(page).click();
    await redoButton(page).click();
    await expect.poll(() => imageState(page)).toEqual(quantized);
    await redoButton(page).click();
    await expect(size('10×8')).toBeVisible();
    await expect.poll(() => imageState(page)).toEqual(shrunk);
    await expect(redoButton(page)).toBeDisabled();
    // Every rebuilt step matched its saved checksum.
    await expect(page.getByTestId('history-notice')).toHaveCount(0);
});

test('@smoke a new image asks before replacing unsaved changes', async ({ page }) => {
    await page.goto('/app');
    const input = page.getByTestId('image-file-input');
    await input.setInputFiles(await image(page, 24, 16));
    const size = (text: string) => canvasSize(page, `${text.replace('×', ' × ')} px`);
    await expect(size('24×16')).toBeVisible();
    // Loading an image alone is not an unsaved change.
    await input.setInputFiles(await image(page, 22, 16));
    await expect(size('22×16')).toBeVisible();
    await resizeToHalf(page);
    await expect(size('11×8')).toBeVisible();

    const dialog = page.getByTestId('unsaved-project-dialog');
    await input.setInputFiles(await image(page, 13, 7));
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(size('11×8')).toBeVisible();
    await expect(undoButton(page)).toBeEnabled();

    // Save project… saves first, then opens the new image.
    await input.setInputFiles(await image(page, 13, 7));
    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Save project…', exact: true }).click();
    const saved = await decodeProject(
        new Blob([new Uint8Array(await readFile((await (await downloadPromise).path())!))])
    );
    expect(saved.history?.past).toHaveLength(1);
    await expect(size('13×7')).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();

    await resizeToHalf(page);
    await expect(size('7×4')).toBeVisible();
    // A new image ends cropping, so the project can still be saved first.
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await input.setInputFiles(await image(page, 9, 9));
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save project…', exact: true })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByTestId('crop-options')).toHaveCount(0);
    await expect(size('7×4')).toBeVisible();

    // Remove image keeps the undo steps, so they still count as unsaved.
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await expect(undoButton(page)).toBeEnabled();
    await input.setInputFiles(await image(page, 9, 9));
    await dialog.getByRole('button', { name: "Don't save", exact: true }).click();
    await expect(size('9×9')).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();
});

test('@smoke undo steps this version cannot read are left out with a notice', async ({ page }) => {
    await page.goto('/app');
    const source = await image(page, 12, 10);
    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: { name: 'Future' } })
    );
    archive.file('image.png', source.buffer);
    archive.file('images/0.png', source.buffer);
    archive.file(
        'history.json',
        JSON.stringify({
            format: 'kromacut-history',
            version: 1,
            appVersion: '9.0.0',
            past: [{ kind: 'image', image: 0 }],
            future: [{ kind: 'op', op: { type: 'fromTheFuture' }, checksum: '0'.repeat(32) }],
        })
    );
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'future.kproj',
        mimeType: 'application/zip',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(canvasSize(page, '12 × 10 px')).toBeVisible();
    const notice = page.getByTestId('history-notice');
    await expect(notice).toHaveText(
        "Undo steps this version can't read were left out of the project (1)."
    );
    // The readable undo step is still there; the unreadable redo step is not.
    await expect(undoButton(page)).toBeEnabled();
    await expect(redoButton(page)).toBeDisabled();
    // A new image starts a new project, which closes the old project's notice.
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 9, 9));
    await expect(canvasSize(page, '9 × 9 px')).toBeVisible();
    await expect(notice).toHaveCount(0);
});

test('@smoke a saved narrow-region merge replays exactly on Redo', async ({ page }) => {
    await page.goto('/app');
    // A blue field with a red bar 3 px wide, which the 0.42 mm line merges away.
    await page.getByTestId('image-file-input').setInputFiles(
        await makeRectsPngFile(page, 'narrow.png', 220, 120, [
            [10, 10, 200, 100, '#2040C0'],
            [100, 20, 3, 80, '#E01010'],
        ])
    );
    await expect(canvasSize(page, '220 × 120 px')).toBeVisible();
    await page.getByTestId('nozzle-preview-open').click();
    const dialog = page.getByTestId('nozzle-preview-dialog');
    const apply = dialog.getByTestId('nozzle-merge-apply');
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect(dialog).toHaveCount(0);
    await expect
        .poll(async () => (await swatchTitles(page)).some((t) => /e01010/i.test(t ?? '')))
        .toBe(false);
    const merged = await settledImageState(page);
    await undoButton(page).click();
    await expect(redoButton(page)).toBeEnabled();

    const downloadPromise = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const bytes = await readFile((await (await downloadPromise).path())!);
    const stored = await decodeProject(new Blob([new Uint8Array(bytes)]));
    expect(stored.history?.future[0]).toMatchObject({
        kind: 'op',
        op: { type: 'narrowMerge', lineWidthMm: 0.42, rule: 'nearest' },
    });

    await page.getByTestId('project-file-input').setInputFiles({
        name: 'narrow.kproj',
        mimeType: 'application/zip',
        buffer: bytes,
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await redoButton(page).click();
    await expect.poll(() => imageState(page)).toEqual(merged);
    await expect(page.getByTestId('history-notice')).toHaveCount(0);
});

test('@smoke an edit after Undo replaces saved redo steps and counts as unsaved', async ({
    page,
}) => {
    await page.goto('/app');
    const input = page.getByTestId('image-file-input');
    await input.setInputFiles(await image(page, 40, 30));
    const size = (text: string) => canvasSize(page, `${text.replace('×', ' × ')} px`);
    await expect(size('40×30')).toBeVisible();
    await resizeToHalf(page);
    await expect(size('20×15')).toBeVisible();
    await resizeToHalf(page);
    await expect(size('10×8')).toBeVisible();
    await undoButton(page).click();
    await expect(size('20×15')).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    await downloadPromise;

    // Another edit replaces the saved redo step; Undo then leaves as many steps as were saved.
    await page.getByTestId('image-resize-mode-sharp').click();
    await resizeToHalf(page);
    await expect(size('10×8')).toBeVisible();
    await undoButton(page).click();
    await expect(size('20×15')).toBeVisible();
    await input.setInputFiles(await image(page, 9, 9));
    await expect(page.getByTestId('unsaved-project-dialog')).toBeVisible();
});

test('@smoke Undo after Remove image rebuilds an opened project step', async ({ page }) => {
    await page.goto('/app');
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 40, 30));
    const size = (text: string) => canvasSize(page, `${text.replace('×', ' × ')} px`);
    await expect(size('40×30')).toBeVisible();
    for (const next of ['20×15', '10×8', '5×4']) {
        await resizeToHalf(page);
        await expect(size(next)).toBeVisible();
    }
    await undoButton(page).click();
    await expect(size('10×8')).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const bytes = await readFile((await (await downloadPromise).path())!);

    await page.getByTestId('project-file-input').setInputFiles({
        name: 'removed.kproj',
        mimeType: 'application/zip',
        buffer: bytes,
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await expect(size('10×8')).toBeVisible();

    // Undo in the note brings the image back with its redo step.
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await page
        .getByTestId('removed-image-note')
        .getByRole('button', { name: 'Undo Remove image', exact: true })
        .click();
    await expect(size('10×8')).toBeVisible();
    await expect(page.getByTestId('project-unsaved')).toHaveCount(0);
    await expect(redoButton(page)).toBeEnabled();

    // The undo step rebuilds from the saved first image. The redo step was made from the
    // removed image, so it goes with it rather than replaying onto another one.
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await undoButton(page).click();
    await expect(size('20×15')).toBeVisible();
    await expect(redoButton(page)).toBeDisabled();
    await expect(page.getByTestId('history-notice')).toHaveCount(0);
});

test('@smoke removing the image of a project opened at its first step leaves nothing unsaved', async ({
    page,
}) => {
    await page.goto('/app');
    const input = page.getByTestId('image-file-input');
    await input.setInputFiles(await image(page, 40, 30));
    const size = (text: string) => canvasSize(page, `${text.replace('×', ' × ')} px`);
    await expect(size('40×30')).toBeVisible();
    await resizeToHalf(page);
    await expect(size('20×15')).toBeVisible();
    await undoButton(page).click();
    await expect(size('40×30')).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const bytes = await readFile((await (await downloadPromise).path())!);
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'first.kproj',
        mimeType: 'application/zip',
        buffer: bytes,
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await expect(redoButton(page)).toBeEnabled();

    // The only redo step was made from the removed image, so it goes too: nothing is left to lose.
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await input.setInputFiles(await image(page, 9, 9));
    await expect(size('9×9')).toBeVisible();
    await expect(page.getByTestId('unsaved-project-dialog')).toHaveCount(0);
});

test('@smoke 3D settings mark the project unsaved, and New project asks before starting over', async ({
    page,
}) => {
    await initAppStorage(page, {
        // The last profile loads its filaments when 3D first opens; that is not a change.
        storage: {
            'kromacut.autopaint.lastProfileId': 'saved',
            'kromacut.autopaint.profiles': [
                {
                    id: 'saved',
                    name: 'Saved',
                    version: 3,
                    filaments: [{ id: 'w', color: '#ffffff', td: 0.4 }],
                    createdAt: 1,
                    updatedAt: 1,
                },
            ],
        },
    });
    await page.goto('/app');
    const input = page.getByTestId('image-file-input');
    const dot = page.getByTestId('project-unsaved');
    const dialog = page.getByTestId('unsaved-project-dialog');
    await input.setInputFiles(await image(page, 24, 16));
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await renameProject(page, 'Kept');
    await openAutoPaintTab(page);
    await expect(page.getByTestId('autopaint-empty-state')).toHaveCount(0);
    const pixelSize = page.getByTestId('print-pixel-size');
    await expect(pixelSize).toHaveValue('0.1');
    await expect(dot).toHaveCount(0);

    await pixelSize.fill('0.2');
    await pixelSize.press('Enter');
    await expect(dot).toBeVisible();
    await pixelSize.fill('0.1');
    await pixelSize.press('Enter');
    await expect(dot).toHaveCount(0);
    await pixelSize.fill('0.2');
    await pixelSize.press('Enter');

    await chooseProjectAction(page, 'New project');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(pixelSize).toBeVisible();
    await chooseProjectAction(page, 'New project');
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Save project…', exact: true }).click();
    expect((await download).suggestedFilename()).toBe('Kept.kproj');

    // Nothing is left of the image, and the saved settings stay in use.
    await expect(page.getByTestId('image-start-screen')).toBeVisible();
    await expect(page.getByTestId('start-choose-image')).toBeFocused();
    await expect(page.getByTestId('project-menu')).toContainText('Untitled');
    await expect(dot).toHaveCount(0);
    await input.setInputFiles(await image(page, 9, 9));
    await expect(canvasSize(page, '9 × 9 px')).toBeVisible();
    await openAutoPaintTab(page);
    await expect(pixelSize).toHaveValue('0.2');
});

test("@smoke New project forgets the last image's Manual color heights", async ({ page }) => {
    await page.goto('/app');
    const input = page.getByTestId('image-file-input');
    const openManual = async () => {
        await openAutoPaintTab(page);
        await page.getByRole('tab', { name: 'Manual', exact: true }).click();
    };
    const height = page.getByRole('slider', { name: /^Height of #/ }).last();
    await input.setInputFiles(await image(page, 24, 16));
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await openManual();
    const before = (await height.getAttribute('aria-valuenow'))!;
    await height.focus();
    for (let i = 0; i < 3; i++) await height.press('ArrowRight');
    await expect(height).not.toHaveAttribute('aria-valuenow', before);

    await chooseProjectAction(page, 'New project');
    const question = page.getByTestId('unsaved-project-dialog');
    if (await question.isVisible())
        await question.getByRole('button', { name: "Don't save", exact: true }).click();
    await expect(page.getByTestId('image-start-screen')).toBeVisible();
    await input.setInputFiles(await image(page, 24, 16));
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await openManual();
    await expect(height).toHaveAttribute('aria-valuenow', before);
});

test('@smoke projects and filament profiles open when dropped anywhere, in 2D and 3D', async ({
    page,
}) => {
    await page.goto('/app');
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 24, 16));
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await dropFile(page, page.getByRole('banner'), {
        name: 'Two.kfil',
        mimeType: '',
        buffer: Buffer.from(
            JSON.stringify({
                id: 'two',
                name: 'Two',
                version: 3,
                filaments: [{ id: 'k', color: '#101010', td: 0.1, name: 'Coal' }],
                createdAt: 1,
                updatedAt: 1,
            })
        ),
    });
    await expect(page.getByText(/1 imported/)).toBeVisible();
    await expect(page.getByTestId('filament-name')).toHaveText('Coal');

    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: { name: 'Dropped' } })
    );
    archive.file('image.png', (await image(page, 13, 7)).buffer);
    const project = {
        name: 'dropped.kproj',
        mimeType: '',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
    };
    const dialog = page.getByRole('dialog', { name: 'Open project' });
    await dropFile(page, page.getByRole('banner'), project);
    // A second file is refused while the dialog waits for an answer.
    await dropFile(page, page.getByRole('banner'), await image(page, 9, 9));
    await dialog.getByRole('button', { name: 'Open project', exact: true }).click();
    await expect(canvasSize(page, '13 × 7 px')).toBeVisible();
    await expect(page.getByTestId('project-menu')).toContainText('Dropped');
    await expect(page.getByTestId('project-unsaved')).toHaveCount(0);

    // Dropping a project while cropping leaves the crop first.
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await dropFile(page, page.getByRole('banner'), project);
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel crop', exact: true })).toHaveCount(0);
});

test('@smoke an opened project keeps its filaments after library edits', async ({ page }) => {
    const filaments = [{ id: 'red', name: 'Red', color: '#ff0000', td: 0.42 }];
    const library = { id: FILAMENT_LIBRARY_ID, name: 'Filament library', version: 3, filaments };
    await initAppStorage(page, {
        onceKey: 'project-library-test',
        storage: {
            [STORAGE_KEYS.language]: 'en',
            [STORAGE_KEYS.autoPaint]: { schemaVersion: 2, filaments },
            [STORAGE_KEYS.autoPaintProfiles]: [{ ...library, createdAt: 1, updatedAt: 1 }],
        },
    });
    await page.goto('/app');
    await openAutoPaintTab(page);
    const name = page.getByTestId('filament-name');
    await name.click();
    const field = page.getByTestId('library-details').getByLabel('Name', { exact: true });
    await field.fill('Black');
    await field.press('Enter');
    await page.keyboard.press('Escape');
    await expect(name).toHaveText('Black');

    const openRedProject = async () => {
        await openProjectArchive(
            page,
            'red.kproj',
            { name: 'Red', working3D: { paintMode: 'autopaint', filaments } },
            (await image(page, 12, 9)).buffer
        );
        await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
        await openAutoPaintTab(page);
        await expect(name).toHaveText('Red');
    };
    await openRedProject();

    // The settings saved for the next start follow an edit made while a project is open.
    await name.click();
    await page.getByTestId('library-row').filter({ hasText: 'Black' }).getByRole('button').click();
    await field.fill('Coal');
    await field.press('Enter');
    await expect
        .poll(async () => (await storedAutoPaint(page)).filaments)
        .toMatchObject([{ name: 'Coal', td: 0.42 }]);

    // Filaments that only the saved settings have are in the library too, so none is taken for a
    // new one.
    await page.evaluate(
        ([key, value]) => localStorage.setItem(key, value),
        [
            STORAGE_KEYS.autoPaint,
            JSON.stringify({
                schemaVersion: 2,
                filaments: [
                    { id: 'gray', color: '#808080', td: 0.37 },
                    { id: 'copy', name: 'Gray (2) (copy)', color: '#808080', td: 0.37 },
                ],
            }),
        ]
    );
    await page.keyboard.press('Escape');
    await openRedProject();
    await name.click();
    await page.getByRole('button', { name: 'New filament', exact: true }).click();
    await expect(field).toHaveValue('Gray (2)');
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(field).toHaveValue('Gray (2) (copy) (2)');
    // Nor can they be deleted, which would let a new one take their place.
    const savedOnly = page.getByTestId('library-row').filter({ hasText: /^Gray$/ });
    await savedOnly.getByRole('button', { name: 'Gray', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
});
