/** `inspect`: describe an image, project, filament profile, palette, or exported model. */
import { describePrintProfile } from '../../src/lib/printProfile.ts';
import { extname } from 'node:path';
import { isAllDefault } from '../../src/lib/applyAdjustments.ts';
import { appearanceHasEvidence } from '../../src/lib/profileManager.ts';
import { enabledColors } from '../../src/lib/paletteManager.ts';
import {
    IMAGE_SWATCH_CAP,
    printedColors,
    printedSwatches,
    scanImageSwatches,
} from '../../src/lib/imageSwatches.ts';
import { opaqueBounds } from '../../src/lib/modelBuild.ts';
import type { CommandSpec, ParsedOptions } from '../args.ts';
import type { CommandContext } from '../context.ts';
import { CliError } from '../errors.ts';
import { decodeImageBytes, sniffImageFormat, type RgbaImage } from '../image.ts';
import { loadProject, readPaletteFile, readProfileFile } from '../inputs.ts';
import { inspect3mf, inspectStl } from '../meshReport.ts';
import type { CommandResult } from './types.ts';

export const inspectSpec: CommandSpec = {
    name: 'inspect',
    summary:
        'Describe an image (.png/.jpg), project (.kproj), filament profile (.kfil/.kapp/.json/.csv), palette (.kpal) or model (.3mf/.stl).',
    description:
        'The file type is detected from its content and extension. Model files are read back and their topology checked (closed, manifold, consistently wound).',
    positionals: [{ name: 'file', description: 'File to inspect', required: true }],
    options: [
        {
            name: 'top',
            type: 'integer',
            value: '<n>',
            min: 0,
            max: 16384,
            default: 16,
            description: 'Image swatches to list, most used first',
        },
        {
            name: 'type',
            type: 'choice',
            value: '<image|project|profile|palette|3mf|stl>',
            choices: ['image', 'project', 'profile', 'palette', '3mf', 'stl'],
            description: 'Force the file type instead of detecting it',
        },
    ],
    examples: [
        'kromacut inspect photo.png --json',
        'kromacut inspect model.3mf --json',
        'kromacut inspect filaments.kfil',
    ],
    output: '{type, ...}: image {format,width,height,pixels,opaquePixels,transparentPixels,partialAlphaPixels,opaqueBounds,colorCount,swatches:[{index,color,alpha,count,share}]}; project {name,appVersion,image{...},quantize,print,working3D,adjustmentsChanged}; profile {profiles:[...]}; palette {palettes:[...]}; 3mf {objects:[{id,name,color,extruder,triangleCount,watertight,...}],materials,layerHeight,firstLayerHeight,pauseHeights,allWatertight}; stl {format,triangleCount,watertight,bounds,...}',
};

type FileType = 'image' | 'project' | 'profile' | 'palette' | '3mf' | 'stl';

function detectType(path: string, bytes: Uint8Array): FileType {
    const extension = extname(path).toLowerCase();
    if (extension === '.kproj') return 'project';
    if (['.kfil', '.kapp', '.csv', '.tsv'].includes(extension)) return 'profile';
    if (extension === '.kpal') return 'palette';
    if (extension === '.3mf') return '3mf';
    if (extension === '.stl') return 'stl';
    const format = sniffImageFormat(bytes);
    if (format !== 'unknown') return 'image';
    if (extension === '.json') {
        try {
            const parsed = JSON.parse(new TextDecoder().decode(bytes));
            const record = Array.isArray(parsed) ? parsed[0] : parsed;
            if (record && Array.isArray(record.filaments)) return 'profile';
            if (record && Array.isArray(record.colors)) return 'palette';
        } catch {
            // fall through
        }
    }
    throw new CliError(
        'UNSUPPORTED_FORMAT',
        `${path}: unrecognized file type; pass --type to choose one`
    );
}

export function describeImage(image: RgbaImage, top: number) {
    let opaquePixels = 0;
    let transparentPixels = 0;
    let partialAlphaPixels = 0;
    let colorCount = 0;
    // One bit per 24-bit RGB value: exact distinct-color count, unlike the capped swatch list.
    const seen = new Uint8Array(1 << 21);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a === 0) {
            transparentPixels++;
            continue;
        }
        opaquePixels++;
        if (a < 255) partialAlphaPixels++;
        const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
        const bit = 1 << (key & 7);
        if (!(seen[key >> 3] & bit)) {
            seen[key >> 3] |= bit;
            colorCount++;
        }
    }
    const scan = scanImageSwatches(image.data, image.width, image.height);
    const opaque = scan.swatches.filter((s) => s.a !== 0);
    const bounds = opaqueBounds(image);
    // The indexes export takes, which are shared by swatches that differ only in alpha.
    const printedIndex = new Map(printedSwatches(opaque).map((s, index) => [s.hex, index]));
    const printed = printedColors(opaque);
    const swatches = opaque
        .map((swatch, i) => ({
            index: printedIndex.get(printed[i]!)!,
            color: swatch.hex.toUpperCase(),
            alpha: swatch.a,
            count: swatch.count,
            share: opaquePixels > 0 ? swatch.count / opaquePixels : 0,
        }))
        .sort((a, b) => b.count - a.count || a.index - b.index)
        .slice(0, top);
    return {
        width: image.width,
        height: image.height,
        pixels: image.width * image.height,
        opaquePixels,
        transparentPixels,
        partialAlphaPixels,
        hasAlpha: transparentPixels > 0 || partialAlphaPixels > 0,
        opaqueBounds:
            opaquePixels > 0
                ? { x: bounds.minX, y: bounds.minY, width: bounds.boxW, height: bounds.boxH }
                : null,
        colorCount,
        swatchCount: opaque.length,
        swatchesCapped: scan.swatches.length >= IMAGE_SWATCH_CAP,
        swatches,
    };
}

function imageText(info: ReturnType<typeof describeImage>) {
    return [
        `${info.width}×${info.height} px, ${info.colorCount} colors, ${info.opaquePixels} opaque / ${info.transparentPixels} transparent pixels${info.partialAlphaPixels ? `, ${info.partialAlphaPixels} partly transparent` : ''}`,
        info.opaqueBounds
            ? `Opaque area: ${info.opaqueBounds.width}×${info.opaqueBounds.height} at (${info.opaqueBounds.x}, ${info.opaqueBounds.y})`
            : 'No opaque pixels',
        ...(info.swatches.length ? ['Most used colors (index color share):'] : []),
        ...info.swatches.map(
            (s) =>
                `  ${String(s.index).padStart(4)}  ${s.color}${s.alpha < 255 ? ` α${s.alpha}` : ''}  ${(s.share * 100).toFixed(2)}%`
        ),
    ].join('\n');
}

export async function runInspect(
    context: CommandContext,
    positionals: string[],
    options: ParsedOptions
): Promise<CommandResult> {
    const [path] = positionals;
    const top = options.top as number;
    const bytes = await context.readBytes(path);
    const type = (options.type as FileType | undefined) ?? detectType(path, bytes);

    if (type === 'image') {
        const image = decodeImageBytes(bytes, path);
        const info = describeImage(image, top);
        return {
            result: { type, path, format: sniffImageFormat(bytes), ...info },
            text: `${path}: ${sniffImageFormat(bytes).toUpperCase()} image\n${imageText(info)}`,
        };
    }
    if (type === 'project') {
        const { state, image } = await loadProject(context, path);
        const info = describeImage(image, top);
        const adjustmentsChanged = !isAllDefault(state.adjustments);
        const working = { ...state.working3D, filaments: undefined };
        const filaments = state.working3D.filaments ?? [];
        const result = {
            type,
            path,
            name: state.name,
            appVersion: state.appVersion,
            image: info,
            quantize: {
                algorithm: state.quantize.algorithm,
                finalColors: state.quantize.finalColors,
                keepDetail: state.quantize.keepDetail,
                paletteIds: state.quantize.paletteIds,
            },
            print: {
                ...state.print,
                ...(state.print.printProfile
                    ? { printProfile: describePrintProfile(state.print.printProfile) }
                    : {}),
            },
            working3D: working,
            filaments: filaments.map((f) => ({
                id: f.id,
                name: f.name ?? null,
                color: f.color.toUpperCase(),
                hidingDistance: f.td,
                calibrated: !!f.calibration,
            })),
            adjustmentsChanged,
        };
        if (adjustmentsChanged) {
            context.warn(
                'The project has unbaked image adjustments; the command line uses the saved image without them'
            );
        }
        return {
            result,
            text: [
                `${path}: Kromacut project "${state.name}" (saved by ${state.appVersion || 'unknown version'})`,
                `Paint mode: ${state.working3D.paintMode ?? 'autopaint'}; ${filaments.length} filaments`,
                `Print: layer ${state.print.layerHeight} mm, first layer ${state.print.slicerFirstLayerHeight} mm, pixel ${state.print.pixelSize} mm, smoothing ${state.print.smoothMeshingStrength}`,
                imageText(info),
            ].join('\n'),
        };
    }
    if (type === 'profile') {
        const profiles = (await readProfileFile(context, path)).map((profile) => ({
            id: profile.id,
            name: profile.name,
            filamentCount: profile.filaments.length,
            filaments: profile.filaments.map((f) => ({
                id: f.id,
                name: f.name ?? null,
                brand: f.brand ?? null,
                color: f.color.toUpperCase(),
                hidingDistance: f.td,
                calibrated: !!f.calibration,
            })),
            appearanceEvidence: appearanceHasEvidence(profile.appearance),
        }));
        return {
            result: { type, path, profiles },
            text: profiles
                .flatMap((p) => [
                    `${p.name} (${p.id}): ${p.filamentCount} filaments${p.appearanceEvidence ? ', with appearance evidence' : ''}`,
                    ...p.filaments.map(
                        (f) =>
                            `  ${f.color}  HD ${f.hidingDistance.toFixed(3)} mm${f.calibrated ? ' (calibrated)' : ''}  ${f.name ?? ''}  [${f.id}]`
                    ),
                ])
                .join('\n'),
        };
    }
    if (type === 'palette') {
        const palettes = (await readPaletteFile(context, path)).map((palette) => ({
            id: palette.id,
            name: palette.name,
            colors: palette.colors.map((c) => c.toUpperCase()),
            enabledColors: enabledColors(palette).map((c) => c.toUpperCase()),
            colorNames: palette.colorNames ?? null,
        }));
        return {
            result: { type, path, palettes },
            text: palettes
                .map(
                    (p) =>
                        `${p.name} (${p.id}): ${p.colors.length} colors (${p.enabledColors.length} enabled)\n  ${p.enabledColors.join(' ')}`
                )
                .join('\n'),
        };
    }
    if (type === '3mf') {
        const report = await inspect3mf(bytes, path);
        return {
            result: { type, path, ...report },
            text: [
                `${path}: 3MF with ${report.objects.length} objects, ${report.totalTriangles} triangles; ${report.allWatertight ? 'all watertight' : 'NOT all watertight'}`,
                `Layer height ${report.layerHeight ?? '?'} mm, first layer ${report.firstLayerHeight ?? '?'} mm${report.extruderCount ? `, ${report.extruderCount} extruder${report.extruderCount === 1 ? '' : 's'}` : ''}${report.pauseHeights.length ? `, pauses at ${report.pauseHeights.join(', ')} mm` : ''}`,
                ...report.objects.map(
                    (o) =>
                        `  #${o.id} ${o.name || '(unnamed)'} ${o.color ?? ''} extruder ${o.extruder ?? '?'}: ${o.triangleCount} triangles${o.watertight ? '' : ` — boundary ${o.boundaryEdges}, non-manifold ${o.nonManifoldEdges}, winding ${o.inconsistentWindingEdges}`}`
                ),
            ].join('\n'),
        };
    }
    const report = inspectStl(bytes, path);
    return {
        result: { type, path, ...report },
        text: `${path}: ${report.format} STL, ${report.triangleCount} triangles, ${report.vertexCount} welded vertices; ${report.watertight ? 'watertight' : `NOT watertight (boundary ${report.boundaryEdges}, non-manifold ${report.nonManifoldEdges}, winding ${report.inconsistentWindingEdges})`}`,
    };
}
