/** The repository's community catalog, as the app has it after downloading every entry. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMUNITY_DIR } from '../../cli/communityFolder.ts';
import {
    communityPaletteFromFile,
    communityProfileFromFile,
    parseCommunityIndex,
} from '../../src/lib/communityCatalog.ts';
import { referenceFilamentsFromPalettes } from '../../src/lib/filamentMatch.ts';
import type { AutoPaintProfile } from '../../src/lib/profileManager.ts';
import type { CustomPalette } from '../../src/types/index.ts';

export const COMMUNITY_INDEX = parseCommunityIndex(
    JSON.parse(readFileSync(join(COMMUNITY_DIR, 'index.json'), 'utf8'))
);

const read = (path: string) => readFileSync(join(COMMUNITY_DIR, path), 'utf8');

/** Every supplier palette, downloaded. */
export const SUPPLIER_PALETTES: CustomPalette[] = COMMUNITY_INDEX.palettes.map((entry) =>
    communityPaletteFromFile(read(entry.path), entry)
);

/** The filament matcher's catalog with every supplier palette downloaded. */
export const REFERENCE_FILAMENTS = referenceFilamentsFromPalettes(SUPPLIER_PALETTES);

/** A community profile as it is saved when downloaded. */
export function downloadCommunityProfile(id: string): AutoPaintProfile {
    const entry = COMMUNITY_INDEX.profiles.find((profile) => profile.id === id);
    if (!entry) throw new Error(`No community profile ${id}`);
    return communityProfileFromFile(read(entry.path));
}
