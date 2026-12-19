/** The repository's community catalog, as the app has it after downloading every entry. */
import { readCommunityFile as read } from '../../cli/communityFolder.ts';
import {
    communityPaletteFromFile,
    communityProfileFromFile,
    parseCommunityIndex,
} from '../../src/lib/communityCatalog.ts';
import { referenceFilamentsFromPalettes } from '../../src/lib/filamentMatch.ts';
import type { AutoPaintProfile } from '../../src/lib/profileManager.ts';
import type { CustomPalette } from '../../src/types/index.ts';

export const COMMUNITY_INDEX = parseCommunityIndex(JSON.parse(read('index.json')));

/**
 * The six supplier palettes that used to ship with the app, downloaded. Tests use this fixed set
 * so that a new contribution doesn't move their expectations.
 */
export const SUPPLIER_PALETTES: CustomPalette[] = [
    'sup_bambu-pla-basic',
    'sup_elegoo-pla-rfid',
    'sup_polymaker-panchroma-basic',
    'sup_prusament-petg-solid',
    'sup_prusament-pla-solid',
    'sup_sunlu-pla-classic',
].map((id) => {
    const entry = COMMUNITY_INDEX.palettes.find((palette) => palette.id === id);
    if (!entry) throw new Error(`community/index.json lost the former supplier palette ${id}`);
    return communityPaletteFromFile(read(entry.path), entry);
});

/** The filament matcher's catalog with those palettes downloaded. */
export const REFERENCE_FILAMENTS = referenceFilamentsFromPalettes(SUPPLIER_PALETTES);

/** A community profile as it is saved when downloaded. */
export function downloadCommunityProfile(id: string): AutoPaintProfile {
    const entry = COMMUNITY_INDEX.profiles.find((profile) => profile.id === id);
    if (!entry) throw new Error(`No community profile ${id}`);
    return communityProfileFromFile(read(entry.path));
}
