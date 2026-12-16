import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CommunityFile } from '../src/lib/communityValidation.ts';

/** The repository's community profiles and palettes. */
export const COMMUNITY_DIR = fileURLToPath(new URL('../community/', import.meta.url));

/**
 * Every file under `dir`, with paths relative to it. Hidden files such as .DS_Store are skipped.
 * Symbolic links are listed but never followed, so a pull request can't make the checks read a
 * file outside the folder.
 */
export function readCommunityFolder(dir = COMMUNITY_DIR): CommunityFile[] {
    const files: CommunityFile[] = [];
    const walk = (relative: string) => {
        for (const entry of readdirSync(join(dir, relative), { withFileTypes: true })) {
            if (entry.name.startsWith('.') || entry.name === 'Thumbs.db') continue;
            const path = relative ? `${relative}/${entry.name}` : entry.name;
            if (entry.isSymbolicLink()) files.push({ path, bytes: new Uint8Array(), link: true });
            else if (entry.isDirectory()) walk(path);
            else if (entry.isFile()) files.push({ path, bytes: readFileSync(join(dir, path)) });
        }
    };
    walk('');
    return files;
}
