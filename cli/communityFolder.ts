import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CommunityFile } from '../src/lib/communityValidation.ts';

/** The repository's community profiles and palettes. */
export const COMMUNITY_DIR = fileURLToPath(new URL('../community/', import.meta.url));

/**
 * One catalog file by its path in the index. Like the folder walk, it never follows a symbolic
 * link, so a link committed in place of a file can't expose anything outside the folder.
 */
export function readCommunityFile(path: string, dir = COMMUNITY_DIR): string {
    const segments = path.split('/');
    if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
        throw new Error(`community/${path}: not a catalog path`);
    }
    for (let i = 1; i <= segments.length; i++) {
        if (lstatSync(join(dir, ...segments.slice(0, i))).isSymbolicLink()) {
            throw new Error(`community/${path}: symbolic links are not allowed`);
        }
    }
    return readFileSync(join(dir, path), 'utf8');
}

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
