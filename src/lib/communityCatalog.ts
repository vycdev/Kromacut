/**
 * Community catalog: filament profiles and supplier palettes that contributors add to the
 * repository's `community/` folder through pull requests. The app downloads the generated
 * `community/index.json` from GitHub, then one file at a time when the user picks it. A
 * downloaded entry becomes an ordinary saved profile or palette, so it keeps working offline.
 *
 * The `.kfil` and `.kpal` files are exactly what the app exports. Measurement context lives in a
 * `.meta.json` sidecar beside each file, so existing imports never see the extra fields.
 */
import type { CustomPalette, FilamentMaterial, SupplierPaletteInfo } from '../types';
import type { AutoPaintProfile } from './profileManager.ts';
import { CURRENT_PROFILE_VERSION, importProfiles, parseProfileFile } from './profileManager.ts';
import { CURRENT_PALETTE_VERSION, parseCustomPaletteFile } from './paletteManager.ts';
import { toHex6 } from './colorUtils.ts';
import { kebabSlug } from './nameUtils.ts';
import { sha256 } from './sha256.ts';
import { randomUuid } from './uuid.ts';

export const COMMUNITY_INDEX_SCHEMA_VERSION = 1;
export const COMMUNITY_META_SCHEMA_VERSION = 1;

/**
 * Contributions merge into `develop`, so the app reads that branch: a merged profile appears
 * without waiting for a release. Entries newer than this app's formats are skipped.
 */
export const COMMUNITY_BASE_URL =
    'https://raw.githubusercontent.com/vycdev/Kromacut/refs/heads/develop/community/';
const COMMUNITY_INDEX_URL = `${COMMUNITY_BASE_URL}index.json`;
/** Where contributors read how to add a profile or palette. */
export const COMMUNITY_GUIDE_URL =
    'https://github.com/vycdev/Kromacut/blob/develop/community/README.md';

export const COMMUNITY_MATERIALS: readonly FilamentMaterial[] = ['PLA', 'PETG'];
export const CALIBRATION_PRINTS = ['hiding-distance', 'stack-matrix', 'palette-proof'] as const;
export type CalibrationPrint = (typeof CALIBRATION_PRINTS)[number];

export interface CommunitySource {
    url: string;
    kind: 'manufacturer' | 'community';
    /** YYYY-MM-DD */
    checkedOn: string;
    redistribution: string;
}

export interface CommunityProfileFilamentMeta {
    /** The filament's `id` inside the `.kfil`. */
    id: string;
    /** The color as the brand names it, e.g. "Cyan". */
    color: string;
    batch?: string;
}

/**
 * Context for a profile. `measured` profiles come from Kromacut's calibration prints and record
 * how they were measured; `estimated` ones are chart colors with hiding distances estimated
 * from color, and record their source instead.
 */
export interface CommunityProfileMeta {
    schemaVersion: 1;
    kind: 'measured' | 'estimated';
    brand: string;
    line: string;
    material: FilamentMaterial;
    filaments: CommunityProfileFilamentMeta[];
    contributor: string;
    printer?: string;
    nozzleMm?: number;
    layerHeightMm?: number;
    firstLayerHeightMm?: number;
    /** #RRGGBB of the backing the calibration prints sat on. */
    backingColor?: string;
    lighting?: string;
    camera?: string;
    calibrationPrints?: CalibrationPrint[];
    source?: CommunitySource;
    notes?: string;
}

export interface CommunityPaletteMeta {
    schemaVersion: 1;
    brand: string;
    line: string;
    material: FilamentMaterial;
    contributor: string;
    source: CommunitySource;
    manufacturerUrl?: string;
    /** Per-color manufacturer pages, parallel to the palette colors; '' when none. */
    colorUrls?: string[];
    notes?: string;
}

interface CommunityEntryBase {
    /** Stable catalog id: `brand/line/name` for profiles, the palette's `sup_…` id for palettes. */
    id: string;
    /** File path relative to `community/`. */
    path: string;
    sha256: string;
    bytes: number;
    name: string;
}

export interface CommunityProfileEntry extends CommunityEntryBase {
    profileVersion: number;
    filaments: { name: string; color: string }[];
    evidence: { calibratedFilaments: number; stackMatrices: number; paletteProofs: number };
    meta: CommunityProfileMeta;
}

export interface CommunityPaletteEntry extends CommunityEntryBase {
    paletteVersion: number;
    colors: string[];
    colorNames: string[];
    meta: CommunityPaletteMeta;
}

export interface CommunityIndex {
    schemaVersion: number;
    profiles: CommunityProfileEntry[];
    palettes: CommunityPaletteEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

const SHA256 = /^[0-9a-f]{64}$/;
const SAFE_PATH = /^(profiles|palettes)\/[a-z0-9-]+(\/[a-z0-9-]+)*\.(kfil|kpal)$/;

type Loose = Record<string, unknown> & { meta: Record<string, unknown> };

/** The shared fields of an index entry; returns the entry for its own checks, or null. */
function entryBase(value: unknown, extension: 'kfil' | 'kpal'): Loose | null {
    return isRecord(value) &&
        typeof value.id === 'string' &&
        typeof value.path === 'string' &&
        SAFE_PATH.test(value.path) &&
        value.path.endsWith(`.${extension}`) &&
        typeof value.sha256 === 'string' &&
        SHA256.test(value.sha256) &&
        typeof value.bytes === 'number' &&
        Number.isInteger(value.bytes) &&
        value.bytes > 0 &&
        typeof value.name === 'string' &&
        isRecord(value.meta) &&
        typeof value.meta.brand === 'string' &&
        typeof value.meta.line === 'string' &&
        value.meta.schemaVersion === COMMUNITY_META_SCHEMA_VERSION
        ? (value as Loose)
        : null;
}

/**
 * Read a downloaded index. Entries this app can't use (a newer file format, or a shape it
 * doesn't know) are left out instead of failing the whole catalog.
 */
export function parseCommunityIndex(value: unknown): CommunityIndex {
    if (
        !isRecord(value) ||
        typeof value.schemaVersion !== 'number' ||
        value.schemaVersion > COMMUNITY_INDEX_SCHEMA_VERSION ||
        !Array.isArray(value.profiles) ||
        !Array.isArray(value.palettes)
    ) {
        throw new Error('Invalid community catalog');
    }
    const profiles = value.profiles.filter((value): value is CommunityProfileEntry => {
        const entry = entryBase(value, 'kfil');
        return (
            !!entry &&
            typeof entry.profileVersion === 'number' &&
            entry.profileVersion <= CURRENT_PROFILE_VERSION &&
            Array.isArray(entry.filaments) &&
            entry.filaments.every(
                (filament) =>
                    isRecord(filament) &&
                    typeof filament.name === 'string' &&
                    typeof filament.color === 'string'
            ) &&
            isRecord(entry.evidence) &&
            (entry.meta.kind === 'measured' || entry.meta.kind === 'estimated')
        );
    });
    const palettes = value.palettes.filter((value): value is CommunityPaletteEntry => {
        const entry = entryBase(value, 'kpal');
        return (
            !!entry &&
            typeof entry.paletteVersion === 'number' &&
            entry.paletteVersion <= CURRENT_PALETTE_VERSION &&
            Array.isArray(entry.colors) &&
            entry.colors.every((color) => typeof color === 'string' && toHex6(color) !== null) &&
            Array.isArray(entry.colorNames) &&
            COMMUNITY_MATERIALS.includes(entry.meta.material as FilamentMaterial)
        );
    });
    return { schemaVersion: value.schemaVersion, profiles, palettes };
}

export function communityFileUrl(entry: { path: string }): string {
    return `${COMMUNITY_BASE_URL}${entry.path}`;
}

function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Check a downloaded file against its index entry. Index and file can briefly come from
 * different commits while GitHub's cache catches up, so a mismatch asks the user to retry.
 */
export async function verifyCommunityFile(
    entry: CommunityEntryBase,
    bytes: Uint8Array<ArrayBuffer>
): Promise<string> {
    if (bytes.length !== entry.bytes || toHex(await sha256(bytes)) !== entry.sha256) {
        throw new Error('Community file changed');
    }
    return new TextDecoder().decode(bytes);
}

/** The profile in a community `.kfil`, ready for `importProfiles` as a new saved copy. */
export function communityProfileFromFile(text: string): AutoPaintProfile {
    const [raw] = parseProfileFile(text) ?? [];
    const [profile] = importProfiles([], raw ? [raw] : []).imported;
    if (!profile || profile.filaments.length === 0) throw new Error('Invalid community profile');
    // A fresh id: downloading again must never overwrite a copy the user has since edited.
    return { ...profile, id: randomUuid() };
}

/**
 * The palette in a community `.kpal`. It keeps its catalog id, so a project saved with the
 * built-in supplier palette of that id finds it again, and carries its brand, line and
 * material for the filament matcher.
 */
export function communityPaletteFromFile(
    text: string,
    entry: CommunityPaletteEntry
): CustomPalette {
    const [raw] = parseCustomPaletteFile(text) ?? [];
    if (!raw || !Array.isArray(raw.colors)) throw new Error('Invalid community palette');
    const colors = raw.colors.map((color) => (typeof color === 'string' ? toHex6(color) : null));
    if (colors.length === 0 || colors.some((color) => color === null)) {
        throw new Error('Invalid community palette');
    }
    const supplier: SupplierPaletteInfo = {
        brand: entry.meta.brand,
        line: entry.meta.line,
        material: entry.meta.material,
    };
    const now = Date.now();
    return {
        id: entry.id,
        name: entry.name,
        version: CURRENT_PALETTE_VERSION,
        colors: colors as string[],
        colorNames: Array.isArray(raw.colorNames)
            ? raw.colorNames.map((name) => (typeof name === 'string' ? name : ''))
            : undefined,
        supplier,
        createdAt: now,
        updatedAt: now,
    };
}

/** Lower-case kebab slug used for community folder and file names. */
export const communitySlug = kebabSlug;

/**
 * The catalog for this session. A failed download is forgotten, so opening the dialog again
 * retries; a successful one is reused until the page reloads.
 */
let catalogRequest: Promise<CommunityIndex> | null = null;
/** The index is about 20 KB. Without an answer by then the dialog offers to try again. */
const INDEX_TIMEOUT_MS = 30_000;

async function downloadCommunityIndex(): Promise<CommunityIndex> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), INDEX_TIMEOUT_MS);
    try {
        const response = await fetch(COMMUNITY_INDEX_URL, {
            cache: 'no-cache',
            signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Community catalog: HTTP ${response.status}`);
        return parseCommunityIndex(await response.json());
    } finally {
        clearTimeout(timer);
    }
}

export function loadCommunityIndex(): Promise<CommunityIndex> {
    catalogRequest ??= downloadCommunityIndex().catch((error: unknown) => {
        catalogRequest = null;
        throw error;
    });
    return catalogRequest;
}

/** Download one catalog file and check it against its index entry. */
export async function downloadCommunityFile(entry: CommunityEntryBase): Promise<string> {
    const response = await fetch(communityFileUrl(entry), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Community file: HTTP ${response.status}`);
    return verifyCommunityFile(entry, new Uint8Array(await response.arrayBuffer()));
}
