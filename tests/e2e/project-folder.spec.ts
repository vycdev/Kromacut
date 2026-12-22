import { expect, test, type Page } from '@playwright/test';
import { decodeProject } from '../../src/lib/projectFile';
import { fakeDesktopBeforeLoad, fakeDesktopCalls } from './helpers/fakeDesktop';
import { changeFolder, fakeFolderPicker, folderFile, folderFiles } from './helpers/projectFolder';
import { trySample } from './helpers/sampleImage';
import { chooseProjectAction, initAppStorage, renameProject } from './helpers/workspace';

const status = (page: Page) => page.getByRole('region', { name: 'Project' }).getByRole('status');

async function openApp(page: Page) {
    await initAppStorage(page, {
        onceKey: 'project-folder-test',
        storage: { 'kromacut.language.v1': 'en' },
    });
    await page.goto('/app');
}

async function chooseFolder(page: Page) {
    await page.getByRole('button', { name: 'Open settings' }).click();
    await expect(page.getByTestId('settings-project-folder-current')).toHaveText('Not set');
    await page.getByTestId('settings-project-folder-choose').click();
    await expect(page.getByTestId('settings-project-folder-current')).toHaveText('My projects');
    await page.getByRole('button', { name: 'Close settings' }).click();
}

test('@smoke Save writes to the projects folder and never replaces another project', async ({
    page,
}) => {
    await fakeFolderPicker(page);
    await openApp(page);
    await chooseFolder(page);
    await changeFolder(page, { write: 'Fox.kproj' });
    await trySample(page);
    await renameProject(page, 'Fox');
    await chooseProjectAction(page, 'Save project');
    await expect(status(page)).toHaveText('Saved to My projects.');
    // The taken name gets a number, on the file and on the project.
    await expect(page.getByTestId('project-menu')).toContainText('Fox (2)');
    expect(await folderFiles(page)).toEqual(['Fox (2).kproj', 'Fox.kproj']);
    expect((await folderFile(page, 'Fox.kproj')).toString()).toBe('changed elsewhere');
    const saved = await decodeProject(new Blob([await folderFile(page, 'Fox (2).kproj')]));
    expect(saved.state.name).toBe('Fox');

    // Renaming the project renames its file on the next save.
    await renameProject(page, 'Den');
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => folderFiles(page)).toEqual(['Den.kproj', 'Fox.kproj']);

    // Something else changed the file: ask first.
    await changeFolder(page, { write: 'Den.kproj' });
    await chooseProjectAction(page, 'Save project');
    const changed = page.getByTestId('changed-project-dialog');
    await changed.getByRole('button', { name: 'Cancel' }).click();
    await expect(changed).toHaveCount(0);
    expect((await folderFile(page, 'Den.kproj')).toString()).toBe('changed elsewhere');
    await chooseProjectAction(page, 'Save project');
    await changed.getByRole('button', { name: 'Save a copy' }).click();
    await expect.poll(() => folderFiles(page)).toEqual(['Den (2).kproj', 'Den.kproj', 'Fox.kproj']);

    // A new image is a new project: it gets its own file.
    await page.getByTestId('project-menu').click();
    await page.getByRole('button', { name: 'New project' }).click();
    await trySample(page);
    await chooseProjectAction(page, 'Save project');
    await expect
        .poll(() => folderFiles(page))
        .toEqual(['Den (2).kproj', 'Den.kproj', 'Fox.kproj', 'Untitled.kproj']);
});

test('@smoke the projects folder is remembered, and a missing one offers a way out', async ({
    page,
}) => {
    await fakeFolderPicker(page);
    await openApp(page);
    await chooseFolder(page);
    await page.reload();
    await trySample(page);
    await chooseProjectAction(page, 'Save project');
    await expect(status(page)).toHaveText('Saved to My projects.');

    await changeFolder(page, { deleteFolder: true });
    await chooseProjectAction(page, 'Save project');
    const alert = page.getByRole('region', { name: 'Project' }).getByRole('alert');
    await expect(alert).toHaveText(
        "The projects folder can't be found. Reconnect it, or save somewhere else."
    );
    // Choosing a folder saves right away.
    await page.getByRole('button', { name: 'Choose folder…' }).click();
    await expect(status(page)).toHaveText('Saved to My projects.');
    expect(await folderFiles(page)).toEqual(['Untitled.kproj']);

    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByTestId('settings-project-folder-forget').click();
    await expect(page.getByTestId('settings-project-folder-current')).toHaveText('Not set');
    await page.getByRole('button', { name: 'Close settings' }).click();
    // Without a folder Save downloads, as before.
    const downloading = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    expect((await downloading).suggestedFilename()).toBe('Untitled.kproj');
    expect(await folderFiles(page)).toEqual(['Untitled.kproj']);
});

test('@smoke a project replaced during a slow save does not take over its file', async ({
    page,
}) => {
    await fakeFolderPicker(page);
    await page.addInitScript(() => {
        const { close } = FileSystemWritableFileStream.prototype;
        FileSystemWritableFileStream.prototype.close = async function () {
            const gate = (window as { __saveGate?: Promise<void> }).__saveGate;
            Object.assign(window, { __saving: true });
            await gate;
            return close.call(this);
        };
    });
    await openApp(page);
    await chooseFolder(page);
    await trySample(page);
    await renameProject(page, 'Fox');
    await page.evaluate(() => {
        let finish = () => {};
        const gate = new Promise<void>((resolve) => (finish = resolve));
        Object.assign(window, { __saveGate: gate, __finishSave: finish });
    });
    await chooseProjectAction(page, 'Save project');
    await page.waitForFunction(() => '__saving' in window);
    // A new image lands while the file is still being written.
    await page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 8;
        canvas.getContext('2d')!.fillRect(0, 0, 8, 8);
        const image = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)));
        const data = new DataTransfer();
        data.items.add(new File([image], 'owl.png', { type: 'image/png' }));
        window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true }));
    });
    await expect(page.getByText('8 × 8').first()).toBeVisible();
    await page.evaluate(() => (window as unknown as { __finishSave(): void }).__finishSave());
    await expect(status(page)).toHaveText('Saved to My projects.');
    const fox = await folderFile(page, 'Fox.kproj');
    await chooseProjectAction(page, 'Save project');
    await expect.poll(async () => (await folderFiles(page)).length).toBe(2);
    expect((await folderFile(page, 'Fox.kproj')).equals(fox)).toBe(true);
});

test('@smoke browsers that cannot save to folders keep downloading', async ({ page }) => {
    await page.addInitScript(() => {
        delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    });
    await openApp(page);
    await page.getByRole('button', { name: 'Open settings' }).click();
    await expect(page.getByTestId('settings-project-folder')).toHaveCount(0);
    await page.getByRole('button', { name: 'Close settings' }).click();
    await trySample(page);
    const downloading = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    expect((await downloading).suggestedFilename()).toBe('Untitled.kproj');
    await expect(status(page)).toHaveText('Project saved.');
    await page.getByTestId('project-menu').click();
    await expect(page.getByTestId('project-save-as')).toHaveCount(0);
});

test('@smoke the desktop app saves into its folder through native commands', async ({ page }) => {
    await fakeDesktopBeforeLoad(page, (desktop) => {
        const files = new Map<string, { modified: number; bytes: number[] }>();
        let writing: { name: string; bytes: number[] } | null = null;
        let clock = 1000;
        const entry = (name: string) => ({
            name,
            modified: files.get(name)!.modified,
            size: files.get(name)!.bytes.length,
        });
        Object.assign(window, { __projectFiles: files });
        desktop.handle('project_folder', () => ({ name: 'Prints', path: '/home/me/Prints' }));
        desktop.handle('list_projects', () => [...files.keys()].map(entry));
        desktop.handle('project_entry', ({ name }: { name: string }) => entry(name));
        desktop.handle(
            'begin_project_save',
            ({ name, expected }: { name: string; expected: { modified: number } | null }) => {
                const found = files.get(name);
                if (!expected && found) throw 'exists';
                if (expected && found?.modified !== expected.modified) throw 'changed';
                writing = { name, bytes: [] };
                return `/home/me/Prints/.kromacut-save-1-${clock}.tmp`;
            }
        );
        desktop.handle('plugin:fs|open', () => 7);
        desktop.handle('plugin:fs|write', (data: Uint8Array | { data: Uint8Array }) => {
            const bytes = data instanceof Uint8Array ? data : data.data;
            writing!.bytes.push(...bytes);
            const size = new Uint8Array(8);
            new DataView(size.buffer).setBigUint64(0, BigInt(bytes.length));
            return size.buffer;
        });
        desktop.handle('plugin:resources|close', () => null);
        desktop.handle('finish_safe_file_save', () => {
            files.set(writing!.name, { modified: ++clock, bytes: writing!.bytes });
            writing = null;
        });
    });
    await openApp(page);
    await trySample(page);
    await renameProject(page, 'Fox');
    await chooseProjectAction(page, 'Save project');
    await expect(status(page)).toHaveText('Saved to Prints.');
    await chooseProjectAction(page, 'Save project');
    await expect(status(page)).toHaveText('Saved to Prints.');
    const names = await page.evaluate(() => [
        ...(window as unknown as { __projectFiles: Map<string, unknown> }).__projectFiles.keys(),
    ]);
    expect(names).toEqual(['Fox.kproj']);
    const calls = await fakeDesktopCalls(page);
    expect(calls).not.toContain('plugin:dialog|save');
    expect(calls.filter((call) => call === 'begin_project_save')).toHaveLength(2);

    await page.getByRole('button', { name: 'Open settings' }).click();
    await expect(page.getByTestId('settings-project-folder')).toContainText('/home/me/Prints');
});
