/** Streams a blob into a temporary file the desktop app created, then puts it in place. */
import { invoke } from '@tauri-apps/api/core';
import { writeFile } from '@tauri-apps/plugin-fs';

/**
 * Appends the blob to the empty file at `filePath`. `writeFile` sends each chunk as raw bytes, while
 * the `write` of an opened file sends JSON, which took about 12 times as long.
 */
async function streamBlob(filePath: string, blob: Blob) {
    const reader = blob.stream().getReader();
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            await writeFile(filePath, value, { append: true, create: false });
        }
    } finally {
        reader.releaseLock();
    }
}

/**
 * Fills `tempPath` and renames it over its destination only once the whole blob is written, so a
 * failed save leaves an existing file as it was.
 */
export async function writeTauriFile(tempPath: string, blob: Blob) {
    try {
        await streamBlob(tempPath, blob);
    } catch (error) {
        await invoke('discard_safe_file_save', { tempPath }).catch(() => undefined);
        throw error;
    }
    await invoke('finish_safe_file_save', { tempPath });
}
