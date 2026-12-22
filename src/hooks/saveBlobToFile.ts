import { invoke, isTauri } from '@tauri-apps/api/core';
import { message, save } from '@tauri-apps/plugin-dialog';
import { translate } from '../lib/i18n';
import { writeTauriFile } from '../lib/tauriFile';
import { translateMessage } from '../lib/runtimeMessages.ts';
import type { RuntimeMessage } from '../types';

interface SaveBlobOptions {
    defaultFileName: string;
    extension: string;
    /** The file type's name in the save dialog: a catalog code, or already translated text. */
    filterName: RuntimeMessage;
}

async function writeBlobToTauriFile(filePath: string, blob: Blob) {
    await writeTauriFile(await invoke<string>('begin_safe_file_save', { path: filePath }), blob);
}

export async function saveBlobToFile(blob: Blob, options: SaveBlobOptions): Promise<string | null> {
    if (isTauri()) {
        const filePath = await save({
            title: translate('messages:files.save', {
                format: translateMessage(options.filterName),
            }),
            defaultPath: options.defaultFileName,
            filters: [
                {
                    name: translateMessage(options.filterName),
                    extensions: [options.extension],
                },
            ],
        });

        if (!filePath) return null;

        await writeBlobToTauriFile(filePath, blob);
        await message(translate('messages:files.saved', { path: filePath }), {
            title: 'Kromacut',
            kind: 'info',
        });
        return filePath;
    }

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = options.defaultFileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return options.defaultFileName;
}
