/**
 * Loading the command line's inputs — images, projects, filament profiles and palettes — with
 * the app's own parsers and validation, plus the print and Auto-paint options shared by
 * `autopaint` and `export`.
 */
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { ALL_BUILTIN_PALETTES, type Palette } from '../src/data/palettes.ts';
import { communityPalettes, findCommunityProfile } from './community.ts';
import { decodeProject, type ProjectState } from '../src/lib/projectFile.ts';
import {
    importProfiles,
    parseHueForgeCSV,
    parseProfileFile,
    type AutoPaintProfile,
} from '../src/lib/profileManager.ts';
import {
    enabledColors,
    importCustomPalettes,
    parseCustomPaletteFile,
} from '../src/lib/paletteManager.ts';
import { normalizeHexColor } from '../src/lib/colorUtils.ts';
import { normalizeSeparationMaxDeltaE } from '../src/lib/autoPaint.ts';
import { SAVED_BUILD_SETTING_FALLBACKS } from '../src/lib/buildSettings.ts';
import { SUPPLIER_PALETTE_PREFIX } from '../src/lib/reservedIds.ts';
import {
    DEFAULT_HEADLESS_AUTO_PAINT,
    DEFAULT_HEADLESS_PRINT_SETTINGS,
    type HeadlessAutoPaintSettings,
    type HeadlessPrintSettings,
} from '../src/lib/headlessBuild.ts';
import {
    areaForSize,
    areaFromMask,
    IMPORTANT_AREA_STRENGTH,
    type ImportantArea,
} from '../src/lib/importantArea.ts';
import { normalizeMaxFilamentsPerLayer } from '../src/lib/regionStacks.ts';
import { scanImageSwatches } from '../src/lib/imageSwatches.ts';
import {
    AUTO_PAINT_REPEAT_LIMITS,
    AUTO_PAINT_TRANSITION_OPACITIES,
    type AutoPaintRepeatLimit,
    type AutoPaintTransitionOpacity,
    type CustomPalette,
    type FilamentSwaps,
    type PrintProfile,
    type SmoothMeshingStrength,
    type Swatch,
} from '../src/types/index.ts';
import {
    currentProfileSettings,
    NEW_PRINT_PROFILE_SETTINGS,
    parsePrintProfileFile,
    PRINT_PROFILE_EXTENSION,
} from '../src/lib/printProfile.ts';
import { readSlicerProject } from '../src/lib/slicerProjectPresets.ts';
import type { OptionSpec, ParsedOptions } from './args.ts';
import type { CommandContext } from './context.ts';
import { CliError, usage } from './errors.ts';
import { decodeImageBytes, sniffImageFormat, type RgbaImage } from './image.ts';

// ------------------------------------------------------------------ images and projects

export interface LoadedSource {
    kind: 'image' | 'project';
    path: string;
    image: RgbaImage;
    /** Present for `.kproj` inputs. */
    project?: ProjectState;
    /** The important area marked in a `.kproj` input. */
    importantArea?: ImportantArea;
}

export function isProjectPath(path: string): boolean {
    return extname(path).toLowerCase() === '.kproj';
}

export async function loadProject(
    context: CommandContext,
    path: string
): Promise<{ state: ProjectState; image: RgbaImage; importantArea?: ImportantArea }> {
    const bytes = await context.readBytes(path);
    let project;
    try {
        project = await decodeProject(new Blob([bytes]), { history: false });
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new CliError(
            'INVALID_INPUT',
            reason === 'version'
                ? `${path}: this project was saved by a newer Kromacut`
                : reason === 'tooLarge'
                  ? `${path}: the project is larger than Kromacut opens`
                  : `${path}: not a readable Kromacut project`
        );
    }
    const image = decodeImageBytes(new Uint8Array(await project.image.arrayBuffer()), path);
    return {
        state: project.state,
        image,
        importantArea: areaForSize(project.area, image) ?? undefined,
    };
}

/** An important area drawn as an image: every visible pixel that isn't dark is marked. */
export async function loadImportantArea(
    context: CommandContext,
    path: string,
    image: { width: number; height: number }
): Promise<ImportantArea> {
    const { data, width, height } = decodeImageBytes(await context.readBytes(path), path);
    if (width !== image.width || height !== image.height) {
        throw usage(
            `--important-area: ${path} is ${width} × ${height} px, but the image is ${image.width} × ${image.height} px`
        );
    }
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < mask.length; i++) {
        const at = i * 4;
        // JPEG leaves near-black noise around a white area.
        if (data[at + 3] && Math.max(data[at], data[at + 1], data[at + 2]) >= 128) mask[i] = 1;
    }
    const area = areaFromMask(mask, width, height);
    if (!area) throw usage(`--important-area: ${path} marks nothing; paint the area white`);
    return area;
}

/** An image file (PNG/JPEG) or a `.kproj` project's current image. */
export async function loadSource(context: CommandContext, path: string): Promise<LoadedSource> {
    if (isProjectPath(path)) {
        const { state, image, importantArea } = await loadProject(context, path);
        return { kind: 'project', path, image, project: state, importantArea };
    }
    const bytes = await context.readBytes(path);
    if (sniffImageFormat(bytes) === 'unknown' && bytes[0] === 0x50 && bytes[1] === 0x4b) {
        throw new CliError(
            'INVALID_INPUT',
            `${path} is a ZIP archive; name Kromacut projects with the .kproj extension`
        );
    }
    return { kind: 'image', path, image: decodeImageBytes(bytes, path) };
}

/** The image's opaque swatches, in the Swatches panel's order. */
export function opaqueSwatches(image: RgbaImage): Swatch[] {
    return scanImageSwatches(image.data, image.width, image.height).swatches.filter(
        (swatch) => swatch.a !== 0
    );
}

// ------------------------------------------------------------------ filament profiles

export interface LoadedProfile {
    source: 'community' | 'file';
    profile: AutoPaintProfile;
}

export { findCommunityProfile };

/** Profiles in a `.kfil`/`.kapp`/`.json` file, or a HueForge `.csv`/`.tsv` library. */
export async function readProfileFile(
    context: CommandContext,
    path: string
): Promise<AutoPaintProfile[]> {
    const text = await context.readText(path);
    const extension = extname(path).toLowerCase();
    const parsed =
        extension === '.csv' || extension === '.tsv'
            ? parseHueForgeCSV(text, 'HueForge Import')
            : parseProfileFile(text);
    if (!parsed) {
        throw new CliError('INVALID_INPUT', `${path}: not a Kromacut filament profile file`);
    }
    const { profiles, skipped } = importProfiles([], parsed);
    for (const name of skipped) context.warn(`${path}: skipped profile ${name}`);
    if (profiles.length === 0) {
        throw new CliError('INVALID_INPUT', `${path}: no usable filament profile`);
    }
    return profiles;
}

/**
 * A profile from a file path or a community catalog id. A file with several profiles needs
 * `name` to pick one (by id or name).
 */
export async function loadProfile(
    context: CommandContext,
    spec: string,
    name?: string
): Promise<LoadedProfile> {
    if (!existsSync(context.resolvePath(spec))) {
        const community = findCommunityProfile(spec);
        if (community) return { source: 'community', profile: community };
        if (!/[\\.]/.test(spec)) {
            throw new CliError(
                'NOT_FOUND',
                `No filament profile file or community profile "${spec}". Run \`kromacut profiles\` to list community profile ids.`
            );
        }
    }
    const profiles = await readProfileFile(context, spec);
    let profile: AutoPaintProfile | undefined;
    if (name) {
        profile = profiles.find((p) => p.id === name || p.name === name);
        if (!profile) {
            throw new CliError(
                'NOT_FOUND',
                `${spec} has no profile "${name}"; it has ${profiles.map((p) => `"${p.name}"`).join(', ')}`
            );
        }
    } else if (profiles.length > 1) {
        throw usage(
            `${spec} has ${profiles.length} profiles; choose one with --profile-name (${profiles.map((p) => `"${p.name}"`).join(', ')})`
        );
    } else {
        profile = profiles[0];
    }
    if (profile.filaments.length === 0) {
        throw new CliError('INVALID_INPUT', `${spec}: profile "${profile.name}" has no filaments`);
    }
    return { source: 'file', profile };
}

/** Keep only the filaments named by id, name or hex color, in profile order. */
export function selectFilaments(
    profile: AutoPaintProfile,
    selection: string[] | undefined
): AutoPaintProfile['filaments'] {
    if (!selection?.length) return profile.filaments;
    const wanted = selection.map((item) => item.toLowerCase());
    type ProfileFilament = AutoPaintProfile['filaments'][number];
    const named = (filament: ProfileFilament, item: string) =>
        filament.id.toLowerCase() === item || filament.name?.toLowerCase() === item;
    const matches = (filament: ProfileFilament, item: string) =>
        named(filament, item) ||
        (normalizeHexColor(filament.color, filament.color.toLowerCase()) ===
            normalizeHexColor(item, item) &&
            // Without its `#`, a short code such as `fab` can also be a name, which goes first.
            (item.length !== 3 || !profile.filaments.some((other) => named(other, item))));
    const chosen = profile.filaments.filter((filament) =>
        wanted.some((item) => matches(filament, item))
    );
    const missing = wanted.filter((item) => !chosen.some((filament) => matches(filament, item)));
    if (missing.length) {
        throw new CliError(
            'NOT_FOUND',
            `Profile "${profile.name}" has no filament ${missing.map((m) => `"${m}"`).join(', ')}`
        );
    }
    return chosen;
}

// ------------------------------------------------------------------ palettes

export interface ResolvedPalette {
    id: string;
    label: string;
    colors: string[];
}

export async function readPaletteFile(
    context: CommandContext,
    path: string
): Promise<CustomPalette[]> {
    const parsed = parseCustomPaletteFile(await context.readText(path));
    if (!parsed) throw new CliError('INVALID_INPUT', `${path}: not a Kromacut palette file`);
    const { palettes } = importCustomPalettes([], parsed);
    if (palettes.length === 0) throw new CliError('INVALID_INPUT', `${path}: no usable palette`);
    return palettes;
}

/** Built-in palettes and the community catalog's supplier palettes. */
export function allPalettes(): Palette[] {
    return [...ALL_BUILTIN_PALETTES, ...communityPalettes()];
}

export function findBuiltInPaletteById(id: string): Palette | undefined {
    const wanted = id.toLowerCase();
    return allPalettes().find(
        (palette) =>
            palette.id !== 'auto' &&
            (palette.id.toLowerCase() === wanted ||
                palette.id.toLowerCase() === `${SUPPLIER_PALETTE_PREFIX}${wanted}`)
    );
}

/** Built-in palette ids or `.kpal` paths; disabled colors of custom palettes are left out. */
export async function resolvePalettes(
    context: CommandContext,
    specs: string[]
): Promise<ResolvedPalette[]> {
    const resolved: ResolvedPalette[] = [];
    for (const spec of specs) {
        if (existsSync(context.resolvePath(spec)) || /[\\/]|\.kpal$|\.json$/i.test(spec)) {
            for (const palette of await readPaletteFile(context, spec)) {
                resolved.push({
                    id: palette.id,
                    label: palette.name,
                    colors: enabledColors(palette),
                });
            }
            continue;
        }
        const builtIn = findBuiltInPaletteById(spec);
        if (!builtIn) {
            throw new CliError(
                'NOT_FOUND',
                `No palette file or built-in palette "${spec}". Run \`kromacut palettes\` to list ids.`
            );
        }
        resolved.push({ id: builtIn.id, label: builtIn.label, colors: builtIn.colors });
    }
    return resolved;
}

export { ALL_BUILTIN_PALETTES };

// ------------------------------------------------------------------ shared options

export const PRINT_OPTIONS: OptionSpec[] = [
    {
        name: 'layer-height',
        type: 'number',
        value: '<mm>',
        min: 0.01,
        max: 1,
        description: 'Print layer height',
    },
    {
        name: 'first-layer-height',
        type: 'number',
        value: '<mm>',
        min: 0.01,
        max: 2,
        description: 'Slicer first layer height (never thinner than one layer)',
    },
    {
        name: 'pixel-size',
        type: 'number',
        value: '<mm>',
        min: 0.001,
        max: 100,
        description: 'Model size of one image pixel (X and Y)',
    },
    {
        name: 'smoothing',
        type: 'choice',
        value: '<none|minimal|medium|aggressive>',
        choices: ['none', 'minimal', 'medium', 'aggressive'],
        description: 'Smooth meshing strength for layer outlines',
    },
    {
        name: 'filament-swaps',
        type: 'choice',
        value: '<automatic|by-hand>',
        choices: ['automatic', 'by-hand'],
        description:
            'How the printer changes filament: by-hand (one nozzle, no AMS or toolchanger) makes the 3MF pause at every swap in the print instructions',
    },
    {
        name: 'print-profile',
        type: 'string',
        value: '<file.kprint|file.3mf|none>',
        description:
            "Print profile written into the 3MF: a .kprint file, or a 3MF your slicer saved, to use its printer and process presets. `none` leaves out a project's own profile",
    },
    {
        name: 'print-profile-name',
        type: 'string',
        value: '<name>',
        description: 'Print profile to use when the .kprint file holds several',
    },
];

/** The print profile `--print-profile` names; undefined without the option, null for `none`. */
export async function loadPrintProfile(
    context: CommandContext,
    options: ParsedOptions
): Promise<PrintProfile | null | undefined> {
    const spec = options['print-profile'] as string | undefined;
    const wanted = options['print-profile-name'] as string | undefined;
    if (spec === undefined) {
        if (wanted !== undefined) throw usage('--print-profile-name needs --print-profile');
        return undefined;
    }
    if (spec === 'none') return null;
    const bytes = await context.readBytes(spec);
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
        try {
            const { name, settings } = await readSlicerProject(new Blob([bytes]));
            return { id: 'file', name, settings: { ...NEW_PRINT_PROFILE_SETTINGS, ...settings } };
        } catch (error) {
            throw new CliError(
                'INVALID_INPUT',
                error instanceof Error && error.message === 'noPreset'
                    ? `${spec}: this 3MF names no printer and process preset of a slicer`
                    : `${spec}: not a 3MF project saved by a slicer`
            );
        }
    }
    let profiles: Omit<PrintProfile, 'id'>[];
    try {
        profiles = parsePrintProfileFile(new TextDecoder().decode(bytes));
    } catch (error) {
        throw new CliError(
            'INVALID_INPUT',
            error instanceof Error && error.message === 'version'
                ? `${spec}: this print profile was saved by a newer Kromacut`
                : `${spec}: not a .${PRINT_PROFILE_EXTENSION} print profile or a slicer's 3MF`
        );
    }
    const names = profiles.map(({ name }) => `"${name}"`).join(', ');
    const matching = wanted === undefined ? profiles : profiles.filter((p) => p.name === wanted);
    if (matching.length === 0) {
        throw new CliError(
            'NOT_FOUND',
            `${spec} has no print profile "${wanted}"; it has ${names}`
        );
    }
    if (matching.length > 1) {
        throw usage(
            `${spec} has ${profiles.length} print profiles; choose one with --print-profile-name (${names})`
        );
    }
    return { id: 'file', ...matching[0] };
}

export const PROFILE_OPTIONS: OptionSpec[] = [
    {
        name: 'profile',
        alias: 'p',
        type: 'string',
        value: '<file|community-id>',
        description:
            'Filament profile: a .kfil/.kapp/.json/.csv file or a community profile id (see `kromacut profiles`)',
    },
    {
        name: 'profile-name',
        type: 'string',
        value: '<name|id>',
        description: 'Profile to use when the file holds several',
    },
    {
        name: 'filaments',
        type: 'list',
        value: '<id,name,#hex,...>',
        description: 'Use only these filaments from the profile',
    },
];

export const AUTO_PAINT_OPTIONS: OptionSpec[] = [
    {
        name: 'mode',
        type: 'choice',
        value: '<relief|flat-paint|per-region|per-region-flat|multi-head>',
        choices: ['relief', 'flat-paint', 'per-region', 'per-region-flat', 'multi-head'],
        description: 'Build layout',
    },
    {
        name: 'face-up',
        type: 'boolean',
        description: 'Flat Paint: print face-up without the clear carrier',
    },
    {
        name: 'max-height',
        type: 'number',
        value: '<mm>',
        min: 0.01,
        max: 1000,
        description: 'Cap the Auto-paint stack height (default: automatic)',
    },
    {
        name: 'optimizer',
        type: 'choice',
        value: '<fast|balanced|thorough|deep|exact>',
        choices: ['fast', 'balanced', 'thorough', 'deep', 'exact'],
        description: 'Optimizer effort tier (used with --enhanced-match)',
    },
    {
        name: 'seed',
        type: 'integer',
        value: '<n>',
        min: 0,
        max: 0xffffffff,
        description: 'Optimizer seed (default: derived from the inputs, so runs repeat exactly)',
    },
    {
        name: 'enhanced-match',
        type: 'boolean',
        description:
            'Enhanced color matching: optimize filament order for the image colors (default: on)',
    },
    {
        name: 'keep-shading',
        type: 'boolean',
        description:
            'Keep image colors that touch apart so shading stays visible; turns on --enhanced-match (default: on, except in projects saved without it)',
    },
    {
        name: 'repeats',
        type: 'choice',
        value: '<0|2|4|6|8|12>',
        choices: AUTO_PAINT_REPEAT_LIMITS.map(String),
        description: 'Extra repeated filament occurrences the optimizer may add',
    },
    {
        name: 'transition-opacity',
        type: 'choice',
        value: '<0.8|0.9|0.95>',
        choices: AUTO_PAINT_TRANSITION_OPACITIES.map(String),
        description: 'Target opacity for each color transition',
    },
    {
        name: 'preserve-separation',
        type: 'boolean',
        description: 'Give every image color its own printable color',
    },
    {
        name: 'separation-max-de',
        type: 'number',
        value: '<1-100>',
        min: 1,
        max: 100,
        description: 'Unique-match ΔE limit for --preserve-separation',
    },
    {
        name: 'allow-separation-merge',
        type: 'boolean',
        description: 'With --preserve-separation, merge colors over the limit instead of failing',
    },
    {
        name: 'height-dithering',
        type: 'boolean',
        description: 'Dither surface heights between layers',
    },
    {
        name: 'line-width',
        type: 'number',
        value: '<mm>',
        min: 0.001,
        max: 10,
        description: 'Effective extrusion width for printable-detail checks and dithering',
    },
    {
        name: 'omit-at-risk-pixels',
        type: 'boolean',
        description: 'Leave out colors confined to specks too small to print',
    },
    {
        name: 'weighting',
        type: 'choice',
        value: '<uniform|center|edge>',
        choices: ['uniform', 'center', 'edge'],
        description: 'Region weighting of image colors',
    },
    {
        name: 'important-area',
        type: 'string',
        value: '<image>',
        description:
            "Match the colors here better: an image of the same size, white where it matters (default: a project's marks)",
    },
    {
        name: 'important-strength',
        type: 'integer',
        value: `<${IMPORTANT_AREA_STRENGTH.min}-${IMPORTANT_AREA_STRENGTH.max}>`,
        min: IMPORTANT_AREA_STRENGTH.min,
        max: IMPORTANT_AREA_STRENGTH.max,
        description: `How much the important area counts, in percent (default: ${IMPORTANT_AREA_STRENGTH.default})`,
    },
    {
        name: 'heads',
        type: 'integer',
        value: '<2-8>',
        min: 2,
        max: 8,
        description: 'Multi-head: number of print heads',
    },
    {
        name: 'head-search',
        type: 'choice',
        value: '<fast|balanced|thorough>',
        choices: ['fast', 'balanced', 'thorough'],
        description: 'Multi-head: search depth',
    },
    {
        name: 'head-color-mode',
        type: 'choice',
        value: '<luminance|color>',
        choices: ['luminance', 'color'],
        description: 'Multi-head: palette grouping',
    },
    {
        name: 'max-filaments-per-layer',
        type: 'integer',
        value: '<2-16>',
        min: 2,
        max: 16,
        description: 'Per-region stacks: most filaments on one layer',
    },
];

function numberOption(options: ParsedOptions, name: string): number | undefined {
    const value = options[name];
    return typeof value === 'number' ? value : undefined;
}

/** Print settings: defaults, then a project's saved settings, a print profile, then flags. */
export function resolvePrintSettings(
    options: ParsedOptions,
    project?: ProjectState,
    /** From `--print-profile`; undefined keeps the project's own. */
    fileProfile?: PrintProfile | null
): HeadlessPrintSettings {
    const base = project?.print ?? DEFAULT_HEADLESS_PRINT_SETTINGS;
    // A project's print settings already hold its profile's heights, with any later edits.
    const heights = fileProfile?.settings;
    const chosen = fileProfile === undefined ? base.printProfile : fileProfile;
    const settings: HeadlessPrintSettings = {
        layerHeight:
            numberOption(options, 'layer-height') ?? heights?.layerHeight ?? base.layerHeight,
        slicerFirstLayerHeight:
            numberOption(options, 'first-layer-height') ??
            heights?.firstLayerHeight ??
            base.slicerFirstLayerHeight,
        pixelSize: numberOption(options, 'pixel-size') ?? base.pixelSize,
        smoothMeshingStrength:
            (options.smoothing as SmoothMeshingStrength | undefined) ?? base.smoothMeshingStrength,
        filamentSwaps:
            (options['filament-swaps'] as FilamentSwaps | undefined) ?? base.filamentSwaps,
    };
    if (chosen) {
        const ditherLineWidth =
            numberOption(options, 'line-width') ??
            heights?.lineWidth ??
            project?.working3D.ditherLineWidth ??
            DEFAULT_HEADLESS_AUTO_PAINT.ditherLineWidth;
        settings.printProfile = {
            ...chosen,
            settings: currentProfileSettings(chosen.settings, { ...settings, ditherLineWidth }),
        };
    }
    return settings;
}

export type AutoPaintMode =
    | 'relief'
    | 'flat-paint'
    | 'per-region'
    | 'per-region-flat'
    | 'multi-head';

function projectMode(project?: ProjectState): AutoPaintMode {
    const working = project?.working3D;
    if (!working) return 'relief';
    if (working.multiHeadMode && !working.flatPaint) return 'multi-head';
    if (working.regionStacks) return working.flatPaint ? 'per-region-flat' : 'per-region';
    return working.flatPaint ? 'flat-paint' : 'relief';
}

/** Auto-paint settings: the panel's defaults, a project's saved settings, a print profile, then flags. */
export function resolveAutoPaintSettings(
    options: ParsedOptions,
    project?: ProjectState,
    fileProfile?: PrintProfile | null
): { settings: HeadlessAutoPaintSettings; mode: AutoPaintMode } {
    const working = project?.working3D ?? {};
    const base: HeadlessAutoPaintSettings = {
        ...DEFAULT_HEADLESS_AUTO_PAINT,
        // As in the app, a project saved without these settings was built with them off.
        ...(project ? SAVED_BUILD_SETTING_FALLBACKS : {}),
        ...Object.fromEntries(
            Object.entries({
                maxHeight: working.autoPaintMaxHeight,
                enhancedColorMatch: working.enhancedColorMatch,
                keepShading: working.keepShading,
                preserveSeparation: working.preserveSeparation,
                separationMaxDeltaE: working.separationMaxDeltaE,
                failOnSeparationError: working.failOnSeparationError,
                maxRepeatedSwaps: working.maxRepeatedSwaps,
                transitionOpacity: working.transitionOpacity,
                heightDithering: working.heightDithering,
                ditherLineWidth: working.ditherLineWidth,
                omitAtRiskPixels: working.omitAtRiskPixels,
                flatPaintFaceUp: working.flatPaintFaceUp,
                regionStacksMaxFilaments: working.regionStacksMaxFilaments,
                optimizerAlgorithm: working.optimizerAlgorithm,
                optimizerSeed: working.optimizerSeed,
                regionWeightingMode: working.regionWeightingMode,
                importantAreaStrength: working.importantAreaStrength,
                multiHeadCount: working.multiHeadCount,
                multiHeadSearchDepth: working.multiHeadSearchDepth,
                multiHeadColorMode: working.multiHeadColorMode,
                fillerFilamentId: working.fillerFilamentId,
                baseFilamentId: working.baseFilamentId,
            }).filter(([, value]) => value !== undefined)
        ),
    };
    const mode = (options.mode as AutoPaintMode | undefined) ?? projectMode(project);
    const flag = (name: string, fallback: boolean) =>
        typeof options[name] === 'boolean' ? (options[name] as boolean) : fallback;
    // The panel's Detail picker: Keep shading, separation and dithering exclude each other. One
    // asked for here replaces the one a project or the defaults chose.
    const detailAsked = ['preserve-separation', 'height-dithering', 'keep-shading'].find(
        (name) => options[name] === true
    );
    const detailFlag = (name: string, fallback: boolean) =>
        detailAsked ? detailAsked === name : flag(name, fallback);
    // As in the panel, choosing Keep shading turns on the matching it needs.
    const enhancedColorMatch = flag(
        'enhanced-match',
        base.enhancedColorMatch || detailAsked === 'keep-shading'
    );
    const preserveSeparation = detailFlag('preserve-separation', base.preserveSeparation);
    const heightDithering =
        !preserveSeparation && detailFlag('height-dithering', base.heightDithering);
    const settings: HeadlessAutoPaintSettings = {
        ...base,
        maxHeight: numberOption(options, 'max-height') ?? base.maxHeight,
        enhancedColorMatch,
        keepShading:
            enhancedColorMatch &&
            !preserveSeparation &&
            !heightDithering &&
            detailFlag('keep-shading', base.keepShading),
        preserveSeparation,
        separationMaxDeltaE: normalizeSeparationMaxDeltaE(
            numberOption(options, 'separation-max-de') ?? base.separationMaxDeltaE
        ),
        failOnSeparationError:
            typeof options['allow-separation-merge'] === 'boolean'
                ? !options['allow-separation-merge']
                : base.failOnSeparationError,
        maxRepeatedSwaps:
            options.repeats !== undefined
                ? (Number(options.repeats) as AutoPaintRepeatLimit)
                : base.maxRepeatedSwaps,
        transitionOpacity:
            options['transition-opacity'] !== undefined
                ? (Number(options['transition-opacity']) as AutoPaintTransitionOpacity)
                : base.transitionOpacity,
        heightDithering,
        ditherLineWidth:
            numberOption(options, 'line-width') ??
            fileProfile?.settings.lineWidth ??
            base.ditherLineWidth,
        omitAtRiskPixels: flag('omit-at-risk-pixels', base.omitAtRiskPixels),
        flatPaint: mode === 'flat-paint' || mode === 'per-region-flat',
        flatPaintFaceUp: flag('face-up', base.flatPaintFaceUp),
        regionStacks: mode === 'per-region' || mode === 'per-region-flat',
        regionStacksMaxFilaments: normalizeMaxFilamentsPerLayer(
            numberOption(options, 'max-filaments-per-layer') ?? base.regionStacksMaxFilaments
        ),
        optimizerAlgorithm:
            (options.optimizer as HeadlessAutoPaintSettings['optimizerAlgorithm']) ??
            base.optimizerAlgorithm,
        optimizerSeed: numberOption(options, 'seed') ?? base.optimizerSeed,
        regionWeightingMode:
            (options.weighting as HeadlessAutoPaintSettings['regionWeightingMode']) ??
            base.regionWeightingMode,
        importantAreaStrength:
            numberOption(options, 'important-strength') ?? base.importantAreaStrength,
        multiHeadMode: mode === 'multi-head',
        multiHeadCount: numberOption(options, 'heads') ?? base.multiHeadCount,
        multiHeadSearchDepth:
            (options['head-search'] as HeadlessAutoPaintSettings['multiHeadSearchDepth']) ??
            base.multiHeadSearchDepth,
        multiHeadColorMode:
            (options['head-color-mode'] as HeadlessAutoPaintSettings['multiHeadColorMode']) ??
            base.multiHeadColorMode,
    };
    return { settings, mode };
}
