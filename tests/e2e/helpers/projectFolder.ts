import type { Page } from '@playwright/test';

/**
 * Lets the page choose a folder without a system dialog: a folder in the browser's private file
 * system, whose handles behave like real ones and can be stored. Call before `page.goto`.
 */
export async function fakeFolderPicker(page: Page, name = 'My projects') {
    await page.addInitScript((folder) => {
        Object.assign(window, {
            showDirectoryPicker: async () =>
                (await navigator.storage.getDirectory()).getDirectoryHandle(folder, {
                    create: true,
                }),
        });
    }, name);
}

/** The folder's file names and sizes, in name order. */
export const folderFiles = (page: Page, name = 'My projects') =>
    page.evaluate(async (folder) => {
        const root = await navigator.storage.getDirectory();
        const handle = await root.getDirectoryHandle(folder);
        const names: string[] = [];
        for await (const entry of (
            handle as unknown as { values(): AsyncIterable<FileSystemHandle> }
        ).values())
            names.push(entry.name);
        return names.sort();
    }, name);

export const folderFile = async (page: Page, file: string, name = 'My projects') =>
    Buffer.from(
        await page.evaluate(
            async ([folder, wanted]) => {
                const root = await navigator.storage.getDirectory();
                const handle = await (await root.getDirectoryHandle(folder)).getFileHandle(wanted);
                return [...new Uint8Array(await (await handle.getFile()).arrayBuffer())];
            },
            [name, file]
        )
    );

/** Changes the folder from outside the app. */
export const changeFolder = (
    page: Page,
    change: { write: string } | { deleteFolder: true },
    name = 'My projects'
) =>
    page.evaluate(
        async ([folder, action]) => {
            const root = await navigator.storage.getDirectory();
            if ('deleteFolder' in action) {
                await root.removeEntry(folder, { recursive: true });
                return;
            }
            const handle = await (
                await root.getDirectoryHandle(folder)
            ).getFileHandle(action.write, { create: true });
            const stream = await handle.createWritable();
            await stream.write('changed elsewhere');
            await stream.close();
        },
        [name, change] as const
    );
