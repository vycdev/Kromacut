/**
 * The community catalog for the command line. The app downloads it from GitHub; the CLI runs
 * from a checkout, so it reads the same files from `community/` on disk.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Palette } from '../src/data/palettes.ts';
import type { AutoPaintProfile } from '../src/lib/profileManager.ts';
import {
    communityPaletteFromFile,
    communityProfileFromFile,
    parseCommunityIndex,
    type CommunityIndex,
    type CommunityProfileEntry,
} from '../src/lib/communityCatalog.ts';
import { COMMUNITY_DIR } from './communityFolder.ts';

/** Ids the built-in templates had before they moved to the catalog, so old scripts still run. */
const LEGACY_PROFILE_IDS: Record<string, string> = {
    'tpl_bambu-pla-basic': 'bambu-lab/pla-basic/chart-estimated',
    'bambu-pla-basic': 'bambu-lab/pla-basic/chart-estimated',
    'tpl_snapmaker-u1-snapspeed-pla': 'snapmaker/snapspeed-pla/u1-four-color',
    'snapmaker-u1-snapspeed-pla': 'snapmaker/snapspeed-pla/u1-four-color',
};

let index: CommunityIndex | undefined;
function communityIndex(): CommunityIndex {
    index ??= parseCommunityIndex(
        JSON.parse(readFileSync(join(COMMUNITY_DIR, 'index.json'), 'utf8'))
    );
    return index;
}

const read = (path: string) => readFileSync(join(COMMUNITY_DIR, path), 'utf8');

export interface CommunityProfileSummary {
    id: string;
    name: string;
    kind: CommunityProfileEntry['meta']['kind'];
    filamentCount: number;
    calibratedCount: number;
}

export function listCommunityProfiles(): CommunityProfileSummary[] {
    return communityIndex().profiles.map((entry) => ({
        id: entry.id,
        name: entry.name,
        kind: entry.meta.kind,
        filamentCount: entry.filaments.length,
        calibratedCount: entry.evidence.calibratedFilaments,
    }));
}

/** A catalog profile by its id (`brand/line/name`) or a former template id. */
export function findCommunityProfile(id: string): AutoPaintProfile | undefined {
    const wanted = id.toLowerCase();
    const resolved = LEGACY_PROFILE_IDS[wanted] ?? wanted;
    const entry = communityIndex().profiles.find((profile) => profile.id === resolved);
    if (!entry) return undefined;
    return { ...communityProfileFromFile(read(entry.path)), id: entry.id };
}

/** The supplier palettes, shaped like built-in palettes. */
export function communityPalettes(): Palette[] {
    return communityIndex().palettes.map((entry) => {
        const palette = communityPaletteFromFile(read(entry.path), entry);
        return {
            id: palette.id,
            label: palette.name,
            colors: palette.colors,
            size: palette.colors.length,
            group: 'supplier',
            colorNames: palette.colorNames,
        };
    });
}
