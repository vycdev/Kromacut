import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { fakeDesktopBeforeLoad, fakeDesktopCalls } from './helpers/fakeDesktop';
import { changeFolder, fakeFolderPicker, folderFile, folderFiles } from './helpers/projectFolder';
import { trySample } from './helpers/sampleImage';
import { makeRectsPngFile } from './helpers/testImages';
import { chooseProjectAction, initAppStorage, renameProject } from './helpers/workspace';

const cards = (page: Page) => page.getByTestId('project-card');
const cardNames = (page: Page) => cards(page).locator('p.font-medium').allTextContents();

async function openApp(page: Page) {
    await initAppStorage(page, {
        onceKey: 'projects-page-test',
        storage: { 'kromacut.language.v1': 'en' },
    });
    await page.goto('/app');
}

/** Saves the workspace under `name`, waiting for the note that says so. */
async function saveAs(page: Page, name: string) {
    await renameProject(page, name);
    await chooseProjectAction(page, 'Save project');
    await expect(page.getByRole('region', { name: 'Project' }).getByRole('status')).toHaveText(
        /^(Project saved|Saved to My projects)\.$/
    );
}

async function cardAction(page: Page, name: string, action: string) {
    await cards(page).filter({ hasText: name }).getByTestId('project-card-menu').click();
    await page.getByRole('menuitem', { name: action }).click();
}

test('@smoke the Projects page opens and manages the projects in the folder', async ({ page }) => {
    await fakeFolderPicker(page);
    await openApp(page);
    await trySample(page);
    await chooseProjectAction(page, 'Projects');
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeFocused();
    await expect(page.getByText('No projects yet.')).toBeVisible();
    await page.getByTestId('projects-folder').click();
    await expect(page.getByTestId('projects-folder')).toHaveText('My projects');
    await page.getByTestId('docs-back-to-app').click();
    await saveAs(page, 'Fox');
    const { buffer } = await makeRectsPngFile(page, 'red.png', 40, 20, [[0, 0, 40, 20, '#ff0000']]);
    await page
        .getByTestId('image-file-input')
        .setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer });
    await saveAs(page, 'Owl');

    await chooseProjectAction(page, 'Projects');
    // The newest first, with its picture; the open one is marked.
    await expect(cards(page)).toHaveCount(2);
    expect(await cardNames(page)).toEqual(['Owl', 'Fox']);
    await expect(cards(page).first()).toContainText('Open now');
    await expect(cards(page).locator('img')).toHaveCount(2);
    await page.getByRole('searchbox', { name: 'Search projects' }).fill('fo');
    await expect(cards(page)).toHaveCount(1);
    await page.getByRole('searchbox', { name: 'Search projects' }).fill('');

    await cardAction(page, 'Fox', 'Duplicate');
    await expect(cards(page)).toHaveCount(3);
    await cardAction(page, 'Owl', 'Rename');
    await page.getByRole('textbox', { name: 'Project name' }).fill('Cancelled');
    await page.keyboard.press('Escape');
    const menuOf = (name: string) =>
        cards(page).filter({ hasText: name }).getByTestId('project-card-menu');
    await expect(menuOf('Owl')).toBeFocused();
    // Renaming the open project renames it in the workspace too, so Save goes back to it.
    await cardAction(page, 'Owl', 'Rename');
    await page.getByRole('textbox', { name: 'Project name' }).fill('Den');
    await page.keyboard.press('Enter');
    await expect.poll(() => cardNames(page)).toContain('Den');
    await expect(menuOf('Den')).toBeFocused();
    await cardAction(page, 'Fox (2)', 'Delete');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(cards(page)).toHaveCount(2);
    expect(await folderFiles(page)).toEqual(['Den.kproj', 'Fox.kproj']);

    // Browser Back returns to the workspace, which was never closed.
    await page.goBack();
    await expect(page.getByTestId('project-menu')).toContainText('Den');
    await chooseProjectAction(page, 'Save project');
    await expect.poll(() => folderFiles(page)).toEqual(['Den.kproj', 'Fox.kproj']);

    // Unsaved changes are asked about before another project opens.
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByTestId('print-layer-height').fill('0.16');
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await expect(page.getByTestId('project-unsaved')).toBeVisible();
    await chooseProjectAction(page, 'Projects');
    await page.getByRole('button', { name: 'Open Fox' }).click();
    const unsaved = page.getByTestId('unsaved-project-dialog');
    await unsaved.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('projects-page')).toBeVisible();
    await page.getByRole('button', { name: 'Open Fox' }).click();
    await unsaved.getByRole('button', { name: "Don't save" }).click();
    await expect(page.getByTestId('projects-page')).toHaveCount(0);
    await expect(page.getByTestId('project-menu')).toContainText('Fox');
    // The opened project saves over its own file.
    await chooseProjectAction(page, 'Save project');
    await expect(page.getByRole('region', { name: 'Project' }).getByRole('status')).toHaveText(
        'Saved to My projects.'
    );
    await expect.poll(() => folderFiles(page)).toEqual(['Den.kproj', 'Fox.kproj']);

    // Renaming a file something else changed does not hide the change from Save.
    await changeFolder(page, { write: 'Fox.kproj' });
    await chooseProjectAction(page, 'Projects');
    await expect(cards(page)).toHaveCount(2);
    await cardAction(page, 'Fox', 'Rename');
    await page.getByRole('textbox', { name: 'Project name' }).fill('Elk');
    await page.keyboard.press('Enter');
    await expect.poll(() => folderFiles(page)).toEqual(['Den.kproj', 'Elk.kproj']);
    await page.goBack();
    await chooseProjectAction(page, 'Save project');
    const changed = page.getByTestId('changed-project-dialog');
    await changed.getByRole('button', { name: 'Replace' }).click();
    await expect(changed).toHaveCount(0);
    await expect
        .poll(async () => (await folderFile(page, 'Elk.kproj')).length)
        .toBeGreaterThan(1000);
    expect(await folderFiles(page)).toEqual(['Den.kproj', 'Elk.kproj']);
});

test('@smoke leaving the page drops the project it was opening', async ({ page }) => {
    await fakeFolderPicker(page);
    await openApp(page);
    await chooseProjectAction(page, 'Projects');
    await page.getByTestId('projects-folder').click();
    await expect(page.getByTestId('projects-folder')).toHaveText('My projects');
    await page.getByTestId('docs-back-to-app').click();
    await trySample(page);
    await saveAs(page, 'Fox');
    await chooseProjectAction(page, 'New project');
    await trySample(page);
    await renameProject(page, 'Owl');
    await chooseProjectAction(page, 'Projects');
    await expect(cards(page).locator('img')).toHaveCount(1);
    // Reading the file now waits, like on a slow drive.
    await page.evaluate(() => {
        const { getFile } = FileSystemFileHandle.prototype;
        const gate = new Promise<void>((resolve) => Object.assign(window, { __read: resolve }));
        FileSystemFileHandle.prototype.getFile = async function () {
            await gate;
            return getFile.call(this);
        };
    });
    await page.getByRole('button', { name: 'Open Fox' }).click();
    await page.getByTestId('docs-back-to-app').click();
    await page.evaluate(() => (window as unknown as { __read(): void }).__read());
    await chooseProjectAction(page, 'Projects');
    await expect(cards(page).getByRole('button', { name: 'Open Fox' })).toBeEnabled();
    await page.getByTestId('docs-back-to-app').click();
    await expect(page.getByTestId('project-menu')).toContainText('Owl');
});

test('@smoke without a folder the page shows the last downloaded projects', async ({ page }) => {
    await page.addInitScript(() => {
        delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    });
    await openApp(page);
    await expect(page.getByTestId('start-open-project')).toHaveText('Open project');
    await trySample(page);
    const first = page.waitForEvent('download');
    await saveAs(page, 'Fox');
    const file = await readFile(await (await first).path());
    // Saving again updates the copy instead of adding one.
    const second = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    expect((await second).suggestedFilename()).toBe('Fox.kproj');
    await chooseProjectAction(page, 'Projects');
    await expect(cards(page)).toHaveCount(1);
    await expect(page.getByTestId('projects-folder')).toHaveCount(0);

    // A copy can be renamed, duplicated and deleted like a file.
    await cardAction(page, 'Fox', 'Duplicate');
    await cardAction(page, 'Fox (2)', 'Rename');
    await page.getByRole('textbox', { name: 'Project name' }).fill('Owl');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await cardNames(page)).sort()).toEqual(['Fox', 'Owl']);
    await expect(cards(page).locator('img')).toHaveCount(2);
    await cardAction(page, 'Owl', 'Delete');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(cards(page)).toHaveCount(1);

    const copy = page.waitForEvent('download');
    await cardAction(page, 'Fox', 'Download');
    expect((await copy).suggestedFilename()).toBe('Fox.kproj');
    expect(Object.keys((await JSZip.loadAsync(file)).files)[0]).toBe('thumbnail.png');

    // The copies last, and the start screen offers them.
    await page.goto('/app');
    await page.getByTestId('project-menu').click();
    await page.getByRole('button', { name: 'New project' }).click();
    await expect(page.getByTestId('start-open-project')).toHaveText('Projects');
    await page.getByTestId('start-open-project').click();
    await page.getByRole('button', { name: 'Open Fox' }).click();
    await expect(page.getByTestId('project-menu')).toContainText('Fox');
});

test('@smoke pictures of browser copies show without loading the projects', async ({ page }) => {
    await page.addInitScript(() => {
        delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
        const loaded: IDBValidKey[] = [];
        Object.assign(window, { loadedProjects: loaded });
        const get = IDBObjectStore.prototype.get;
        IDBObjectStore.prototype.get = function (key) {
            // Projects have a file name as their key, and their starts an array.
            if (this.name === 'files' && typeof key === 'string') loaded.push(key);
            return get.call(this, key);
        };
    });
    const loadedProjects = () =>
        page.evaluate(() => (window as unknown as { loadedProjects: string[] }).loadedProjects);
    const pictures = () =>
        cards(page)
            .locator('img')
            .evaluateAll((images) =>
                Promise.all(
                    images.map(async (image) => {
                        const file = await fetch((image as HTMLImageElement).src);
                        return [...new Uint8Array(await file.arrayBuffer())].join();
                    })
                )
            );
    await openApp(page);
    // Noise, so the project is as large as that of a photo.
    const noise = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1600;
        const pixels = new ImageData(1600, 1600);
        for (let at = 0; at < pixels.data.length; at += 65536) {
            crypto.getRandomValues(pixels.data.subarray(at, at + 65536));
        }
        for (let at = 3; at < pixels.data.length; at += 4) pixels.data[at] = 255;
        canvas.getContext('2d')!.putImageData(pixels, 0, 0);
        return canvas.toDataURL('image/png').split(',')[1];
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'noise.png',
        mimeType: 'image/png',
        buffer: Buffer.from(noise, 'base64'),
    });
    await expect(page.getByText('1600 × 1600 px').first()).toBeVisible();
    const download = page.waitForEvent('download');
    await saveAs(page, 'Fox');
    const file = await JSZip.loadAsync(await readFile(await (await download).path()));
    const picture = (await file.file('thumbnail.png')!.async('uint8array')).join();

    const visit = async (name: string) => {
        await page.goto('/app#projects');
        await page.reload();
        await expect(cards(page).locator('img')).toBeVisible();
        expect(await cardNames(page)).toEqual([name]);
        expect(await pictures()).toEqual([picture]);
    };
    await visit('Fox');
    expect(await loadedProjects()).toEqual([]);

    // Renaming moves the project, which loads it once, and its picture with it.
    await cardAction(page, 'Fox', 'Rename');
    await page.getByRole('textbox', { name: 'Project name' }).fill('Owl');
    await page.keyboard.press('Enter');
    await expect.poll(() => cardNames(page)).toEqual(['Owl']);
    await expect(cards(page).locator('img')).toBeVisible();
    expect(await loadedProjects()).toEqual(['Fox.kproj']);
    await visit('Owl');
    expect(await loadedProjects()).toEqual([]);

    // An earlier version replaces only the project and its entry, whose picture must then show.
    await page.evaluate(
        () =>
            new Promise<void>((resolve, reject) => {
                const request = indexedDB.open('kromacut-projects');
                request.onerror = () => reject(request.error);
                request.onsuccess = () => {
                    const db = request.result;
                    const transaction = db.transaction('entries', 'readwrite');
                    const entries = transaction.objectStore('entries');
                    entries.get('Owl.kproj').onsuccess = (event) => {
                        const entry = (event.target as IDBRequest<{ modified: number }>).result;
                        entries.put({ ...entry, modified: entry.modified + 1 });
                    };
                    transaction.oncomplete = () => {
                        db.close();
                        resolve();
                    };
                };
            })
    );
    await visit('Owl');
    expect(await loadedProjects()).toEqual(['Owl.kproj']);
});

test('@smoke projects without a picture get one, and damaged files say so', async ({ page }) => {
    await fakeFolderPicker(page);
    await openApp(page);
    const { buffer } = await makeRectsPngFile(page, 'a.png', 30, 30, [[0, 0, 30, 30, '#00ff00']]);
    const zip = new JSZip();
    zip.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: { name: 'Old' } })
    );
    zip.file('image.png', buffer);
    const old = [...(await zip.generateAsync({ type: 'uint8array' }))];
    await page.evaluate(async (bytes) => {
        const root = await navigator.storage.getDirectory();
        const folder = await root.getDirectoryHandle('My projects', { create: true });
        for (const [name, content] of [
            ['Old.kproj', new Uint8Array(bytes)],
            ['Broken.kproj', 'not a project'],
        ] as const) {
            const stream = await (
                await folder.getFileHandle(name, { create: true })
            ).createWritable();
            await stream.write(content);
            await stream.close();
        }
    }, old);
    await page.goto('/app#projects');
    await page.getByTestId('projects-folder').click();
    await expect(cards(page).filter({ hasText: 'Old' }).locator('img')).toBeVisible();
    await expect(cards(page).filter({ hasText: 'Broken' }).locator('img')).toHaveCount(0);
    await page.getByRole('button', { name: 'Open Broken' }).click();
    await expect(page.getByTestId('projects-page').getByRole('alert')).toContainText(
        "This file isn't a Kromacut project"
    );
    // The message goes with the next action.
    await cardAction(page, 'Broken', 'Delete');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(cards(page)).toHaveCount(1);
    await expect(page.getByTestId('projects-page').getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Open Old' }).click();
    await expect(page.getByTestId('project-menu')).toContainText('Old');
});

test('@smoke the desktop Projects page deletes to the trash and shows files', async ({ page }) => {
    await fakeDesktopBeforeLoad(page, (desktop) => {
        let projects = [{ name: 'Fox.kproj', modified: 1000, size: 3 }];
        desktop.handle('project_folder', () => ({ name: 'Prints', path: '/home/me/Prints' }));
        desktop.handle('list_projects', () => projects);
        desktop.handle('read_project', () => new Uint8Array([1, 2, 3]).buffer);
        desktop.handle('reveal_project', () => null);
        desktop.handle('delete_project', () => {
            projects = [];
        });
    });
    await openApp(page);
    await expect(page.getByTestId('start-open-project')).toHaveText('Projects');
    await page.getByTestId('start-open-project').click();
    await cardAction(page, 'Fox', 'Show in folder');
    await cardAction(page, 'Fox', 'Delete');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('It moves to the trash.');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('No projects yet.')).toBeVisible();
    const calls = await fakeDesktopCalls(page);
    expect(calls).toContain('reveal_project');
    expect(calls.filter((call) => call === 'delete_project')).toHaveLength(1);
});
