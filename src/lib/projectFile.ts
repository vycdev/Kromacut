import { unzipSync } from 'fflate';
import type { BuildSettings, CustomPalette } from '../types/index.ts';
import { readBlobBytes } from './blobBytes.ts';
import { toHex6 } from './colorUtils.ts';
import {
    normalizeColorNames,
    normalizeDisabledColors,
    normalizeSupplierInfo,
} from './paletteManager.ts';
import {
    createBuildSettings,
    readStoredBuildSettings,
    type StoredBuildSettings,
} from './buildSettings.ts';
import {
    KEPT_PICTURE_MAX_SIDE,
    MAX_KEPT_RESULTS,
    type KeptResult,
    type KeptResultStats,
} from './keptResults.ts';
import {
    DEFAULT_PRINT_SETTINGS,
    normalizeFilamentSwaps,
    normalizeSmoothMeshingStrength,
    type PrintSettings,
} from './printSettingsStorage.ts';
import { readImageStyle, styleEntries } from './imageStyles.ts';
import { readPrintProfile } from './printProfile.ts';
import { SLIDER_DEFS } from './sliderDefs.ts';
import {
    isChecksum,
    readHistoryOp,
    readTextTouchUp,
    type HistoryOp,
    type TextTouchUp,
} from './historySteps.ts';
import {
    decodeArea,
    encodeArea,
    type EncodedImportantArea,
    type ImportantArea,
} from './importantArea.ts';
import { isImageGone } from './imageFile.ts';
import { StreamingZipWriter } from './zipWriter.ts';

export const PROJECT_MAX_BYTES = 128 * 1024 * 1024;
const MANIFEST_MAX_BYTES = 2 * 1024 * 1024;
const FORMAT = 'kromacut-project';
const VERSION = 1;
const CURRENT_IMAGE = 'image.png';
/**
 * A small picture of the project for the Projects page (#329). It is the archive's first entry,
 * so a page of projects reads only the start of each file; older builds ignore it.
 */
const THUMBNAIL = 'thumbnail.png';
/** Bytes from the start of a project that hold its whole thumbnail. */
export const THUMBNAIL_HEAD_BYTES = 1024 * 1024;
const MAX_PALETTES = 64;
/**
 * Undo history lives in its own entry, so older builds, which read only `project.json` and
 * `image.png`, still open the project, and long histories do not count against the manifest
 * limit those builds enforce.
 */
const HISTORY_ENTRY = 'history.json';
const HISTORY_FORMAT = 'kromacut-history';
const HISTORY_VERSION = 1;
const HISTORY_MAX_BYTES = 16 * 1024 * 1024;
/**
 * Important areas (#451) live in their own entry too. Earlier builds ignore it, and see a marking
 * step as a patch that changes no pixels.
 */
const AREAS_ENTRY = 'important-area.json';
const AREAS_FORMAT = 'kromacut-important-area';
const AREAS_VERSION = 1;
const MAX_IMAGE_PIXELS = 16_777_216;
/** Undo and redo steps a project keeps per side, nearest the current image first. */
export const MAX_PROJECT_HISTORY = 30;
/**
 * Kept results live in their own entries for the same reasons: older builds open the project
 * without them, and their filament lists do not count against the manifest limit.
 */
const KEPT_ENTRY = 'kept.json';
const KEPT_FORMAT = 'kromacut-kept-results';
const KEPT_VERSION = 1;
const KEPT_MAX_BYTES = 16 * 1024 * 1024;
const KEPT_PICTURE_MAX_BYTES = 8 * 1024 * 1024;
// ZIP headers per stored image, with room to spare.
const IMAGE_ENTRY_OVERHEAD = 1024;
// The archive's other headers.
const ARCHIVE_OVERHEAD = 64 * 1024;

type Working3D = StoredBuildSettings;

export interface ProjectState {
    name: string;
    appVersion: string;
    adjustments: Record<string, number>;
    quantize: {
        algorithm: string;
        finalColors: number;
        /** Keep detail for fixed palettes; off when missing. */
        keepDetail: boolean;
        /** Checked palettes; empty is Auto. */
        paletteIds: string[];
        /** Snapshots of the checked custom palettes. */
        palettes: CustomPalette[];
    };
    print: PrintSettings;
    working3D: Working3D;
}

/**
 * One saved history step. An image step stands alone; a patch pastes changed pixels over the
 * step before it; an operation replays on the step before it. The checksum is of the step's
 * pixels as saved, so a replay can be checked.
 */
export type ProjectStep = {
    /** The important area over the step's image; absent when nothing is marked. */
    area?: ImportantArea;
} & (
    | { kind: 'image'; image: Blob; checksum?: string }
    | {
          kind: 'patch';
          x: number;
          y: number;
          image: Blob;
          checksum: string;
          text?: TextTouchUp;
          /** The step only marked the important area. */
          mark?: true;
      }
    | { kind: 'op'; op: HistoryOp; checksum: string }
);

export interface ProjectHistory {
    /** The Kromacut version that saved the steps. */
    appVersion: string;
    /** Oldest first. The first is an image step; each later step is made from the one before. */
    past: ProjectStep[];
    /**
     * How the current image was made from the last undo step, so the step can be saved again
     * after more edits without rebuilding the steps before it.
     */
    current?: Exclude<ProjectStep, { kind: 'image' }>;
    /** Redo order: the first is made from the current image, each later one from the one before. */
    future: ProjectStep[];
    /** Steps the file had but this build could not read, so they were left out. */
    unreadable: number;
}

export interface ProjectFile {
    state: ProjectState;
    image: Blob;
    /** The important area over `image`; absent when nothing is marked. */
    area?: ImportantArea;
    /** Missing: the project opens with a fresh history. */
    history?: ProjectHistory;
    /** Builds set aside to compare with later ones. */
    kept?: KeptResult[];
    /** A small PNG of the image, for the Projects page. */
    thumbnail?: Blob;
}

const historyImagePath = (index: number) => `images/${index}.png`;
const keptPicturePath = (index: number) => `kept/${index}.png`;

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

function text(value: unknown, fallback: string) {
    return typeof value === 'string' ? value.slice(0, 256) : fallback;
}

function bounded(value: unknown, min: number, max: number, fallback: number) {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
        ? value
        : fallback;
}

function paletteFrom(value: unknown): CustomPalette | undefined {
    if (value === undefined) return undefined;
    const palette = asRecord(value);
    if (!Array.isArray(palette.colors) || !palette.colors.length || palette.colors.length > 4096) {
        throw new Error('invalid');
    }
    const colors = palette.colors.map((color: unknown) =>
        typeof color === 'string' ? toHex6(color) : null
    );
    if (!colors.every((color): color is string => !!color)) throw new Error('invalid');
    return {
        id: text(palette.id, ''),
        name: text(palette.name, 'Project palette'),
        version: bounded(palette.version, 1, 100, 2),
        createdAt: bounded(palette.createdAt, 0, Number.MAX_SAFE_INTEGER, 0),
        updatedAt: bounded(palette.updatedAt, 0, Number.MAX_SAFE_INTEGER, 0),
        colors,
        disabledColors: normalizeDisabledColors(colors, palette.disabledColors),
        colorNames: normalizeColorNames(colors, palette.colorNames),
        supplier: normalizeSupplierInfo(palette.supplier),
    };
}

function readPrintSettings(value: unknown): PrintSettings {
    const print = asRecord(value);
    const printProfile = readPrintProfile(print.printProfile);
    return {
        layerHeight: bounded(print.layerHeight, 0.01, 10, DEFAULT_PRINT_SETTINGS.layerHeight),
        slicerFirstLayerHeight: bounded(
            print.slicerFirstLayerHeight,
            0,
            10,
            DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight
        ),
        pixelSize: bounded(print.pixelSize, 0.01, 10, DEFAULT_PRINT_SETTINGS.pixelSize),
        smoothMeshingStrength: normalizeSmoothMeshingStrength(print.smoothMeshingStrength),
        filamentSwaps: normalizeFilamentSwaps(print.filamentSwaps),
        ...(printProfile ? { printProfile } : {}),
    };
}

/** Each setting is read on its own; a missing or invalid one is left out. */
function readWorking3D(value: unknown): Working3D {
    return readStoredBuildSettings(value, { maxFilaments: 256, checkFilamentColors: true });
}

/** Read supported fields independently, with defaults for fields introduced later. */
export function readProjectState(value: unknown): ProjectState {
    const state = asRecord(value);
    const preferences = asRecord(state.quantize);
    const rawAdjustments = asRecord(state.adjustments);
    const adjustments = {
        ...Object.fromEntries(
            SLIDER_DEFS.map(({ key, min, max, default: initial }) => [
                key,
                bounded(rawAdjustments[key], min, max, initial),
            ])
        ),
        ...styleEntries(readImageStyle(rawAdjustments)),
    };

    const algorithm = text(preferences.algorithm, 'kmeans');
    // Version 1 files from before multi-palette select store one `paletteId` and `palette`.
    // Unusable snapshots are ignored, so the IDs and other fields still load.
    const snapshotSources = [
        ...(Array.isArray(preferences.palettes) ? preferences.palettes : []),
        ...(preferences.palette === undefined ? [] : [preferences.palette]),
    ].slice(0, MAX_PALETTES);
    const snapshots = snapshotSources.flatMap((value) => {
        try {
            const palette = paletteFrom(value);
            return palette ? [palette] : [];
        } catch {
            return [];
        }
    });
    const rawIds: unknown[] = Array.isArray(preferences.paletteIds)
        ? preferences.paletteIds
        : typeof preferences.paletteId === 'string'
          ? [preferences.paletteId]
          : snapshots.map((palette) => palette.id);
    const paletteIds = [
        ...new Set(
            rawIds
                .filter((id): id is string => typeof id === 'string' && !!id && id !== 'auto')
                .map((id) => id.slice(0, 256))
        ),
    ].slice(0, MAX_PALETTES);
    const palettes = snapshots.filter(
        (palette, index) =>
            paletteIds.includes(palette.id) &&
            snapshots.findIndex((other) => other.id === palette.id) === index
    );
    return {
        name: text(state.name, 'Kromacut'),
        appVersion: text(state.appVersion, ''),
        adjustments,
        quantize: {
            algorithm: ['none', 'posterize', 'median-cut', 'kmeans', 'wu', 'octree'].includes(
                algorithm
            )
                ? algorithm
                : 'kmeans',
            finalColors: Math.round(bounded(preferences.finalColors, 2, 256, 16)),
            keepDetail: preferences.keepDetail === true,
            paletteIds,
            palettes,
        },
        print: readPrintSettings(state.print ?? state.threeD),
        working3D: readWorking3D(state.working3D ?? state.threeD),
    };
}

/** A project archive's entries, read one at a time with a limit on each one's expanded size. */
interface ProjectArchive {
    has(name: string): boolean;
    read(name: string | null, limit: number): Blob;
}

function openProjectArchive(bytes: Uint8Array): ProjectArchive {
    // Listing the entries reads only the central directory.
    const sizes = new Map<string, number>();
    try {
        unzipSync(bytes, {
            filter: (file) => {
                sizes.set(file.name, file.originalSize);
                return false;
            },
        });
    } catch {
        throw new Error('invalid');
    }
    if (sizes.size > MAX_ENTRIES) throw new Error('tooLarge');
    return {
        has: (name) => sizes.has(name),
        read(name, limit) {
            const declared = name === null ? undefined : sizes.get(name);
            if (name === null || declared === undefined) throw new Error('invalid');
            // An entry inflates into a buffer of its declared size, so refusing a large
            // declared size bounds the expanded read.
            if (declared > limit) throw new Error('tooLarge');
            let content: Uint8Array | undefined;
            try {
                content = unzipSync(bytes, { filter: (file) => file.name === name })[name];
            } catch {
                throw new Error('invalid');
            }
            if (!content) throw new Error('invalid');
            if (content.byteLength > limit) throw new Error('tooLarge');
            return new Blob([content as Uint8Array<ArrayBuffer>]);
        },
    };
}

export async function inspectProjectImage(image: Blob) {
    const header = await image
        .slice(0, 24)
        .arrayBuffer()
        .then(
            (bytes) => new Uint8Array(bytes),
            (error) => {
                if (isImageGone(error)) throw new Error('invalid');
                throw error;
            }
        );
    if (
        header.length !== 24 ||
        ![137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82].every(
            (byte, index) => header[index] === byte
        )
    ) {
        throw new Error('invalid');
    }
    const view = new DataView(header.buffer);
    const size = { width: view.getUint32(16), height: view.getUint32(20) };
    if (!fitsProjectImage(size.width, size.height)) throw new Error('tooLarge');
    return size;
}

/** Projects hold images up to 16.7 megapixels and 32768 pixels on a side. */
export function fitsProjectImage(width: number, height: number) {
    return (
        width > 0 &&
        height > 0 &&
        width <= 32768 &&
        height <= 32768 &&
        width * height <= MAX_IMAGE_PIXELS
    );
}

type SavedStep = { area?: number } & (
    | { kind: 'image'; image: number; checksum?: string }
    | {
          kind: 'patch';
          x: number;
          y: number;
          image: number;
          checksum: string;
          text?: TextTouchUp;
          mark?: true;
      }
    | { kind: 'op'; op: HistoryOp; checksum: string }
);

const encodedAreas = new WeakMap<ImportantArea, EncodedImportantArea>();
/** Encoded once per area: fitting the history to the file size asks again and again. */
function encodedArea(area: ImportantArea): EncodedImportantArea {
    let encoded = encodedAreas.get(area);
    if (!encoded) encodedAreas.set(area, (encoded = encodeArea(area)));
    return encoded;
}

/** Bytes an area takes in the file. */
const areaBytes = (area: ImportantArea) => encodedArea(area).runs.length + 64;

/** The history as written: steps refer to images by index, and each image is stored once. */
function serializeHistory(history: ProjectHistory) {
    const images: Blob[] = [];
    const areas: ImportantArea[] = [];
    const indexOf = (blob: Blob) => {
        if (!images.includes(blob)) images.push(blob);
        return images.indexOf(blob);
    };
    const areaIndexOf = (area: ImportantArea) => {
        if (!areas.includes(area)) areas.push(area);
        return areas.indexOf(area);
    };
    const save = ({ area, ...step }: ProjectStep): SavedStep => ({
        ...(step.kind === 'op' ? step : { ...step, image: indexOf(step.image) }),
        ...(area ? { area: areaIndexOf(area) } : {}),
    });
    const json = JSON.stringify({
        format: HISTORY_FORMAT,
        version: HISTORY_VERSION,
        appVersion: history.appVersion,
        past: history.past.map(save),
        ...(history.current && history.past.length ? { current: save(history.current) } : {}),
        future: history.future.map(save),
    });
    const bytes = new Blob([json]).size;
    const imageBytes = images.reduce((sum, blob) => sum + blob.size + IMAGE_ENTRY_OVERHEAD, 0);
    const areasBytes = areas.reduce((sum, area) => sum + areaBytes(area), 0);
    return { json, images, areas, jsonBytes: bytes, bytes: bytes + imageBytes + areasBytes };
}

/**
 * The history without steps whose image a project cannot hold (not a PNG, or over the image
 * limits), and without the steps that depend on them, so the project still saves.
 */
async function withStorableImages(history: ProjectHistory): Promise<ProjectHistory> {
    const storable = async (step: ProjectStep | undefined) =>
        !step ||
        step.kind === 'op' ||
        (await inspectProjectImage(step.image).then(
            () => true,
            (error) => {
                // Failing to read the image can pass; saving without it would lose the step.
                if (error instanceof DOMException) throw error;
                return false;
            }
        ));
    let past = history.past;
    for (let index = past.length - 1; index >= 0; index--) {
        if (!(await storable(past[index]))) {
            past = fromFirstImage(past.slice(index + 1));
            break;
        }
    }
    let future = history.future;
    for (const [index, step] of future.entries()) {
        if (!(await storable(step))) {
            future = future.slice(0, index);
            break;
        }
    }
    const current = past.length && (await storable(history.current)) ? history.current : undefined;
    return { ...history, past, future, ...(current ? { current } : { current: undefined }) };
}

/**
 * True when `history` fits in a project whose current image takes `imageBytes`, leaving the
 * most room the settings can take. Callers that can save a step whole trim to this first;
 * `encodeProject` checks again with the exact sizes.
 */
export function projectHistoryFits(
    history: ProjectHistory,
    imageBytes: number,
    area?: ImportantArea | null
): boolean {
    const { bytes, jsonBytes } = serializeHistory(history);
    const currentBytes = imageBytes + (area ? areaBytes(area) : 0);
    return (
        jsonBytes <= HISTORY_MAX_BYTES &&
        bytes <= PROJECT_MAX_BYTES - currentBytes - MANIFEST_MAX_BYTES - ARCHIVE_OVERHEAD
    );
}

/** Drops leading steps until an image step, which a replay can start from. */
function fromFirstImage(past: ProjectStep[]) {
    const first = past.findIndex((step) => step.kind === 'image');
    return first < 0 ? [] : past.slice(first);
}

/**
 * Keeps at most MAX_PROJECT_HISTORY steps per side and fits the rest in `budget` bytes. When
 * the steps are too large, the farthest are dropped first, alternating between undo and redo;
 * the undo side then starts again from its next image step.
 */
function fitHistory(history: ProjectHistory, budget: number) {
    let past = fromFirstImage(history.past.slice(-MAX_PROJECT_HISTORY));
    let future = history.future.slice(0, MAX_PROJECT_HISTORY);
    let trimPast = past.length >= future.length;
    for (;;) {
        const serialized = serializeHistory({ ...history, past, future });
        if (!past.length && !future.length) return null;
        if (serialized.bytes <= budget && serialized.jsonBytes <= HISTORY_MAX_BYTES) {
            return serialized;
        }
        if ((trimPast && past.length) || !future.length) past = fromFirstImage(past.slice(1));
        else future = future.slice(0, -1);
        trimPast = !trimPast;
    }
}

/** The kept results as written; each picture is an entry of its own, by index. */
function serializeKept(kept: readonly KeptResult[]) {
    const results = kept.slice(0, MAX_KEPT_RESULTS);
    const json = JSON.stringify({
        format: KEPT_FORMAT,
        version: KEPT_VERSION,
        results: results.map((result, index) => ({
            ...result,
            picture: index,
        })),
    });
    const jsonBytes = new Blob([json]).size;
    const pictures = results.map((result) => result.picture.png);
    const bytes = pictures.reduce(
        (sum, picture) => sum + picture.size + IMAGE_ENTRY_OVERHEAD,
        jsonBytes
    );
    return { json, jsonBytes, pictures, bytes };
}

/** Room `kept` takes in a project file, which its undo history then cannot use. */
export function keptResultsBytes(kept: readonly KeptResult[]): number {
    return kept.length ? serializeKept(kept).bytes : 0;
}

function readKeptStats(value: unknown): KeptResultStats | null {
    const stats = asRecord(value);
    const heightMm = bounded(stats.heightMm, 0, 100_000, -1);
    if (heightMm < 0) return null;
    const swaps = bounded(stats.swaps, 0, 1_000_000, -1);
    const averageDeltaE = bounded(stats.averageDeltaE, 0, 1000, -1);
    return {
        averageDeltaE: averageDeltaE < 0 ? null : averageDeltaE,
        unprintedShare: bounded(stats.unprintedShare, 0, 1, 0),
        heightMm,
        swaps: swaps < 0 ? null : Math.round(swaps),
        filaments: (Array.isArray(stats.filaments) ? stats.filaments.slice(0, 256) : []).flatMap(
            (entry) => {
                const { color, name } = asRecord(entry);
                const hex = typeof color === 'string' ? toHex6(color) : null;
                return hex ? [{ color: hex, ...(name ? { name: text(name, '') } : {}) }] : [];
            }
        ),
    };
}

/**
 * Every setting of a kept result, or null when it is not an Auto-paint one with usable filaments.
 * Colors stay as they were written: an unset seed is derived from them, so `#2040c0` read back as
 * `#2040C0` could give another plan.
 */
function readKeptSettings(value: unknown): BuildSettings | null {
    const working3D = readStoredBuildSettings(value, { maxFilaments: 256 });
    const settings = createBuildSettings(working3D, readPrintSettings(value));
    const usable =
        settings.paintMode === 'autopaint' &&
        settings.filaments.length > 0 &&
        settings.filaments.every((filament) => toHex6(filament.color));
    return usable ? settings : null;
}

/** Reads the kept results; one that is damaged or unknown to this build is left out. */
async function readKeptResults(archive: ProjectArchive): Promise<KeptResult[]> {
    if (!archive.has(KEPT_ENTRY)) return [];
    let saved: Record<string, unknown>;
    try {
        saved = asRecord(JSON.parse(await archive.read(KEPT_ENTRY, KEPT_MAX_BYTES).text()));
    } catch {
        return [];
    }
    if (saved.format !== KEPT_FORMAT || saved.version !== KEPT_VERSION) return [];
    const kept: KeptResult[] = [];
    const list = Array.isArray(saved.results) ? saved.results.slice(0, MAX_KEPT_RESULTS) : [];
    for (const [index, raw] of list.entries()) {
        const result = asRecord(raw);
        const settings = readKeptSettings(result.settings);
        const stats = readKeptStats(result.stats);
        if (!settings || !stats || !isChecksum(result.imageChecksum)) continue;
        try {
            const png = archive.read(
                keptPicturePath(Number(result.picture)),
                KEPT_PICTURE_MAX_BYTES
            );
            const size = await inspectProjectImage(png);
            if (Math.max(size.width, size.height) > KEPT_PICTURE_MAX_SIDE) continue;
            kept.push({
                id: `saved-${index}`,
                settings,
                profileId: typeof result.profileId === 'string' ? text(result.profileId, '') : null,
                imageChecksum: result.imageChecksum,
                ...(result.marked === true && { marked: true }),
                planFingerprint: text(result.planFingerprint, ''),
                picture: { png: new Blob([png], { type: 'image/png' }), ...size },
                stats,
            });
        } catch {
            continue;
        }
    }
    return kept;
}

export async function encodeProject({
    state,
    image,
    area,
    history,
    kept,
    thumbnail,
}: ProjectFile): Promise<Blob> {
    if (image.size > PROJECT_MAX_BYTES) throw new Error('tooLarge');
    await inspectProjectImage(image);
    const manifest = JSON.stringify({
        format: FORMAT,
        version: VERSION,
        state: readProjectState(state),
    });
    const manifestBytes = new Blob([manifest]).size;
    if (manifestBytes > MANIFEST_MAX_BYTES) throw new Error('tooLarge');
    const results = kept?.length ? serializeKept(kept) : null;
    if (results && results.jsonBytes > KEPT_MAX_BYTES) throw new Error('tooLarge');
    const required =
        image.size +
        manifestBytes +
        (area ? areaBytes(area) : 0) +
        (results?.bytes ?? 0) +
        ARCHIVE_OVERHEAD;
    const small =
        thumbnail &&
        thumbnail.size <= THUMBNAIL_HEAD_BYTES - IMAGE_ENTRY_OVERHEAD &&
        // An image near the size limit saves without one.
        required + thumbnail.size <= PROJECT_MAX_BYTES
            ? thumbnail
            : null;
    // History fills what the current image, settings and kept results leave, so older builds,
    // which refuse larger files, still open the project.
    const usable = history && (await withStorableImages(history));
    const steps = usable && fitHistory(usable, PROJECT_MAX_BYTES - required - (small?.size ?? 0));
    // Entries are stored as they are: PNG is already compressed.
    const archive = new StreamingZipWriter();
    if (small) {
        archive.addFile(THUMBNAIL, new Uint8Array(await small.arrayBuffer()), { store: true });
    }
    archive.addFile('project.json', manifest, { store: true });
    archive.addFile(CURRENT_IMAGE, new Uint8Array(await image.arrayBuffer()), { store: true });
    if (steps) {
        archive.addFile(HISTORY_ENTRY, steps.json, { store: true });
        // The folder entry keeps the layout earlier versions wrote.
        if (steps.images.length) archive.addDirectory('images/');
        for (const [index, blob] of steps.images.entries()) {
            archive.addFile(historyImagePath(index), new Uint8Array(await blob.arrayBuffer()), {
                store: true,
            });
        }
    }
    const areas = [...(steps ? steps.areas : [])];
    if (area && !areas.includes(area)) areas.push(area);
    if (areas.length) {
        const json = JSON.stringify({
            format: AREAS_FORMAT,
            version: AREAS_VERSION,
            areas: areas.map(encodedArea),
            ...(area ? { current: areas.indexOf(area) } : {}),
        });
        archive.addFile(AREAS_ENTRY, json, { store: true });
    }
    if (results) {
        archive.addFile(KEPT_ENTRY, results.json, { store: true });
        for (const [index, blob] of results.pictures.entries()) {
            archive.addFile(keptPicturePath(index), new Uint8Array(await blob.arrayBuffer()), {
                store: true,
            });
        }
    }
    const file = archive.finish('application/zip');
    if (file.size > PROJECT_MAX_BYTES) throw new Error('tooLarge');
    return file;
}

/** The thumbnail at the start of a project file, or null when it has none. */
export function projectThumbnail(head: Uint8Array): Blob | null {
    // A ZIP local header: signature, flags, method, sizes, then the name and the stored bytes.
    if (head.length < 30) return null;
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const [flags, method] = [view.getUint16(6, true), view.getUint16(8, true)];
    const size = view.getUint32(22, true);
    const nameLength = view.getUint16(26, true);
    const start = 30 + nameLength + view.getUint16(28, true);
    if (
        view.getUint32(0, true) !== 0x04034b50 ||
        // Bit 3 puts the sizes after the data.
        (flags & 0x08) !== 0 ||
        method !== 0 ||
        size !== view.getUint32(18, true) ||
        start + size > head.length ||
        new TextDecoder().decode(head.subarray(30, 30 + nameLength)) !== THUMBNAIL
    ) {
        return null;
    }
    return new Blob([head.slice(start, start + size)], { type: 'image/png' });
}

const MAX_ENTRIES = 204;

/**
 * Checks the ZIP's central directory before the archive is read: it must be a plain,
 * single-disk, non-ZIP64 ZIP (Kromacut never writes anything else), and its directory must hold
 * at most MAX_ENTRIES records. The records themselves are counted, not just the declared total.
 */
export function checkZipDirectory(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const earliest = Math.max(0, bytes.length - 22 - 0xffff);
    let end = -1;
    for (let at = bytes.length - 22; at >= earliest; at--) {
        if (view.getUint32(at, true) === 0x06054b50) {
            end = at;
            break;
        }
    }
    if (end < 0) throw new Error('invalid');
    const entries = view.getUint16(end + 10, true);
    const size = view.getUint32(end + 12, true);
    const offset = view.getUint32(end + 16, true);
    if (
        view.getUint16(end + 4, true) !== 0 ||
        view.getUint16(end + 6, true) !== 0 ||
        view.getUint16(end + 8, true) !== entries ||
        entries === 0xffff ||
        size === 0xffffffff ||
        offset === 0xffffffff ||
        (end >= 20 && view.getUint32(end - 20, true) === 0x07064b50)
    ) {
        throw new Error('invalid');
    }
    if (entries > MAX_ENTRIES || size > MAX_ENTRIES * 1024) throw new Error('tooLarge');
    // Without ZIP64 or data in front, the end record follows the directory directly. A ZIP
    // reader could treat a gap as prepended data and read records this walk never counted.
    if (offset + size !== end) throw new Error('invalid');
    let at = offset;
    let records = 0;
    while (at < offset + size) {
        if (at + 46 > offset + size || view.getUint32(at, true) !== 0x02014b50) {
            throw new Error('invalid');
        }
        if (++records > MAX_ENTRIES) throw new Error('tooLarge');
        at +=
            46 +
            view.getUint16(at + 28, true) +
            view.getUint16(at + 30, true) +
            view.getUint16(at + 32, true);
    }
    if (at !== offset + size || records !== entries) throw new Error('invalid');
}

interface ProjectAreas {
    at(index: unknown): ImportantArea | undefined;
    current: ImportantArea | undefined;
}

/** The saved important areas. An entry that is missing, damaged or newer reads as nothing marked. */
async function readProjectAreas(archive: ProjectArchive): Promise<ProjectAreas> {
    const none: ProjectAreas = { at: () => undefined, current: undefined };
    if (!archive.has(AREAS_ENTRY)) return none;
    let saved: Record<string, unknown>;
    try {
        saved = asRecord(JSON.parse(await archive.read(AREAS_ENTRY, PROJECT_MAX_BYTES).text()));
    } catch {
        return none;
    }
    if (saved.format !== AREAS_FORMAT || saved.version !== AREAS_VERSION) return none;
    const list: unknown[] = Array.isArray(saved.areas) ? saved.areas : [];
    // Decoded once, so steps that share an area keep sharing it.
    const decoded = new Map<number, ImportantArea | undefined>();
    const at = (index: unknown) => {
        if (typeof index !== 'number' || !(index in list)) return undefined;
        if (!decoded.has(index))
            decoded.set(index, decodeArea(list[index], MAX_IMAGE_PIXELS) ?? undefined);
        return decoded.get(index);
    };
    return { at, current: at(saved.current) };
}

/**
 * Reads the saved history. A step that is missing, damaged or unknown to this build is left
 * out with every step beyond it, so the rest of the project still opens.
 */
async function readProjectHistory(
    archive: ProjectArchive,
    areas: ProjectAreas
): Promise<ProjectHistory | undefined> {
    if (!archive.has(HISTORY_ENTRY)) return undefined;
    // A history this build cannot read at all still opens the project, and says its steps were
    // left out, so saving over a newer build's history is not a surprise.
    const leftOut = (unreadable: number): ProjectHistory => ({
        appVersion: '',
        past: [],
        future: [],
        unreadable: Math.max(1, unreadable),
    });
    let saved: Record<string, unknown>;
    try {
        saved = asRecord(JSON.parse(await archive.read(HISTORY_ENTRY, HISTORY_MAX_BYTES).text()));
    } catch {
        return leftOut(1);
    }
    if (saved.format !== HISTORY_FORMAT || saved.version !== HISTORY_VERSION) {
        const count = (list: unknown) => (Array.isArray(list) ? list.length : 0);
        return leftOut(count(saved.past) + count(saved.future));
    }
    const images = new Map<number, Promise<Blob | null>>();
    const readImage = (index: unknown) => {
        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
            return Promise.resolve(null);
        }
        let image = images.get(index);
        if (!image) {
            image = Promise.resolve()
                .then(() => archive.read(historyImagePath(index), PROJECT_MAX_BYTES))
                .then(async (bytes) => {
                    await inspectProjectImage(bytes);
                    return new Blob([bytes], { type: 'image/png' });
                })
                .catch(() => null);
            images.set(index, image);
        }
        return image;
    };
    const readStep = async (value: unknown): Promise<ProjectStep | null> => {
        const read = await readStepImage(value);
        const area = areas.at(asRecord(value).area);
        return read && area ? { ...read, area } : read;
    };
    const readStepImage = async (value: unknown): Promise<ProjectStep | null> => {
        const step = asRecord(value);
        const checksum = isChecksum(step.checksum) ? step.checksum : undefined;
        if (step.kind === 'image') {
            const image = await readImage(step.image);
            return image && { kind: 'image', image, ...(checksum ? { checksum } : {}) };
        }
        if (!checksum) return null;
        if (step.kind === 'op') {
            const op = readHistoryOp(step.op);
            return op && { kind: 'op', op, checksum };
        }
        if (step.kind === 'patch') {
            const x = step.x;
            const y = step.y;
            if (
                typeof x !== 'number' ||
                typeof y !== 'number' ||
                !Number.isInteger(x) ||
                !Number.isInteger(y) ||
                x < 0 ||
                y < 0
            ) {
                return null;
            }
            const image = await readImage(step.image);
            const touchUp = readTextTouchUp(step.text);
            return (
                image && {
                    kind: 'patch',
                    x,
                    y,
                    image,
                    checksum,
                    ...(touchUp ? { text: touchUp } : {}),
                    ...(step.mark === true ? { mark: true as const } : {}),
                }
            );
        }
        return null;
    };
    let unreadable = 0;
    // Each side is a chain: a step that cannot be read breaks every step that depends on it.
    const readChain = async (value: unknown) => {
        const list = Array.isArray(value) ? value.slice(0, MAX_PROJECT_HISTORY * 2) : [];
        const steps: ProjectStep[] = [];
        for (const [index, raw] of list.entries()) {
            const step = await readStep(raw);
            if (!step) {
                unreadable += list.length - index;
                break;
            }
            steps.push(step);
        }
        return steps;
    };
    const rawPast = Array.isArray(saved.past) ? saved.past.slice(-MAX_PROJECT_HISTORY * 2) : [];
    // The undo side replays from its oldest step, so it is read nearest first: an unreadable
    // step drops the steps before it, back to the oldest.
    const past: ProjectStep[] = [];
    for (let index = rawPast.length - 1; index >= 0; index--) {
        const step = await readStep(rawPast[index]);
        if (!step) {
            unreadable += index + 1;
            break;
        }
        past.unshift(step);
    }
    // Without an image step to start from, nothing on the undo side can be rebuilt.
    const usablePast = fromFirstImage(past);
    unreadable += past.length - usablePast.length;
    const current = usablePast.length ? await readStep(saved.current) : null;
    return {
        appVersion: text(saved.appVersion, ''),
        past: usablePast,
        ...(current && current.kind !== 'image' ? { current } : {}),
        future: await readChain(saved.future),
        unreadable,
    };
}

/**
 * `history: false` skips the undo history and the kept results, for callers that use only the
 * current image and settings.
 */
export async function decodeProject(
    file: Blob,
    { history = true }: { history?: boolean } = {}
): Promise<ProjectFile> {
    if (file.size > PROJECT_MAX_BYTES) throw new Error('tooLarge');
    const bytes = await readBlobBytes(file);
    checkZipDirectory(bytes);
    const archive = openProjectArchive(bytes);
    const raw = archive.read('project.json', MANIFEST_MAX_BYTES);
    let manifest: Record<string, unknown>;
    try {
        manifest = asRecord(JSON.parse(await raw.text()));
    } catch {
        throw new Error('invalid');
    }
    if (
        manifest.format !== FORMAT ||
        !manifest.state ||
        typeof manifest.state !== 'object' ||
        Array.isArray(manifest.state)
    )
        throw new Error('invalid');
    if (manifest.version !== VERSION) {
        // Only a later version means a newer Kromacut saved it; anything else is damage.
        const newer = typeof manifest.version === 'number' && manifest.version > VERSION;
        throw new Error(newer ? 'version' : 'invalid');
    }
    let entry: string | null = archive.has(CURRENT_IMAGE) ? CURRENT_IMAGE : null;
    if (!entry) {
        const index = asRecord(manifest.history).current;
        if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < 200) {
            entry = `images/${index}.png`;
        }
    }
    const image = archive.read(entry, PROJECT_MAX_BYTES);
    await inspectProjectImage(image);
    const areas = await readProjectAreas(archive);
    const savedHistory = history ? await readProjectHistory(archive, areas) : undefined;
    const kept = history ? await readKeptResults(archive) : [];
    return {
        state: readProjectState(manifest.state),
        image: new Blob([image], { type: 'image/png' }),
        ...(areas.current ? { area: areas.current } : {}),
        ...(savedHistory ? { history: savedHistory } : {}),
        ...(kept.length ? { kept } : {}),
    };
}
