import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { decodeProject } from '../../src/lib/projectFile';
import { openWithSample } from './helpers/sampleImage';

async function image(page: Page, width: number, height: number) {
    const png = await page.evaluate(
        ({ width, height }) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#8848B1';
            ctx.fillRect(0, 0, width, height);
            return canvas.toDataURL().split(',')[1];
        },
        { width, height }
    );
    return { name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
}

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
    await expect(page.getByText('Image: 23×17', { exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Project name' }).fill('Round trip');
    await page.locator('#final-colors').fill('9');
    await page.locator('#final-colors').blur();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('Round trip.kproj');
    const bytes = await readFile((await download.path())!);
    const stored = await decodeProject(new Blob([new Uint8Array(bytes)]));
    expect(stored.state.quantize.finalColors).toBe(9);
    expect(stored.state.print.pixelSize).toBe(0.13);

    await input.setInputFiles(await image(page, 11, 9));
    await expect(page.getByText('Image: 11×9', { exact: true })).toBeVisible();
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
    await expect(page.getByText('Image: 11×9', { exact: true })).toBeVisible();

    await projectInput.setInputFiles(load);
    await dialog.getByRole('button', { name: 'Open project', exact: true }).click();
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await expect(page.getByText('Image: 23×17', { exact: true })).toBeVisible();
    await expect(page.locator('#final-colors')).toHaveValue('9');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await expect(page.getByTestId('print-pixel-size')).toHaveValue('0.13');
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(otherDefaults);
});

test('@smoke a corrupt project image leaves the current workspace and history intact', async ({
    page,
}) => {
    // Start from the sample so the import below leaves a step to undo.
    await openWithSample(page);
    const source = await image(page, 15, 11);
    await page.getByTestId('image-file-input').setInputFiles(source);
    await expect(page.getByText('Image: 15×11', { exact: true })).toBeVisible();
    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: { name: 'Corrupt' } })
    );
    archive.file('image.png', source.buffer.subarray(0, 24));
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'corrupt.kproj',
        mimeType: 'application/zip',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(page.getByRole('alert')).toContainText('Current session retained');
    await expect(page.getByText('Image: 15×11', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
});

test('@smoke project palette snapshots preserve existing palettes and keep supplier palettes read-only', async ({
    page,
}) => {
    await page.addInitScript(() => {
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
            ])
        );
    });
    await page.goto('/app');
    const source = await image(page, 13, 11);
    const load = async (palette: { id: string; name: string; colors: string[] }) => {
        const archive = new JSZip();
        archive.file(
            'project.json',
            JSON.stringify({
                format: 'kromacut-project',
                version: 1,
                state: { name: 'Palette project', quantize: { paletteId: palette.id, palette } },
            })
        );
        archive.file('image.png', source.buffer);
        await page.getByTestId('project-file-input').setInputFiles({
            name: 'palette.kproj',
            mimeType: 'application/zip',
            buffer: await archive.generateAsync({ type: 'nodebuffer' }),
        });
        await page
            .getByRole('dialog', { name: 'Open project' })
            .getByRole('button', { name: 'Open project', exact: true })
            .click();
        await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    };
    const storedPalettes = () =>
        page.evaluate(() => JSON.parse(localStorage.getItem('kromacut.palettes') ?? '[]'));

    await load({ id: 'same-id', name: 'Project palette', colors: ['#112233', '#445566'] });
    await expect(page.locator('#palette-select')).toContainText('Project palette');
    expect(await storedPalettes()).toMatchObject([
        { id: 'same-id', name: 'Library palette', colors: ['#444444', '#777777'] },
        { name: 'Project palette', colors: ['#112233', '#445566'] },
    ]);

    await load({
        id: 'sup_bambu-pla-basic',
        name: 'Bambu prototype snapshot',
        colors: ['#103010', '#806040'],
    });
    await expect(page.locator('#palette-select')).toContainText('Bambu Lab PLA Basic');
    expect(await storedPalettes()).toHaveLength(2);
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
    await page.addInitScript(({ key, defaults }) => localStorage.setItem(key, defaults), {
        key,
        defaults,
    });
    await page.goto('/app');
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 15, 11));
    await expect(page.getByText('Image: 15×11', { exact: true })).toBeVisible();
    // A reset leaves the outgoing panel with a commit that must not land after the open.
    const exposure = page.getByRole('slider').first();
    await exposure.focus();
    await exposure.press('ArrowRight');
    await exposure.press('Tab');
    await page.getByRole('button', { name: 'Reset all adjustments', exact: true }).click();

    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({
            format: 'kromacut-project',
            version: 1,
            state: {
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
        })
    );
    archive.file('image.png', (await image(page, 23, 17)).buffer);
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'options.kproj',
        mimeType: 'application/zip',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await expect(page.getByText('Image: 23×17', { exact: true })).toBeVisible();
    await expect(exposure).toHaveAttribute('aria-valuenow', '2');
    await expect(page.locator('#keep-detail')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#palette-select')).toContainText('3 palettes');

    await page.getByRole('button', { name: '3D', exact: true }).click();
    await page.getByRole('tab', { name: 'Auto-paint', exact: true }).click();
    await expect(page.getByTestId('autopaint-region-stacks')).toHaveAttribute(
        'aria-checked',
        'true'
    );
    await expect(page.getByTestId('autopaint-region-stacks-max-filaments')).toHaveValue('3');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();
    const saved = await decodeProject(
        new Blob([new Uint8Array(await readFile((await (await downloadPromise).path())!))])
    );
    expect(saved.state.adjustments.exposure).toBe(2);
    expect(saved.state.quantize.keepDetail).toBe(true);
    expect(saved.state.quantize.paletteIds.slice(0, 2)).toEqual(['sup_bambu-pla-basic', 'g4']);
    expect(saved.state.quantize.palettes).toMatchObject([
        { name: 'My spools', colors: ['#103050', '#E0C080'] },
    ]);
    expect(saved.state.working3D).toMatchObject({
        regionStacks: true,
        regionStacksMaxFilaments: 3,
    });
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(defaults);

    // Loading another image leaves the project; the settings in use save as defaults again.
    await page.getByRole('button', { name: '2D', exact: true }).click();
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 9, 7));
    await expect(page.getByText('Image: 9×7', { exact: true })).toBeVisible();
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
    await expect(page.getByText('Image: 15×11', { exact: true })).toBeVisible();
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

    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({
            format: 'kromacut-project',
            version: 1,
            state: { name: 'Palette project', quantize: { paletteId: 'late', palette: installed } },
        })
    );
    archive.file('image.png', (await image(page, 23, 17)).buffer);
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'late.kproj',
        mimeType: 'application/zip',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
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
    await expect(page.locator('#final-colors')).toHaveValue('3');
});
