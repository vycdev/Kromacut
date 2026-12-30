import type { Filament } from '../types';
import {
    APPEARANCE_PROFILE_SCHEMA_VERSION,
    createEmptyAppearanceProfile,
    fingerprintAppearanceFilaments,
    fingerprintCompletedAppearanceEvidence,
    matrixMatchesFilaments,
    sanitizeAppearanceProfile,
    serializeAppearanceProfile,
    type AppearanceProfileV1,
} from './appearanceProfile.ts';
import { FRONTLIT_TD_SCALE, sanitizeFrontlitCalibration } from './calibration.ts';
import { sanitizeFilamentSlicerSettings } from './filamentSlicerSettings.ts';
import { parseHexRgb } from './colorSpace.ts';
import { normalizeHexColor, toHex6 } from './colorUtils.ts';
import { normalizeLibrary, type LibraryFilament } from './filamentLibrary.ts';
import { mergeImport, parseCollectionFile, type ImportSummary } from './collectionImport.ts';
import { underscoredFileStem } from './fileName.ts';
import { FILAMENT_LIBRARY_ID, FILAMENT_LIBRARY_NAME, isTemplateProfileId } from './reservedIds.ts';
import {
    parseStoredRecords,
    readStoredProfiles,
    setStoredProfileNormalizer,
    writeStoredProfiles,
} from './profileStorage.ts';
import { STORAGE_KEYS } from './storageKeys.ts';
import { randomUuid } from './uuid.ts';

export interface AutoPaintProfile {
    id: string;
    name: string;
    version: number;
    filaments: Filament[];
    appearance?: AppearanceProfileV1;
    createdAt: number;
    updatedAt: number;
}

/**
 * Profile schema versions:
 * - v1: uncalibrated `td` stored on the conventional backlit TD scale (~1–6 mm)
 *   and scaled ×0.1 at simulation time.
 * - v2: `td` always stores the frontlit hiding distance (mm) directly, for
 *   calibrated and uncalibrated filaments alike.
 * - v3: optional, versioned appearance proof records and raw judgments.
 */
export const CURRENT_PROFILE_VERSION = 3;

/** Schema version that introduced hiding-distance td storage. The td migration
 *  applies to profiles below this version only — never re-gate it on
 *  CURRENT_PROFILE_VERSION, or a future bump would re-scale v2 profiles. */
export const TD_MIGRATION_VERSION = 2;

const LAST_PROFILE_KEY = STORAGE_KEYS.autoPaintLastProfileId;

let cachedProfilesRaw: string | null | undefined;
let cachedProfiles: AutoPaintProfile[] | undefined;
let cachedLibrary: { filaments: LibraryFilament[]; updatedAt: number } = emptyLibrary();
/** Stored entries the last load could not read; saving keeps them rather than dropping them. */
let unreadableEntries: unknown[] = [];
const libraryListeners = new Set<() => void>();

function emptyLibrary() {
    return { filaments: [], updatedAt: 0 };
}

function rememberProfiles(
    raw: string | null,
    profiles: AutoPaintProfile[],
    library: typeof cachedLibrary = emptyLibrary()
): AutoPaintProfile[] {
    cachedProfilesRaw = raw;
    cachedProfiles = profiles;
    const changed = library.filaments !== cachedLibrary.filaments;
    cachedLibrary = library;
    // Later, because the library is also read while React renders.
    if (changed) queueMicrotask(() => libraryListeners.forEach((listener) => listener()));
    return profiles;
}

function conventionalTdToFrontlit(td: number): number {
    return Math.round(td * FRONTLIT_TD_SCALE * 1e4) / 1e4;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object';
}

function hasDuplicateFilamentIds(filaments: readonly unknown[]): boolean {
    const ids = new Set<string>();
    for (const filament of filaments) {
        if (!isRecord(filament) || typeof filament.id !== 'string') continue;
        if (ids.has(filament.id)) return true;
        ids.add(filament.id);
    }
    return false;
}

function reserveUniqueFilamentId(preferredId: string, usedIds: Set<string>): string {
    let id = preferredId;
    let suffix = 2;
    while (usedIds.has(id)) id = `${preferredId}-${suffix++}`;
    usedIds.add(id);
    return id;
}

/**
 * Repair legacy working-state collisions without dropping either filament.
 * Profile imports use stricter rejection because their ids can own appearance
 * evidence; the standalone working list can safely retain rows under new ids.
 */
export function repairDuplicateFilamentIds(filaments: readonly Filament[]): Filament[] {
    const usedIds = new Set<string>();
    return filaments.map((filament) => {
        const id = reserveUniqueFilamentId(filament.id, usedIds);
        return id === filament.id ? filament : { ...filament, id };
    });
}

/** Files can write a color as `hsl(…)`, which planning reads as black. Hex stays as written. */
const readableColor = (color: string): string =>
    parseHexRgb(color) ? color : (toHex6(color) ?? color);

export function sanitizeProfileFilament(value: unknown): Filament | null {
    if (!isRecord(value)) return null;
    if (
        typeof value.id !== 'string' ||
        typeof value.color !== 'string' ||
        typeof value.td !== 'number' ||
        !Number.isFinite(value.td) ||
        value.td <= 0
    ) {
        return null;
    }

    const filament: Filament = {
        id: value.id,
        color: readableColor(value.color),
        td: value.td,
    };
    if (typeof value.name === 'string') filament.name = value.name;
    if (typeof value.brand === 'string') filament.brand = value.brand;
    const slicer = sanitizeFilamentSlicerSettings(value.slicer);
    if (slicer) filament.slicer = slicer;

    const calibration = sanitizeFrontlitCalibration(value.calibration);
    if (calibration) {
        // Backfill the calibrated color for records saved before the field
        // existed: on load the current color IS the color it was calibrated for
        // (no edit has happened yet), so this activates color-mismatch
        // protection for legacy calibrations without discarding them.
        filament.calibration =
            calibration.filamentColor === undefined
                ? { ...calibration, filamentColor: filament.color }
                : { ...calibration, filamentColor: readableColor(calibration.filamentColor) };
    }
    return filament;
}

/**
 * Convert a schema-v1 filament to v2 semantics: uncalibrated tds move from the
 * conventional backlit TD scale to the frontlit hiding distance (×0.1);
 * calibrated filaments re-sync to their measured scalar. Must run exactly once
 * per filament, gated by the stored schema version.
 */
export function migrateLegacyFilamentTd(filament: Filament): Filament {
    const calibration = sanitizeFrontlitCalibration(filament.calibration);
    if (calibration) {
        return { ...filament, td: calibration.tdSingleValue };
    }
    // Round away binary-float noise from the ×0.1 (e.g. 1.1 → 0.11000000000000001);
    // 4 decimals is far below the optical resolution of any read.
    return { ...filament, td: conventionalTdToFrontlit(filament.td) };
}

/**
 * The one td-migration gate for every store of filaments (profiles, the Auto-paint working list):
 * true when a record saved under `schemaVersion` still holds conventional backlit tds.
 */
export function needsLegacyTdMigration(schemaVersion: number): boolean {
    return schemaVersion < TD_MIGRATION_VERSION;
}

/** Migrates filaments read from a record saved under `schemaVersion`, once, as the gate says. */
export function migrateLegacyFilamentsTd(filaments: Filament[], schemaVersion: number): Filament[] {
    return needsLegacyTdMigration(schemaVersion)
        ? filaments.map(migrateLegacyFilamentTd)
        : filaments;
}

function sanitizeProfileFilaments(value: unknown[], version: number): Filament[] {
    const filaments = value
        .map((filament) => sanitizeProfileFilament(filament))
        .filter((filament): filament is Filament => filament !== null);
    return migrateLegacyFilamentsTd(filaments, version);
}

/**
 * Stored records a newer build wrote (a later profile or appearance schema), by the profile this
 * build loaded from each. This build cannot read their new fields, so saving one it left as it
 * was writes the stored record back unchanged instead of downgrading it. A profile the user
 * edits here is saved in this build's format: the edit wins.
 */
const newerProfileRecords = new WeakMap<AutoPaintProfile, Record<string, unknown>>();

function isNewerProfileRecord(value: Record<string, unknown>): boolean {
    if (typeof value.version === 'number' && value.version > CURRENT_PROFILE_VERSION) return true;
    const appearance = value.appearance;
    return (
        isRecord(appearance) &&
        typeof appearance.schemaVersion === 'number' &&
        appearance.schemaVersion > APPEARANCE_PROFILE_SCHEMA_VERSION
    );
}

/** Whether two newer builds' records hold the same data, ignoring id, name and timestamps. */
function newerRecordsEqual(
    saved: Record<string, unknown> | undefined,
    incoming: Record<string, unknown>
): boolean {
    if (!saved) return false;
    const content = (record: Record<string, unknown>) =>
        JSON.stringify({ ...record, id: '', name: '', createdAt: 0, updatedAt: 0 });
    return content(saved) === content(incoming);
}

/** True for a record a newer build saved; a library edit leaves it alone (see above). */
export function isNewerBuildProfile(profile: AutoPaintProfile): boolean {
    return newerProfileRecords.has(profile);
}

/** What saving writes for a profile: a newer build's record unchanged, or the profile itself. */
export function storedProfileRecord(profile: AutoPaintProfile): unknown {
    return newerProfileRecords.get(profile) ?? profile;
}

type ReadableRecord = Record<string, unknown> & { id: string; name: string; filaments: unknown[] };

/** Whether a stored record has what every profile needs to load. */
function isReadableRecord(value: unknown): value is ReadableRecord {
    return (
        isRecord(value) &&
        typeof value.id === 'string' &&
        typeof value.name === 'string' &&
        Array.isArray(value.filaments)
    );
}

function sanitizeProfile(value: unknown): AutoPaintProfile | null {
    if (!isReadableRecord(value)) return null;
    const hadDuplicateFilamentIds = hasDuplicateFilamentIds(value.filaments);
    const version = typeof value.version === 'number' ? value.version : 1;
    const now = Date.now();
    const sanitizedFilaments = sanitizeProfileFilaments(value.filaments, version);
    const profile: AutoPaintProfile = {
        // A reserved template id in storage would shadow the built-in template
        // and be undeletable — re-assign such profiles a fresh user id.
        id: isTemplateProfileId(value.id) ? randomUuid() : value.id,
        name: value.name,
        version: CURRENT_PROFILE_VERSION,
        filaments: hadDuplicateFilamentIds
            ? repairDuplicateFilamentIds(sanitizedFilaments)
            : sanitizedFilaments,
        createdAt: typeof value.createdAt === 'number' ? value.createdAt : now,
        updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : now,
    };
    // Duplicate ids make profile-level proof/matrix foreign keys ambiguous.
    // Preserve every filament row but intentionally discard only that evidence.
    if (!hadDuplicateFilamentIds) {
        const appearance = sanitizeAppearanceProfile(value.appearance);
        if (appearance) profile.appearance = appearance;
    }
    // A repaired record is saved in this build's format so the repair sticks.
    if (profile.id === value.id && !hadDuplicateFilamentIds && isNewerProfileRecord(value)) {
        newerProfileRecords.set(profile, value);
    }
    return profile;
}

// Cross-tab saves compare stored profiles in the form loading gives them.
setStoredProfileNormalizer(sanitizeProfile);

const isLibraryRecord = (record: unknown) => isRecord(record) && record.id === FILAMENT_LIBRARY_ID;

export function loadProfiles(): AutoPaintProfile[] {
    try {
        const raw = readStoredProfiles();
        if (raw === cachedProfilesRaw && cachedProfiles) return cachedProfiles;
        const stored: unknown[] = parseStoredRecords(raw);
        const libraryRecord = sanitizeProfile(stored.find(isLibraryRecord));
        const library = {
            filaments: normalizeLibrary(libraryRecord?.filaments ?? []),
            updatedAt: libraryRecord?.updatedAt ?? 0,
        };
        const parsed = stored.filter((record) => !isLibraryRecord(record));
        const readable = parsed.filter(isReadableRecord);
        const hadReservedId = readable.some((profile) => isTemplateProfileId(profile.id));
        const hadDuplicateFilamentIds = readable.some((profile) =>
            hasDuplicateFilamentIds(profile.filaments)
        );
        const reassignedProfileIds = new Map<string, string>();
        unreadableEntries = [];
        const profiles = parsed
            .map((profile) => {
                const sanitized = sanitizeProfile(profile);
                if (!sanitized) unreadableEntries.push(profile);
                if (
                    sanitized &&
                    isRecord(profile) &&
                    typeof profile.id === 'string' &&
                    sanitized.id !== profile.id &&
                    !reassignedProfileIds.has(profile.id)
                ) {
                    // Preserve the profile that a duplicated id resolved to
                    // before migration: callers search stored profiles in
                    // array order, so the first matching profile wins.
                    reassignedProfileIds.set(profile.id, sanitized.id);
                }
                return sanitized;
            })
            .filter((profile): profile is AutoPaintProfile => profile !== null);
        // Persist re-assigned template ids and repaired duplicate filament ids
        // so both migrations stay stable across reloads.
        rememberProfiles(raw, profiles, library);
        const migrated = hadReservedId || hadDuplicateFilamentIds;
        const migrationPersisted = migrated && saveProfilesToStorage(profiles, library.filaments);
        if (migrationPersisted) {
            const lastProfileId = loadLastProfileId();
            const reassignedLastProfileId = lastProfileId
                ? reassignedProfileIds.get(lastProfileId)
                : undefined;
            if (reassignedLastProfileId) saveLastProfileId(reassignedLastProfileId);
        }
        return profiles;
    } catch {
        return [];
    }
}

/** The stored filament library; empty until something is saved in it. */
export function loadFilamentLibrary(): LibraryFilament[] {
    loadProfiles();
    return cachedLibrary.filaments;
}

/** The library as this tab last read or saved it, before another tab's changes are loaded. */
export function lastFilamentLibrary(): LibraryFilament[] {
    return cachedLibrary.filaments;
}

/** Calls `listener` after `lastFilamentLibrary` changes; returns how to stop. */
export function subscribeToFilamentLibrary(listener: () => void): () => void {
    libraryListeners.add(listener);
    return () => libraryListeners.delete(listener);
}

/**
 * The profile list as stored: the profiles, then the library's record. An emptied library keeps
 * its record, so a filament another tab adds meanwhile is not taken for one deleted here.
 */
function storedProfileListText(
    profiles: readonly unknown[],
    library: typeof cachedLibrary
): string {
    const records = [...profiles];
    if (library.updatedAt > 0) {
        records.push({
            id: FILAMENT_LIBRARY_ID,
            name: FILAMENT_LIBRARY_NAME,
            version: CURRENT_PROFILE_VERSION,
            filaments: library.filaments,
            createdAt: 0,
            updatedAt: library.updatedAt,
        } satisfies AutoPaintProfile);
    }
    return JSON.stringify(records);
}

/**
 * Parse and prepare saved calibration data while the 2D workspace is idle.
 * This keeps a large profile's first completed-evidence fingerprint out of the
 * synchronous render that opens the 3D controls.
 */
export function prewarmAutoPaintProfiles(): void {
    const profiles = loadProfiles();
    const activeProfileId = loadLastProfileId();
    const activeProfile = profiles.find((profile) => profile.id === activeProfileId);
    if (activeProfile) {
        fingerprintCompletedAppearanceEvidence(activeProfile.appearance);
        serializeAppearanceProfile(activeProfile.appearance);
    }
}

export function loadLastProfileId(): string | null {
    try {
        return localStorage.getItem(LAST_PROFILE_KEY);
    } catch {
        return null;
    }
}

export function saveLastProfileId(id: string | null) {
    try {
        if (id) {
            localStorage.setItem(LAST_PROFILE_KEY, id);
        } else {
            localStorage.removeItem(LAST_PROFILE_KEY);
        }
    } catch {
        // ignore
    }
}

/**
 * Returns false when the list is refused or storage rejects it. With IndexedDB
 * the write finishes after this returns; profileStorage reports a late failure.
 */
export function saveProfilesToStorage(
    profiles: AutoPaintProfile[],
    /** The library to save with them; without it the stored one is kept. */
    filaments: LibraryFilament[] = loadFilamentLibrary()
): boolean {
    try {
        if (profiles.some((profile) => hasDuplicateFilamentIds(profile.filaments))) return false;
        // Reads the entries to keep from what is stored now.
        loadProfiles();
        const library =
            filaments === cachedLibrary.filaments
                ? cachedLibrary
                : { filaments, updatedAt: Date.now() };
        const raw = storedProfileListText(
            [...profiles.map(storedProfileRecord), ...unreadableEntries],
            library
        );
        writeStoredProfiles(raw);
        rememberProfiles(raw, profiles, library);
        return true;
    } catch {
        return false;
    }
}

/**
 * Saves the library alone. The stored profiles stay exactly as they are, so filling the library
 * the first time does not rewrite data from an older version. Returns false when it cannot save.
 * `automatic` is for entries the app added by itself: with storage full they are left unsaved
 * rather than taking the space of the image recovery copy.
 */
export function saveFilamentLibrary(filaments: LibraryFilament[], automatic = false): boolean {
    try {
        const profiles = loadProfiles();
        const stored = parseStoredRecords(readStoredProfiles());
        const library = { filaments, updatedAt: Date.now() };
        const raw = storedProfileListText(
            stored.filter((record) => !isLibraryRecord(record)),
            library
        );
        writeStoredProfiles(raw, automatic);
        rememberProfiles(raw, profiles, library);
        return true;
    } catch {
        return false;
    }
}

export function createProfile(
    name: string,
    filaments: Filament[],
    template?: AutoPaintProfile
): AutoPaintProfile {
    const now = Date.now();
    const copyEvidence =
        template?.appearance &&
        isTemplateProfileId(template.id) &&
        profileFilamentsEqual(template.filaments, filaments);
    return {
        id: randomUuid(),
        name: name.trim(),
        version: CURRENT_PROFILE_VERSION,
        filaments: repairDuplicateFilamentIds(filaments).map((f) => ({ ...f })),
        ...(copyEvidence ? { appearance: structuredClone(template.appearance) } : {}),
        createdAt: now,
        updatedAt: now,
    };
}

/** Build the exact profile payload exported by the UI without attaching stale appearance evidence. */
export function buildProfileExportSnapshot(
    active: AutoPaintProfile | undefined,
    filaments: readonly Filament[],
    isDirty: boolean
): AutoPaintProfile {
    if (active && !isTemplateProfileId(active.id) && !isDirty) {
        // A newer build's record, left unchanged here, exports as it was stored.
        const newer = newerProfileRecords.get(active);
        if (newer) return structuredClone(newer) as unknown as AutoPaintProfile;
        return {
            ...active,
            filaments: filaments.map((filament) => ({ ...filament })),
            updatedAt: Date.now(),
        };
    }
    const name =
        active && !isTemplateProfileId(active.id) && isDirty
            ? `${active.name} (unsaved edits)`
            : (active?.name ?? 'Exported Profile');
    return createProfile(name, [...filaments], isDirty ? undefined : active);
}

export function overwriteProfile(
    profiles: AutoPaintProfile[],
    id: string,
    filaments: Filament[]
): AutoPaintProfile[] {
    const hadDuplicateFilamentIds = hasDuplicateFilamentIds(filaments);
    const repairedFilaments = repairDuplicateFilamentIds(filaments);
    return profiles.map((profile) => {
        if (profile.id !== id) return profile;
        const updated: AutoPaintProfile = {
            ...profile,
            filaments: repairedFilaments.map((filament) => ({ ...filament })),
            updatedAt: Date.now(),
        };
        if (hadDuplicateFilamentIds) delete updated.appearance;
        return updated;
    });
}

export function renameProfile(
    profiles: AutoPaintProfile[],
    id: string,
    name: string
): AutoPaintProfile[] {
    const trimmedName = name.trim();
    if (!trimmedName) return profiles;

    return profiles.map((p) =>
        p.id === id
            ? {
                  ...p,
                  name: trimmedName,
                  updatedAt: Date.now(),
              }
            : p
    );
}

export function deleteProfile(profiles: AutoPaintProfile[], id: string): AutoPaintProfile[] {
    return profiles.filter((p) => p.id !== id);
}

/**
 * Check if two filament arrays have identical persisted profile data (order-sensitive). Slicer
 * settings are left out: they belong to the filament library, not to one profile.
 */
const filamentCalibrationSignature = (filament: Filament) =>
    JSON.stringify(filament.calibration ?? null);

export function profileFilamentsEqual(a: Filament[], b: Filament[]): boolean {
    if (a.length !== b.length) return false;
    return a.every(
        (af, i) =>
            af.id === b[i].id &&
            af.color === b[i].color &&
            af.td === b[i].td &&
            (af.name ?? '') === (b[i].name ?? '') &&
            (af.brand ?? '') === (b[i].brand ?? '') &&
            filamentCalibrationSignature(af) === filamentCalibrationSignature(b[i])
    );
}

/**
 * Runtime evidence only. A reduced palette can still print individual measured recipes,
 * but palette proofs and judgments belong to the full setup. Never export this view.
 */
export function appearanceForFilaments(
    profile: AutoPaintProfile | undefined,
    working: Filament[]
): AppearanceProfileV1 | undefined {
    if (!profile?.appearance) return undefined;
    const { appearance, filaments } = profile;
    if (working === filaments || profileFilamentsEqual(filaments, working)) return appearance;
    if (!working.length || working.length >= filaments.length || !appearance.stackMatrices?.length)
        return undefined;
    const ids = new Set(working.map((f) => f.id));
    if (
        ids.size !== working.length ||
        !profileFilamentsEqual(
            filaments.filter((f) => ids.has(f.id)),
            working
        )
    )
        return undefined;

    const owner = fingerprintAppearanceFilaments(filaments);
    const selected = fingerprintAppearanceFilaments(working);
    const stackMatrices = appearance.stackMatrices.flatMap((matrix) => {
        // Verify against the original profile before binding a copy to the working list.
        // Keep the board's index table intact, including gaps left by removed filaments.
        // A board measured before the profile had more filaments matches the smaller list itself.
        if (
            matrix.status !== 'complete' ||
            matrix.alignmentVerified === false ||
            (matrix.process.filamentProfileFingerprint !== selected &&
                !matrixMatchesFilaments(matrix, owner, filaments)) ||
            !ids.has(matrix.filaments[matrix.backingFilamentIndex].id)
        )
            return [];
        const samples = matrix.samples.filter(
            (sample) =>
                sample.measuredColor &&
                sample.stack.every((index) => ids.has(matrix.filaments[index].id))
        );
        if (!samples.length) return [];
        return [
            {
                ...matrix,
                process: { ...matrix.process, filamentProfileFingerprint: selected },
                samples,
            },
        ];
    });
    return stackMatrices.length ? { ...createEmptyAppearanceProfile(), stackMatrices } : undefined;
}

function appearanceEqual(
    a: AppearanceProfileV1 | undefined,
    b: AppearanceProfileV1 | undefined
): boolean {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function appearanceHasEvidence(appearance: AppearanceProfileV1 | undefined): boolean {
    return Boolean(
        appearance &&
        (appearance.proofs.length > 0 ||
            appearance.viewingSessions.length > 0 ||
            appearance.targetJudgments.length > 0 ||
            (appearance.stackMatrices?.length ?? 0) > 0)
    );
}

/** Most filaments one imported profile may hold, the same limit project files use. */
export const MAX_IMPORTED_PROFILE_FILAMENTS = 256;
/**
 * Largest hiding distance an imported filament may have, in mm. Real filaments are far below
 * it; past it a value is a broken file, and would print one band many millimetres thick.
 */
export const MAX_IMPORTED_HIDING_DISTANCE = 100;

/** A filament from a file that Auto-paint can use: a readable color and a real hiding distance. */
function isUsableImportedFilament(filament: Filament): boolean {
    return toHex6(filament.color) !== null && filament.td <= MAX_IMPORTED_HIDING_DISTANCE;
}

/** Most filaments one file may add to the library: a large spool list, but not a broken file. */
const MAX_IMPORTED_LIBRARY_FILAMENTS = 2000;

/** Every usable filament in imported profiles, for the library. */
export function importableFilaments(incoming: readonly AutoPaintProfile[]): Filament[] {
    return incoming
        .flatMap((raw) =>
            Array.isArray(raw?.filaments)
                ? sanitizeProfileFilaments(
                      raw.filaments.slice(0, MAX_IMPORTED_LIBRARY_FILAMENTS),
                      typeof raw.version === 'number' ? raw.version : 1
                  )
                : []
        )
        .filter(isUsableImportedFilament)
        .slice(0, MAX_IMPORTED_LIBRARY_FILAMENTS);
}

export interface ImportResult extends ImportSummary<AutoPaintProfile> {
    profiles: AutoPaintProfile[];
    /** Every usable profile in file order, also those skipped because a saved one is the same. */
    accepted: AutoPaintProfile[];
}

/**
 * Import one or more profiles with duplicate prevention:
 * - ID match: overwrite existing profile
 * - Content match (different ID): skip
 * - Name match (different ID, different content): rename with numeric suffix
 *
 * Ids in `reservedIds` (built-in template ids) are never accepted from a
 * file; such profiles get a fresh UUID instead.
 */
export function importProfiles(
    existing: AutoPaintProfile[],
    incoming: AutoPaintProfile[],
    reservedIds?: Set<string>
): ImportResult {
    const result: ImportResult = {
        profiles: [...existing],
        accepted: [],
        imported: [],
        resolved: [],
        skipped: [],
        rejected: [],
        overwritten: [],
        renamed: [],
    };

    for (const raw of incoming) {
        // Validate required fields
        if (!raw || typeof raw.name !== 'string' || !Array.isArray(raw.filaments)) continue;
        if (hasDuplicateFilamentIds(raw.filaments)) {
            result.skipped.push(`${raw.name} (duplicate filament ids)`);
            continue;
        }

        // Thousands of filaments would stall Auto-paint; projects keep the same limit.
        if (raw.filaments.length > MAX_IMPORTED_PROFILE_FILAMENTS) {
            result.rejected!.push(`${raw.name} (too many filaments)`);
            continue;
        }

        const rawVersion = typeof raw.version === 'number' ? raw.version : 1;
        // Saved profiles load as they were stored; only a file's unusable rows are left out here.
        const validFilaments = sanitizeProfileFilaments(raw.filaments, rawVersion).filter(
            isUsableImportedFilament
        );
        if (raw.filaments.length > 0 && validFilaments.length === 0) {
            result.rejected!.push(`${raw.name} (no usable filaments)`);
            continue;
        }

        const now = Date.now();
        const profile: AutoPaintProfile = {
            id:
                raw.id &&
                typeof raw.id === 'string' &&
                !reservedIds?.has(raw.id) &&
                !isTemplateProfileId(raw.id) &&
                raw.id !== FILAMENT_LIBRARY_ID
                    ? raw.id
                    : randomUuid(),
            name: raw.name,
            version: CURRENT_PROFILE_VERSION,
            filaments: validFilaments,
            createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
            updatedAt: now,
        };
        const appearance = sanitizeAppearanceProfile(raw.appearance);
        if (appearance) profile.appearance = appearance;

        // A same-id file without usable appearance data must not erase newer
        // Palette Proof or Stack Matrix evidence. Import it as a separate copy;
        // the name collision path below will make the fork visible to the user.
        // A saved record from a newer build may hold evidence this build cannot read at all.
        const collidingProfile = result.profiles.find((candidate) => candidate.id === profile.id);
        if (
            (collidingProfile && newerProfileRecords.has(collidingProfile)) ||
            (appearanceHasEvidence(collidingProfile?.appearance) &&
                !appearanceHasEvidence(profile.appearance))
        ) {
            profile.id = randomUuid();
        }

        // A file a newer build exported keeps what this build cannot read, under the id and
        // name it was imported as, until the profile is edited here (see newerProfileRecords).
        // Only the filaments accepted here keep their unknown fields.
        const rawRecord = raw as unknown as Record<string, unknown>;
        const accepted = new Set(validFilaments.map((filament) => filament.id));
        const newerRecord = isNewerProfileRecord(rawRecord)
            ? {
                  ...rawRecord,
                  filaments: raw.filaments.filter(
                      (filament) =>
                          isRecord(filament) &&
                          typeof filament.id === 'string' &&
                          accepted.has(filament.id)
                  ),
              }
            : undefined;
        mergeImport(
            result.profiles,
            result,
            profile,
            (saved, incomingProfile) =>
                profileFilamentsEqual(saved.filaments, incomingProfile.filaments) &&
                appearanceEqual(saved.appearance, incomingProfile.appearance) &&
                // Two newer records can differ only in what this build cannot read.
                (!newerRecord || newerRecordsEqual(newerProfileRecords.get(saved), newerRecord))
        );
        result.accepted.push(profile);
        if (newerRecord && result.imported.includes(profile)) {
            newerProfileRecords.set(profile, {
                ...structuredClone(newerRecord),
                id: profile.id,
                name: profile.name,
            });
        }
    }

    return result;
}

/**
 * Parse a file's JSON content into an array of profiles to import.
 * Supports both single profile objects and arrays of profiles.
 */
export function parseProfileFile(json: string): AutoPaintProfile[] | null {
    return parseCollectionFile<AutoPaintProfile>(json, 'filaments');
}

/** Infer delimiter from the header line: tab if tabs are present, otherwise comma. */
function detectDelimiter(headerLine: string): ',' | '\t' {
    return headerLine.includes('\t') ? '\t' : ',';
}

/**
 * Parse a CSV/TSV string into rows of fields per RFC 4180: handles embedded
 * commas, "" escaped quotes, and newlines inside quoted fields.
 */
function parseCSV(content: string, delimiter: ',' | '\t'): string[][] {
    const rows: string[][] = [];
    let fields: string[] = [];
    let field = '';
    let pos = 0;
    const len = content.length;

    while (pos <= len) {
        if (pos === len) {
            fields.push(field);
            if (fields.some((f) => f.trim())) rows.push(fields);
            break;
        }

        const ch = content[pos];

        if (ch === '"') {
            pos++;
            for (;;) {
                if (pos >= len) break; // unclosed quote at EOF — accept what we have
                if (content[pos] === '"') {
                    if (pos + 1 < len && content[pos + 1] === '"') {
                        field += '"';
                        pos += 2;
                    } else {
                        pos++; // closing quote
                        break;
                    }
                } else {
                    field += content[pos++];
                }
            }
        } else if (ch === delimiter) {
            fields.push(field);
            field = '';
            pos++;
        } else if (ch === '\r') {
            pos++;
            if (pos < len && content[pos] === '\n') pos++;
            fields.push(field);
            field = '';
            if (fields.some((f) => f.trim())) rows.push(fields);
            fields = [];
        } else if (ch === '\n') {
            fields.push(field);
            field = '';
            if (fields.some((f) => f.trim())) rows.push(fields);
            fields = [];
            pos++;
        } else {
            field += ch;
            pos++;
        }
    }

    return rows;
}

/**
 * Parse a HueForge spool library CSV or TSV into a single AutoPaint profile.
 *
 * Accepts comma-separated (CSV) or tab-separated (TSV) input — detected from
 * the header row. Column order is flexible. Required columns: Color (hex),
 * TD (float). Optional: Brand, Name, Uuid.
 *
 * Quoted fields with embedded commas, newlines, and "" escaped quotes are
 * supported per RFC 4180. Rows missing Color or TD are skipped.
 *
 * A leading UTF-8 byte-order mark (U+FEFF), often added by spreadsheet
 * tools such as Excel when saving CSV/TSV, is stripped before parsing so it
 * doesn't get glued onto the first header name (e.g. "\uFEFFColor"), which
 * would otherwise make every row's Color column look missing.
 *
 * Returns null if the input has no header, no valid data rows, or cannot be
 * parsed.
 */
export function parseHueForgeCSV(
    csv: string,
    profileName = 'HueForge Import'
): AutoPaintProfile[] | null {
    if (csv.charCodeAt(0) === 0xfeff) csv = csv.slice(1);

    const firstNewline = csv.indexOf('\n');
    const headerLine = firstNewline >= 0 ? csv.slice(0, firstNewline) : csv;
    const delimiter = detectDelimiter(headerLine);
    const rows = parseCSV(csv, delimiter);
    if (rows.length < 2) return null;

    const headers = rows[0].map((h) => h.trim());

    const col = (row: string[], name: string) => {
        const i = headers.indexOf(name);
        return i >= 0 ? (row[i]?.trim() ?? '') : '';
    };

    const filaments: Filament[] = [];
    const usedFilamentIds = new Set<string>();
    for (const row of rows.slice(1)) {
        const colorRaw = col(row, 'Color');
        const color = normalizeHexColor(colorRaw, '');
        const tdRaw = col(row, 'TD');
        const conventionalTd = Number(tdRaw);
        if (
            !color ||
            !Number.isFinite(conventionalTd) ||
            conventionalTd < 0.5 ||
            conventionalTd > 10.0
        ) {
            continue;
        }

        const rawId = col(row, 'Uuid').replace(/[{}]/g, '');
        // HueForge libraries contain no Kromacut appearance evidence, so keep
        // every valid spool row while deterministically disambiguating repeated
        // UUIDs. This also keeps React keys and all downstream filament maps unique.
        const id = reserveUniqueFilamentId(rawId || randomUuid(), usedFilamentIds);
        const colorName = col(row, 'Name');
        const brand = col(row, 'Brand') || undefined;
        const name = brand && colorName ? `${brand}-${colorName}-${color}` : colorName || undefined;

        filaments.push({ id, color, td: conventionalTdToFrontlit(conventionalTd), name, brand });
    }

    if (filaments.length === 0) return null;

    const now = Date.now();
    return [
        {
            id: randomUuid(),
            name: profileName,
            version: CURRENT_PROFILE_VERSION,
            filaments,
            createdAt: now,
            updatedAt: now,
        },
    ];
}

/** Build an export blob for a profile. */
export function exportProfileBlob(profile: AutoPaintProfile): Blob {
    return new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
}

export function profileFileName(name: string): string {
    return `${underscoredFileStem(name)}.kfil`;
}
