/**
 * Validation for the repository's `community/` folder. `npm test` runs it on every file, and
 * `npm run community:index` uses it to write `community/index.json`. Each problem names the
 * file and says what to change, because the reader is usually a first-time contributor.
 */
import type { Filament } from '../types';
import {
    CALIBRATION_PRINTS,
    COMMUNITY_INDEX_SCHEMA_VERSION,
    COMMUNITY_MATERIALS,
    COMMUNITY_META_SCHEMA_VERSION,
    communitySlug,
    type CalibrationPrint,
    type CommunityIndex,
    type CommunityPaletteEntry,
    type CommunityPaletteMeta,
    type CommunityProfileEntry,
    type CommunityProfileMeta,
    type CommunitySource,
} from './communityCatalog.ts';
import { CURRENT_PROFILE_VERSION, sanitizeProfileFilament } from './profileManager.ts';
import { CURRENT_PALETTE_VERSION } from './paletteManager.ts';
import { sanitizeAppearanceProfile } from './appearanceProfile.ts';
import { SUPPLIER_PALETTE_PREFIX } from './reservedIds.ts';
import { sha256Plain } from './sha256.ts';

export interface CommunityFile {
    /** Path relative to `community/`, with forward slashes. */
    path: string;
    bytes: Uint8Array;
    /** A symbolic link. Its target is never read: it could point outside the folder. */
    link?: boolean;
}

interface CommunityProblem {
    path: string;
    message: string;
}

interface CommunityValidation {
    problems: CommunityProblem[];
    index: CommunityIndex;
}

/** Files allowed at the top of `community/` besides the two data folders. */
const ROOT_FILES = new Set(['README.md', 'index.json']);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GITHUB_USER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
/** Snapmaker U1's measured boards come to 1.7 MB; leave room, but stop accidental dumps. */
const MAX_FILE_BYTES = 8 * 1024 * 1024;
/** Frontlit hiding distance in mm. Conventional backlit TD values are about ten times larger. */
const HD_RANGE = [0.005, 2] as const;
const NOZZLE_RANGE = [0.1, 1.2] as const;
const LAYER_RANGE = [0.02, 0.6] as const;
const FIRST_LAYER_RANGE = [0.04, 1] as const;
const MAX_PALETTE_COLORS = 256;
const HEIGHT_TOLERANCE = 1e-6;

const PROFILE_META_KEYS = new Set([
    'schemaVersion',
    'kind',
    'brand',
    'line',
    'material',
    'filaments',
    'contributor',
    'printer',
    'nozzleMm',
    'layerHeightMm',
    'firstLayerHeightMm',
    'backingColor',
    'lighting',
    'camera',
    'calibrationPrints',
    'source',
    'notes',
]);
const MEASURED_ONLY_KEYS = [
    'printer',
    'nozzleMm',
    'layerHeightMm',
    'firstLayerHeightMm',
    'backingColor',
    'lighting',
    'camera',
    'calibrationPrints',
] as const;
const PALETTE_META_KEYS = new Set([
    'schemaVersion',
    'brand',
    'line',
    'material',
    'contributor',
    'source',
    'manufacturerUrl',
    'colorUrls',
    'notes',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hex(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const quote = (value: string) => JSON.stringify(value);

/** A real day written as YYYY-MM-DD; JavaScript moves February 30 to March and refuses month 13. */
function isDate(value: string): boolean {
    const date = new Date(`${value}T00:00:00Z`);
    return DATE.test(value) && !isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

class Reporter {
    problems: CommunityProblem[] = [];
    readonly path: string;
    constructor(path: string) {
        this.path = path;
    }
    add(message: string) {
        this.problems.push({ path: this.path, message });
    }
}

function parseJson(file: CommunityFile, report: Reporter): unknown {
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(file.bytes);
    } catch {
        report.add('The file is not UTF-8 text. Export it again from Kromacut.');
        return undefined;
    }
    if (text.charCodeAt(0) === 0xfeff) {
        report.add(
            'Remove the byte-order mark at the start of the file (save it as UTF-8 without BOM).'
        );
        return undefined;
    }
    try {
        return JSON.parse(text);
    } catch (error) {
        report.add(
            `The file is not valid JSON (${(error as Error).message}). Export it again from Kromacut, or fix the syntax.`
        );
        return undefined;
    }
}

function requireText(
    meta: Record<string, unknown>,
    key: string,
    report: Reporter,
    { max = 80, min = 1, hint = '' }: { max?: number; min?: number; hint?: string } = {}
): string | undefined {
    const value = meta[key];
    if (typeof value !== 'string' || value.trim().length < min) {
        report.add(`Add ${quote(key)}: ${hint || 'a short text value'}.`);
        return undefined;
    }
    if (value !== value.trim()) report.add(`Remove the spaces around ${quote(key)}.`);
    if (value.length > max) report.add(`Shorten ${quote(key)} to ${max} characters or fewer.`);
    return value.trim();
}

function optionalText(
    meta: Record<string, unknown>,
    key: string,
    report: Reporter,
    max = 500
): string | undefined {
    const value = meta[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !value.trim()) {
        report.add(`${quote(key)} must be text. Remove it if you have nothing to add.`);
        return undefined;
    }
    if (value.length > max) report.add(`Shorten ${quote(key)} to ${max} characters or fewer.`);
    return value.trim();
}

function requireNumber(
    meta: Record<string, unknown>,
    key: string,
    [min, max]: readonly [number, number],
    report: Reporter,
    hint: string
): number | undefined {
    const value = meta[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        report.add(`Add ${quote(key)}: ${hint}, as a number in millimetres (for example 0.4).`);
        return undefined;
    }
    if (value < min || value > max) {
        report.add(
            `${quote(key)} is ${value} mm; expected ${min}–${max} mm. Check the units (millimetres).`
        );
        return undefined;
    }
    return value;
}

function checkUnknownKeys(meta: Record<string, unknown>, allowed: Set<string>, report: Reporter) {
    for (const key of Object.keys(meta)) {
        if (!allowed.has(key)) {
            report.add(`Unknown field ${quote(key)}. Allowed fields: ${[...allowed].join(', ')}.`);
        }
    }
}

function checkHttps(value: unknown, key: string, report: Reporter): string | undefined {
    if (typeof value !== 'string' || !/^https:\/\/[^\s/]+\.[^\s]+$/.test(value)) {
        report.add(`${quote(key)} must be a full https:// link.`);
        return undefined;
    }
    return value;
}

function checkSource(value: unknown, report: Reporter): CommunitySource | undefined {
    if (!isRecord(value)) {
        report.add(
            'Add "source": {"url", "kind" ("manufacturer" or "community"), "checkedOn" (YYYY-MM-DD), "redistribution"} saying where the colors come from and whether they may be shared.'
        );
        return undefined;
    }
    const sourceReport = new Reporter(report.path);
    const url = checkHttps(value.url, 'source.url', sourceReport);
    if (value.kind !== 'manufacturer' && value.kind !== 'community') {
        sourceReport.add('"source.kind" must be "manufacturer" or "community".');
    }
    const checkedOn = value.checkedOn;
    if (typeof checkedOn !== 'string' || !isDate(checkedOn)) {
        sourceReport.add(
            '"source.checkedOn" must be the date you checked the source, as YYYY-MM-DD.'
        );
    }
    if (typeof value.redistribution !== 'string' || !value.redistribution.trim()) {
        sourceReport.add(
            '"source.redistribution" must say whether the data may be shared (a license name, or what the source states).'
        );
    }
    for (const key of Object.keys(value)) {
        if (!['url', 'kind', 'checkedOn', 'redistribution'].includes(key)) {
            sourceReport.add(`Unknown field "source.${key}".`);
        }
    }
    report.problems.push(...sourceReport.problems);
    if (sourceReport.problems.length) return undefined;
    return {
        url: url!,
        kind: value.kind as CommunitySource['kind'],
        checkedOn: checkedOn as string,
        redistribution: (value.redistribution as string).trim(),
    };
}

function checkCommonMeta(
    meta: Record<string, unknown>,
    report: Reporter,
    folder: { brand: string; line: string; brandPath: string; linePath: string }
) {
    if (meta.schemaVersion !== COMMUNITY_META_SCHEMA_VERSION) {
        report.add(`Set "schemaVersion": ${COMMUNITY_META_SCHEMA_VERSION}.`);
    }
    const brand = requireText(meta, 'brand', report, {
        max: 60,
        hint: 'the filament brand, for example "Snapmaker"',
    });
    const line = requireText(meta, 'line', report, {
        max: 60,
        hint: 'the product line, for example "SnapSpeed PLA"',
    });
    if (brand && communitySlug(brand) !== folder.brand) {
        report.add(
            `The brand folder is ${quote(folder.brand)}, but "brand" is ${quote(brand)}. Move the files to ${folder.brandPath.slice(0, folder.brandPath.length - folder.brand.length)}${communitySlug(brand)}/, or fix "brand".`
        );
    }
    if (line && communitySlug(line) !== folder.line) {
        report.add(
            `The line ${folder.linePath.includes('/') ? 'folder' : 'file name'} is ${quote(folder.line)}, but "line" is ${quote(line)}. Rename it to ${quote(communitySlug(line))}, or fix "line".`
        );
    }
    if (!COMMUNITY_MATERIALS.includes(meta.material as never)) {
        report.add(`Set "material" to one of ${COMMUNITY_MATERIALS.map(quote).join(', ')}.`);
    }
    const contributor = meta.contributor;
    if (typeof contributor !== 'string' || !GITHUB_USER.test(contributor)) {
        report.add('Set "contributor" to your GitHub username, without the @.');
    }
    optionalText(meta, 'notes', report);
    return { brand, line };
}

interface ParsedProfile {
    entry: CommunityProfileEntry;
    signature: string;
}

function evidenceOf(filaments: Filament[], raw: Record<string, unknown>) {
    const appearance = sanitizeAppearanceProfile(raw.appearance);
    const matrices = (appearance?.stackMatrices ?? []).filter((m) => m.status === 'complete');
    return {
        appearance,
        matrices,
        proofs: appearance?.proofs ?? [],
        calibrated: filaments.filter((filament) => filament.calibration),
    };
}

function validateProfile(
    file: CommunityFile,
    metaFile: CommunityFile | undefined,
    segments: string[],
    report: Reporter,
    metaReport: Reporter
): ParsedProfile | undefined {
    const [, brandFolder, lineFolder, fileName] = segments;
    const slug = fileName.replace(/\.kfil$/, '');
    if (file.bytes.length > MAX_FILE_BYTES) {
        report.add(
            `The file is ${(file.bytes.length / 1048576).toFixed(1)} MB; the limit is 8 MB.`
        );
        return undefined;
    }
    const raw = parseJson(file, report);
    if (raw === undefined) return undefined;
    if (Array.isArray(raw)) {
        report.add(
            'The file holds several profiles. Submit one profile per file: export each profile on its own.'
        );
        return undefined;
    }
    if (!isRecord(raw) || typeof raw.name !== 'string' || !Array.isArray(raw.filaments)) {
        report.add(
            'This is not a Kromacut filament profile. Use the Export button in the Auto-paint filament toolbar, which saves a .kfil file.'
        );
        return undefined;
    }
    const version = typeof raw.version === 'number' ? raw.version : 1;
    if (version < 2) {
        report.add(
            'The profile was saved by an old Kromacut version (schema v1). Import it into the current app and export it again.'
        );
    }
    if (version > CURRENT_PROFILE_VERSION) {
        report.add(
            `The profile uses schema v${version}, newer than this repository supports (v${CURRENT_PROFILE_VERSION}).`
        );
    }
    const name = raw.name.trim();
    if (!name || name.length > 80) report.add('Give the profile a name of 1–80 characters.');

    const filaments: Filament[] = [];
    const ids = new Set<string>();
    raw.filaments.forEach((value, index) => {
        const filament = sanitizeProfileFilament(value);
        const label =
            isRecord(value) && typeof value.name === 'string'
                ? `Filament ${index + 1} (${quote(value.name)})`
                : `Filament ${index + 1}`;
        if (!filament) {
            report.add(
                `${label} is incomplete: it needs an "id", a "color" and a positive "td". Export the profile again.`
            );
            return;
        }
        // As written: importing also reads other notations.
        const { color } = value as Filament;
        if (!HEX.test(color)) {
            report.add(`${label} has color ${quote(color)}; use #RRGGBB.`);
        }
        if (filament.td < HD_RANGE[0] || filament.td > HD_RANGE[1]) {
            report.add(
                `${label} has a hiding distance of ${filament.td} mm, outside ${HD_RANGE[0]}–${HD_RANGE[1]} mm. A conventional backlit TD value is about ten times the hiding distance; calibrate the filament or enter the TD in Kromacut, which converts it.`
            );
        }
        if (ids.has(filament.id))
            report.add(`${label} repeats the filament id ${quote(filament.id)}.`);
        ids.add(filament.id);
        if (isRecord(value) && value.calibration !== undefined && !filament.calibration) {
            report.add(
                `${label} has calibration data Kromacut can't read. Calibrate it again and export.`
            );
        }
        if (
            isRecord(value) &&
            value.slicer !== undefined &&
            JSON.stringify(value.slicer) !== JSON.stringify(filament.slicer)
        ) {
            report.add(
                `${label} has slicer settings Kromacut can't use. Set them again in the filament library and export.`
            );
        }
        filaments.push(filament);
    });
    if (raw.filaments.length === 0) report.add('The profile has no filaments.');
    if (raw.appearance !== undefined && !sanitizeAppearanceProfile(raw.appearance)) {
        report.add(
            'The calibration records ("appearance") are unreadable. Export the profile again from Kromacut.'
        );
    }
    const evidence = evidenceOf(filaments, raw);

    if (!metaFile) {
        report.add(
            `Add the measurement details in ${slug}.meta.json next to this file. See community/README.md for the template.`
        );
        return undefined;
    }
    const metaRaw = parseJson(metaFile, metaReport);
    if (metaRaw === undefined) return undefined;
    if (!isRecord(metaRaw)) {
        metaReport.add(
            'The file must hold one JSON object. See community/README.md for the template.'
        );
        return undefined;
    }
    checkUnknownKeys(metaRaw, PROFILE_META_KEYS, metaReport);
    const { brand, line } = checkCommonMeta(metaRaw, metaReport, {
        brand: brandFolder,
        line: lineFolder,
        brandPath: `profiles/${brandFolder}`,
        linePath: `profiles/${brandFolder}/${lineFolder}`,
    });
    const kind = metaRaw.kind;
    if (kind !== 'measured' && kind !== 'estimated') {
        metaReport.add('Set "kind" to "measured" (from Kromacut calibration prints).');
    }

    // Every filament gets its color name, and only filaments in the profile are listed.
    const metaFilaments: CommunityProfileMeta['filaments'] = [];
    if (!Array.isArray(metaRaw.filaments)) {
        metaReport.add(
            `Add "filaments": one {"id", "color", optional "batch"} per filament in the profile. The ids are: ${[...ids].map(quote).join(', ')}.`
        );
    } else {
        const listed = new Set<string>();
        metaRaw.filaments.forEach((value, index) => {
            if (!isRecord(value) || typeof value.id !== 'string') {
                metaReport.add(`"filaments"[${index}] needs the "id" of a filament in the .kfil.`);
                return;
            }
            if (!ids.has(value.id)) {
                metaReport.add(
                    `"filaments"[${index}] has id ${quote(value.id)}, which is not in ${fileName}.`
                );
            }
            if (listed.has(value.id))
                metaReport.add(`Filament id ${quote(value.id)} is listed twice.`);
            listed.add(value.id);
            if (typeof value.color !== 'string' || !value.color.trim() || value.color.length > 60) {
                metaReport.add(
                    `"filaments"[${index}] needs "color": the color name the brand uses, for example "Cyan".`
                );
            }
            if (
                value.batch !== undefined &&
                (typeof value.batch !== 'string' || !value.batch.trim() || value.batch.length > 60)
            ) {
                metaReport.add(
                    `"filaments"[${index}].batch must be short text. Remove it if the batch is unknown.`
                );
            }
            for (const key of Object.keys(value)) {
                if (!['id', 'color', 'batch'].includes(key))
                    metaReport.add(`Unknown field "filaments"[${index}].${key}.`);
            }
            metaFilaments.push({
                id: value.id,
                color: typeof value.color === 'string' ? value.color.trim() : '',
                ...(typeof value.batch === 'string' ? { batch: value.batch.trim() } : {}),
            });
        });
        for (const filament of filaments) {
            if (!listed.has(filament.id)) {
                metaReport.add(
                    `Add filament ${quote(filament.name ?? filament.id)} (id ${quote(filament.id)}) to "filaments" with its color name.`
                );
            }
        }
    }

    const meta: CommunityProfileMeta = {
        schemaVersion: 1,
        kind: kind === 'estimated' ? 'estimated' : 'measured',
        brand: brand ?? '',
        line: line ?? '',
        material: metaRaw.material as CommunityProfileMeta['material'],
        filaments: metaFilaments,
        contributor: typeof metaRaw.contributor === 'string' ? metaRaw.contributor : '',
    };

    if (kind === 'measured') {
        meta.printer = requireText(metaRaw, 'printer', metaReport, {
            hint: 'the printer model, for example "Bambu Lab X1C"',
        });
        meta.nozzleMm = requireNumber(
            metaRaw,
            'nozzleMm',
            NOZZLE_RANGE,
            metaReport,
            'the nozzle diameter'
        );
        meta.layerHeightMm = requireNumber(
            metaRaw,
            'layerHeightMm',
            LAYER_RANGE,
            metaReport,
            'the layer height'
        );
        meta.firstLayerHeightMm = requireNumber(
            metaRaw,
            'firstLayerHeightMm',
            FIRST_LAYER_RANGE,
            metaReport,
            'the first-layer height'
        );
        if (meta.nozzleMm && meta.layerHeightMm && meta.layerHeightMm > meta.nozzleMm) {
            metaReport.add(
                `"layerHeightMm" (${meta.layerHeightMm}) can't be larger than "nozzleMm" (${meta.nozzleMm}).`
            );
        }
        if (typeof metaRaw.backingColor !== 'string' || !HEX.test(metaRaw.backingColor)) {
            metaReport.add(
                'Set "backingColor" to the #RRGGBB color of the backing the prints were measured on, for example "#FFFFFF".'
            );
        } else {
            meta.backingColor = metaRaw.backingColor.toUpperCase();
        }
        meta.lighting = requireText(metaRaw, 'lighting', metaReport, {
            max: 300,
            min: 3,
            hint: 'how the prints were lit, for example "daylight by a north window" or "5000 K LED panel"',
        });
        meta.camera = requireText(metaRaw, 'camera', metaReport, {
            max: 300,
            min: 3,
            hint: 'what took the photos, for example "Pixel 8, auto white balance off"',
        });

        const prints: CalibrationPrint[] = [];
        if (!Array.isArray(metaRaw.calibrationPrints) || metaRaw.calibrationPrints.length === 0) {
            metaReport.add(
                `List the calibration prints you used in "calibrationPrints": any of ${CALIBRATION_PRINTS.map(quote).join(', ')}.`
            );
        } else {
            for (const value of metaRaw.calibrationPrints) {
                if (!CALIBRATION_PRINTS.includes(value)) {
                    metaReport.add(
                        `Unknown calibration print ${quote(String(value))}; use ${CALIBRATION_PRINTS.map(quote).join(', ')}.`
                    );
                } else if (prints.includes(value)) {
                    metaReport.add(`"calibrationPrints" lists ${quote(value)} twice.`);
                } else {
                    prints.push(value);
                }
            }
        }
        meta.calibrationPrints = prints;
        const has: Record<CalibrationPrint, boolean> = {
            'hiding-distance': evidence.calibrated.length > 0,
            'stack-matrix': evidence.matrices.length > 0,
            'palette-proof': evidence.proofs.length > 0,
        };
        const where: Record<CalibrationPrint, string> = {
            'hiding-distance': 'calibrated filaments',
            'stack-matrix': 'completed Stack Matrix measurements',
            'palette-proof': 'Palette Proof records',
        };
        for (const print of CALIBRATION_PRINTS) {
            if (prints.includes(print) && !has[print]) {
                report.add(
                    `The meta file lists ${quote(print)}, but the profile has no ${where[print]}. Save the calibration in Kromacut before exporting, or remove it from "calibrationPrints".`
                );
            }
            if (!prints.includes(print) && has[print]) {
                metaReport.add(
                    `The profile has ${where[print]}; add ${quote(print)} to "calibrationPrints".`
                );
            }
        }
        if (!has['hiding-distance'] && !has['stack-matrix']) {
            report.add(
                'A measured profile needs calibrated filaments or a completed Stack Matrix. Calibrate in Kromacut, save, and export again.'
            );
        }

        // The measurements themselves record the layer heights they were printed at.
        const heights: { what: string; layer: number; first: number }[] = [
            ...evidence.calibrated.map((filament) => ({
                what: `Filament ${quote(filament.name ?? filament.id)} was calibrated`,
                layer: filament.calibration!.layerHeight,
                first: filament.calibration!.firstLayerHeight,
            })),
            ...evidence.matrices.map((matrix) => ({
                what: 'A Stack Matrix was printed',
                layer: matrix.process.layerHeight,
                first: matrix.process.firstLayerHeight,
            })),
            ...evidence.proofs.map((proof) => ({
                what: 'A Palette Proof was printed',
                layer: proof.process.layerHeight,
                first: proof.process.firstLayerHeight,
            })),
        ];
        for (const { what, layer, first } of heights) {
            if (
                meta.layerHeightMm !== undefined &&
                Math.abs(layer - meta.layerHeightMm) > HEIGHT_TOLERANCE
            ) {
                metaReport.add(
                    `${what} at ${layer} mm layers, but "layerHeightMm" is ${meta.layerHeightMm}. Submit measurements from one layer height, and record that height.`
                );
            }
            if (
                meta.firstLayerHeightMm !== undefined &&
                Math.abs(first - meta.firstLayerHeightMm) > HEIGHT_TOLERANCE
            ) {
                metaReport.add(
                    `${what} with a ${first} mm first layer, but "firstLayerHeightMm" is ${meta.firstLayerHeightMm}.`
                );
            }
        }
        if (metaRaw.source !== undefined) {
            metaReport.add('Remove "source": it is only for estimated profiles.');
        }
    } else if (kind === 'estimated') {
        meta.source = checkSource(metaRaw.source, metaReport);
        for (const key of MEASURED_ONLY_KEYS) {
            if (metaRaw[key] !== undefined) {
                metaReport.add(
                    `Remove ${quote(key)}: estimated profiles are not measured. Use "kind": "measured" for calibrated data.`
                );
            }
        }
        if (evidence.calibrated.length || evidence.matrices.length || evidence.proofs.length) {
            metaReport.add(
                'The profile contains calibration measurements; set "kind" to "measured" and add the measurement details.'
            );
        }
    }
    const notes = optionalText(metaRaw, 'notes', new Reporter(''));
    if (notes) meta.notes = notes;

    const bytes = file.bytes.length;
    const signature = JSON.stringify(
        filaments.map((filament) => [
            filament.color.toUpperCase(),
            filament.td,
            filament.calibration ?? null,
        ])
    );
    return {
        signature,
        entry: {
            id: `${brandFolder}/${lineFolder}/${slug}`,
            path: segments.join('/'),
            sha256: hex(sha256Plain(file.bytes)),
            bytes,
            name,
            profileVersion: version,
            filaments: filaments.map((filament, index) => ({
                name:
                    meta.filaments.find((entry) => entry.id === filament.id)?.color ||
                    filament.name ||
                    `Filament ${index + 1}`,
                color: filament.color.toUpperCase(),
            })),
            evidence: {
                calibratedFilaments: evidence.calibrated.length,
                stackMatrices: evidence.matrices.length,
                paletteProofs: evidence.proofs.length,
            },
            meta,
        },
    };
}

function validatePalette(
    file: CommunityFile,
    metaFile: CommunityFile | undefined,
    segments: string[],
    report: Reporter,
    metaReport: Reporter
): CommunityPaletteEntry | undefined {
    const [, brandFolder, fileName] = segments;
    const lineSlug = fileName.replace(/\.kpal$/, '');
    if (file.bytes.length > 1024 * 1024) {
        report.add('A palette file must be smaller than 1 MB.');
        return undefined;
    }
    const raw = parseJson(file, report);
    if (raw === undefined) return undefined;
    if (!isRecord(raw) || !Array.isArray(raw.colors) || typeof raw.name !== 'string') {
        report.add(
            'This is not a Kromacut palette. Use the Export button in the palette manager, which saves a .kpal file.'
        );
        return undefined;
    }
    const id = raw.id;
    if (
        typeof id !== 'string' ||
        !id.startsWith(SUPPLIER_PALETTE_PREFIX) ||
        !SLUG.test(id.slice(SUPPLIER_PALETTE_PREFIX.length))
    ) {
        report.add(
            `Set "id" to ${quote(`${SUPPLIER_PALETTE_PREFIX}${brandFolder}-${lineSlug}`)}: "${SUPPLIER_PALETTE_PREFIX}" followed by lower-case words joined with hyphens. Never change it after it is merged; saved projects refer to it.`
        );
    }
    const version = typeof raw.version === 'number' ? raw.version : 1;
    if (version > CURRENT_PALETTE_VERSION) {
        report.add(
            `The palette uses schema v${version}, newer than this repository supports (v${CURRENT_PALETTE_VERSION}).`
        );
    }
    const colors: string[] = [];
    raw.colors.forEach((color, index) => {
        if (typeof color !== 'string' || !HEX.test(color)) {
            report.add(`Color ${index + 1} is ${quote(String(color))}; use #RRGGBB.`);
        } else {
            colors.push(color.toUpperCase());
        }
    });
    if (raw.colors.length < 2 || raw.colors.length > MAX_PALETTE_COLORS) {
        report.add(`A palette needs 2–${MAX_PALETTE_COLORS} colors.`);
    }
    const names = raw.colorNames;
    const colorNames: string[] = [];
    if (!Array.isArray(names) || names.length !== raw.colors.length) {
        report.add(
            'Add "colorNames": the brand\'s name for every color, in the same order as "colors".'
        );
    } else {
        const seen = new Set<string>();
        names.forEach((name, index) => {
            if (typeof name !== 'string' || !name.trim() || name.length > 100) {
                report.add(`Color ${index + 1} needs a name in "colorNames".`);
                return;
            }
            if (seen.has(name.trim().toLowerCase()))
                report.add(`The color name ${quote(name)} appears twice.`);
            seen.add(name.trim().toLowerCase());
            colorNames.push(name.trim());
        });
    }
    if (Array.isArray(raw.disabledColors) && raw.disabledColors.length) {
        report.add('Remove "disabledColors": a community palette offers every color.');
    }

    if (!metaFile) {
        report.add(
            `Add the palette details in ${lineSlug}.meta.json next to this file. See community/README.md for the template.`
        );
        return undefined;
    }
    const metaRaw = parseJson(metaFile, metaReport);
    if (metaRaw === undefined) return undefined;
    if (!isRecord(metaRaw)) {
        metaReport.add(
            'The file must hold one JSON object. See community/README.md for the template.'
        );
        return undefined;
    }
    checkUnknownKeys(metaRaw, PALETTE_META_KEYS, metaReport);
    const { brand, line } = checkCommonMeta(metaRaw, metaReport, {
        brand: brandFolder,
        line: lineSlug,
        brandPath: `palettes/${brandFolder}`,
        linePath: lineSlug,
    });
    if (brand && line && raw.name.trim() !== `${brand} ${line}`) {
        report.add(`Name the palette ${quote(`${brand} ${line}`)} (brand, a space, then line).`);
    }
    const source = checkSource(metaRaw.source, metaReport);
    const meta: CommunityPaletteMeta = {
        schemaVersion: 1,
        brand: brand ?? '',
        line: line ?? '',
        material: metaRaw.material as CommunityPaletteMeta['material'],
        contributor: typeof metaRaw.contributor === 'string' ? metaRaw.contributor : '',
        source: source ?? { url: '', kind: 'community', checkedOn: '', redistribution: '' },
    };
    if (metaRaw.manufacturerUrl !== undefined) {
        meta.manufacturerUrl = checkHttps(metaRaw.manufacturerUrl, 'manufacturerUrl', metaReport);
    }
    if (metaRaw.colorUrls !== undefined) {
        const urls = metaRaw.colorUrls;
        if (!Array.isArray(urls) || urls.length !== raw.colors.length) {
            metaReport.add(
                '"colorUrls" must have one entry per color ("" when a color has no page).'
            );
        } else {
            urls.forEach((url, index) => {
                if (url !== '') checkHttps(url, `colorUrls[${index}]`, metaReport);
            });
            meta.colorUrls = urls as string[];
        }
    }
    const notes = optionalText(metaRaw, 'notes', new Reporter(''));
    if (notes) meta.notes = notes;
    return {
        id: typeof id === 'string' ? id : '',
        path: segments.join('/'),
        sha256: hex(sha256Plain(file.bytes)),
        bytes: file.bytes.length,
        name: raw.name.trim(),
        paletteVersion: version,
        colors,
        colorNames,
        meta,
    };
}

/**
 * Validate every file in `community/` and build the index the app downloads. The index only
 * includes entries without problems, sorted by path so it never depends on directory order.
 */
export function validateCommunityFolder(files: readonly CommunityFile[]): CommunityValidation {
    const problems: CommunityProblem[] = [];
    const byPath = new Map(files.filter((file) => !file.link).map((file) => [file.path, file]));
    const usedMeta = new Set<string>();
    const profiles: ParsedProfile[] = [];
    const palettes: CommunityPaletteEntry[] = [];
    const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

    for (const file of sorted) {
        const segments = file.path.split('/');
        const report = new Reporter(file.path);
        if (file.link) {
            report.add('Symbolic links are not allowed. Add the file itself.');
            problems.push(...report.problems);
            continue;
        }
        if (segments.length === 1 && ROOT_FILES.has(file.path)) continue;
        if (file.path.endsWith('.meta.json')) continue;
        const badSegment = segments.slice(0, -1).find((segment) => !SLUG.test(segment));
        const stem = segments[segments.length - 1].replace(/\.(kfil|kpal)$/, '');
        if (segments[0] === 'profiles' && segments.length === 4 && file.path.endsWith('.kfil')) {
            if (badSegment || !SLUG.test(stem)) {
                report.add(
                    `Use lower-case words joined with hyphens for folder and file names, for example profiles/snapmaker/snapspeed-pla/u1-four-color.kfil.`
                );
                problems.push(...report.problems);
                continue;
            }
            const metaPath = file.path.replace(/\.kfil$/, '.meta.json');
            usedMeta.add(metaPath);
            const metaReport = new Reporter(metaPath);
            const parsed = validateProfile(
                file,
                byPath.get(metaPath),
                segments,
                report,
                metaReport
            );
            problems.push(...report.problems, ...metaReport.problems);
            if (parsed && !report.problems.length && !metaReport.problems.length)
                profiles.push(parsed);
        } else if (
            segments[0] === 'palettes' &&
            segments.length === 3 &&
            file.path.endsWith('.kpal')
        ) {
            if (badSegment || !SLUG.test(stem)) {
                report.add(
                    'Use lower-case words joined with hyphens for folder and file names, for example palettes/bambu-lab/pla-basic.kpal.'
                );
                problems.push(...report.problems);
                continue;
            }
            const metaPath = file.path.replace(/\.kpal$/, '.meta.json');
            usedMeta.add(metaPath);
            const metaReport = new Reporter(metaPath);
            const parsed = validatePalette(
                file,
                byPath.get(metaPath),
                segments,
                report,
                metaReport
            );
            problems.push(...report.problems, ...metaReport.problems);
            if (parsed && !report.problems.length && !metaReport.problems.length)
                palettes.push(parsed);
        } else {
            report.add(
                'This file is not in a place the catalog reads. Profiles go in profiles/<brand>/<line>/<name>.kfil and palettes in palettes/<brand>/<line>.kpal, each with a .meta.json beside it.'
            );
            problems.push(...report.problems);
        }
    }
    for (const file of sorted) {
        if (file.path.endsWith('.meta.json') && !usedMeta.has(file.path)) {
            problems.push({
                path: file.path,
                message:
                    'This meta file has no matching .kfil or .kpal beside it (same name without .meta.json).',
            });
        }
    }

    // Duplicates: the same bytes, the same filaments, or a name or id already taken.
    const duplicateCheck = <T>(
        items: T[],
        key: (item: T) => string,
        path: (item: T) => string,
        message: (first: string) => string
    ) => {
        const seen = new Map<string, string>();
        for (const item of items) {
            const value = key(item);
            const first = seen.get(value);
            if (first) problems.push({ path: path(item), message: message(first) });
            else seen.set(value, path(item));
        }
    };
    const all = [
        ...profiles.map((p) => ({ path: p.entry.path, sha256: p.entry.sha256 })),
        ...palettes.map((p) => ({ path: p.path, sha256: p.sha256 })),
    ];
    duplicateCheck(
        all,
        (item) => item.sha256,
        (item) => item.path,
        (first) => `This file is identical to ${first}.`
    );
    duplicateCheck(
        profiles,
        (p) => p.signature,
        (p) => p.entry.path,
        (first) => `These filaments and measurements are already in ${first}.`
    );
    duplicateCheck(
        profiles,
        (p) => p.entry.name.toLowerCase(),
        (p) => p.entry.path,
        (first) =>
            `${first} already uses this profile name. Give the profile a more specific name, for example with the printer.`
    );
    duplicateCheck(
        palettes,
        (p) => p.id,
        (p) => p.path,
        (first) => `${first} already uses this palette id.`
    );
    duplicateCheck(
        palettes,
        (p) => p.colors.join(','),
        (p) => p.path,
        (first) => `${first} already has these colors.`
    );

    const stemOf = (path: string) => path.replace(/\.(meta\.json|kfil|kpal)$/, '');
    const failed = new Set(problems.map((problem) => stemOf(problem.path)));
    const ok = (path: string) => !failed.has(stemOf(path));
    return {
        problems,
        index: {
            schemaVersion: COMMUNITY_INDEX_SCHEMA_VERSION,
            profiles: profiles.map((p) => p.entry).filter((entry) => ok(entry.path)),
            palettes: palettes.filter((entry) => ok(entry.path)),
        },
    };
}

/** The exact text of `community/index.json`, so a stale copy is easy to detect. */
export function serializeCommunityIndex(index: CommunityIndex): string {
    return `${JSON.stringify(index, null, 2)}\n`;
}

export function formatCommunityProblems(problems: readonly CommunityProblem[]): string {
    const byPath = new Map<string, string[]>();
    for (const { path, message } of problems) {
        byPath.set(path, [...(byPath.get(path) ?? []), message]);
    }
    return [...byPath]
        .map(([path, messages]) =>
            [`community/${path}`, ...messages.map((m) => `  - ${m}`)].join('\n')
        )
        .join('\n\n');
}
