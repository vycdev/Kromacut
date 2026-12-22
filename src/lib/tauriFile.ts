/** Streams a blob into a temporary file the desktop app opened, then puts it in place. */
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-fs';
import { translate } from './i18n.ts';

async function streamBlob(filePath: string, blob: Blob) {
    const file = await open(filePath, {
        read: false,
        write: true,
        create: true,
        truncate: true,
    });
    const reader = blob.stream().getReader();

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            let offset = 0;
            while (offset < value.byteLength) {
                const written = await file.write(value.subarray(offset));
                if (written === 0) throw new Error(translate('messages:files.writeFailed'));
                offset += written;
            }
        }
    } finally {
        reader.releaseLock();
        await file.close();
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
