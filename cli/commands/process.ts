/** `process`: the 2D image steps (resize, dedither, quantize, color cleanup) without the app. */
import { extname } from 'node:path';
import { autoAlgorithmWeight } from '../../src/lib/algorithmWeight.ts';
import {
    enforcePaletteSizeAsync,
    kmeansImageData,
    mapImageToPalette,
    medianCutImageData,
    octreeImageData,
    posterizeImageData,
    wuImageData,
} from '../../src/lib/algorithms.ts';
import { dedither } from '../../src/lib/dedither.ts';
import {
    cleanEdges,
    COLOR_CLEANUP_MAX_COLORS,
    countOpaqueColors,
} from '../../src/lib/edgeClean.ts';
import { calculateImageResizeDimensions } from '../../src/lib/imageResize.ts';
import { mergeSmallColors } from '../../src/lib/mergeSmallColors.ts';
import { selectedPaletteColors } from '../../src/lib/paletteSelection.ts';
import type { PaletteGap } from '../../src/lib/paletteMapping.ts';
import type { CommandSpec, ParsedOptions } from '../args.ts';
import type { CommandContext } from '../context.ts';
import { CliError, usage } from '../errors.ts';
import { encodePng, type RgbaImage } from '../image.ts';
import { ALL_BUILTIN_PALETTES, loadSource, resolvePalettes } from '../inputs.ts';
import { describeImage } from './inspect.ts';
import type { CommandResult } from './types.ts';

const ALGORITHMS = ['kmeans', 'wu', 'median-cut', 'octree', 'posterize', 'none'] as const;

export const processSpec: CommandSpec = {
    name: 'process',
    summary: 'Run the 2D image steps (resize, dedither, reduce colors, clean up) and write a PNG.',
    description:
        'Steps run in a fixed order: resize, dedither, quantize (reduce colors), clean edges, merge small colors. ' +
        'Each runs only when its flag is given. Dedither, quantize and the cleanups use the same code as the app, ' +
        'so the same input gives the same pixels. Resizing uses area averaging, which can differ slightly from the browser.',
    positionals: [
        { name: 'input', description: 'Image (.png/.jpg) or project (.kproj)', required: true },
    ],
    options: [
        {
            name: 'output',
            alias: 'o',
            type: 'string',
            value: '<file.png>',
            required: true,
            description: 'PNG to write',
        },
        {
            name: 'summary',
            type: 'string',
            value: '<file.json>',
            description: 'Also write the JSON result to this file',
        },
        {
            name: 'resize',
            type: 'integer',
            value: '<percent>',
            min: 1,
            max: 100,
            description: 'Downscale to this percentage of the size, as the Resize dialog does',
        },
        {
            name: 'max-size',
            type: 'integer',
            value: '<px>',
            min: 1,
            max: 65535,
            description: 'Downscale so the longer side is at most this many pixels',
        },
        { name: 'dedither', type: 'boolean', description: 'Replace isolated dithered pixels' },
        {
            name: 'dedither-weight',
            type: 'integer',
            value: '<1-9>',
            min: 1,
            max: 9,
            default: 4,
            description: 'Matching neighbors a pixel needs to stay',
        },
        {
            name: 'dedither-passes',
            type: 'integer',
            value: '<1-10>',
            min: 1,
            max: 10,
            default: 1,
            description: 'Dedither passes',
        },
        {
            name: 'colors',
            alias: 'c',
            type: 'integer',
            value: '<n>',
            min: 2,
            max: 256,
            description: 'Reduce to at most this many colors (Auto palette)',
        },
        {
            name: 'algorithm',
            type: 'choice',
            value: '<kmeans|wu|median-cut|octree|posterize|none>',
            choices: ALGORITHMS,
            default: 'kmeans',
            description: 'Quantization algorithm',
        },
        {
            name: 'palette',
            type: 'list',
            value: '<id|file.kpal,...>',
            description:
                'Map colors to these palettes (built-in ids from `kromacut palettes` or .kpal files) instead of --colors',
        },
        {
            name: 'keep-detail',
            type: 'boolean',
            description: 'With --palette: keep touching colors distinct where the palette allows',
        },
        {
            name: 'clean-edges',
            type: 'boolean',
            description: `Remove anti-aliasing fringes between regions (needs ≤ ${COLOR_CLEANUP_MAX_COLORS} colors)`,
        },
        {
            name: 'merge-small',
            type: 'number',
            value: '<percent>',
            min: 0.01,
            max: 100,
            description: `Merge colors under this share of the pixels into similar ones (app default 0.5; needs ≤ ${COLOR_CLEANUP_MAX_COLORS} colors)`,
        },
        {
            name: 'keep-thin-lines',
            type: 'boolean',
            default: true,
            description:
                'With --merge-small: keep small colors that form thin lines (--no-keep-thin-lines to merge them)',
        },
        {
            name: 'top',
            type: 'integer',
            value: '<n>',
            min: 0,
            max: 16384,
            default: 16,
            description: 'Swatches to list in the result',
        },
    ],
    examples: [
        'kromacut process photo.jpg --max-size 800 --dedither --colors 8 -o reduced.png --json',
        'kromacut process art.png --palette sup_bambu_pla_basic --keep-detail -o mapped.png',
        'kromacut process reduced.png --clean-edges --merge-small 0.5 -o clean.png',
    ],
    output: '{input, output, steps:[{step, ...details}], image:{width,height,colorCount,swatches,...}}',
};

/** Area-average downscale on premultiplied alpha, so transparent pixels don't bleed color. */
export function downscaleImage(image: RgbaImage, width: number, height: number): RgbaImage {
    if (width === image.width && height === image.height) return image;
    const out = new Uint8ClampedArray(width * height * 4);
    const sx = image.width / width;
    const sy = image.height / height;
    const src = image.data;
    for (let y = 0; y < height; y++) {
        const y0 = y * sy;
        const y1 = y0 + sy;
        for (let x = 0; x < width; x++) {
            const x0 = x * sx;
            const x1 = x0 + sx;
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            let area = 0;
            for (let py = Math.floor(y0); py < Math.min(image.height, Math.ceil(y1)); py++) {
                const wy = Math.min(py + 1, y1) - Math.max(py, y0);
                if (wy <= 0) continue;
                for (let px = Math.floor(x0); px < Math.min(image.width, Math.ceil(x1)); px++) {
                    const wx = Math.min(px + 1, x1) - Math.max(px, x0);
                    if (wx <= 0) continue;
                    const w = wx * wy;
                    const i = (py * image.width + px) * 4;
                    const alpha = src[i + 3];
                    r += src[i] * alpha * w;
                    g += src[i + 1] * alpha * w;
                    b += src[i + 2] * alpha * w;
                    a += alpha * w;
                    area += w;
                }
            }
            const o = (y * width + x) * 4;
            if (a > 0) {
                out[o] = Math.round(r / a);
                out[o + 1] = Math.round(g / a);
                out[o + 2] = Math.round(b / a);
            }
            out[o + 3] = area > 0 ? Math.round(a / area) : 0;
        }
    }
    return { width, height, data: out };
}

const QUANTIZERS = {
    'median-cut': medianCutImageData,
    kmeans: kmeansImageData,
    octree: octreeImageData,
    wu: wuImageData,
    posterize: posterizeImageData,
    none: null,
} as const;

/** The app's quantize Apply (useQuantize) on raw pixels. */
async function quantize(
    image: RgbaImage,
    options: {
        algorithm: (typeof ALGORITHMS)[number];
        finalColors: number;
        paletteColors: string[];
        keepDetail: boolean;
        onProgress: (fraction: number) => void;
    }
): Promise<{ gap: PaletteGap | null }> {
    // The algorithms only read .data/.width/.height, so a plain object stands in for ImageData.
    const data = { data: image.data, width: image.width, height: image.height } as ImageData;
    const fixed = options.paletteColors.length > 0;
    const weight = autoAlgorithmWeight(
        options.algorithm,
        fixed ? { kind: 'fixed-palette' } : { kind: 'auto', finalColors: options.finalColors }
    );
    const run = QUANTIZERS[options.algorithm];
    if (run) await run(data, weight, { onProgress: (f) => options.onProgress(f * 0.6) });
    const measured: { gap: PaletteGap | null } = { gap: null };
    const post = (f: number) => options.onProgress(0.6 + f * 0.4);
    if (fixed) {
        await mapImageToPalette(data, options.paletteColors, {
            onProgress: post,
            keepDetail: options.keepDetail,
            onPaletteGap: (gap) => {
                measured.gap = gap;
            },
        });
    } else {
        await enforcePaletteSizeAsync(data, options.finalColors, post);
    }
    // As the app does: partly transparent pixels become opaque after quantizing.
    const d = image.data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0 && d[i] < 255) d[i] = 255;
    return measured;
}

function requireReduced(image: RgbaImage, step: string) {
    if (countOpaqueColors(image.data, COLOR_CLEANUP_MAX_COLORS) > COLOR_CLEANUP_MAX_COLORS) {
        throw new CliError(
            'INVALID_INPUT',
            `${step} needs an image with at most ${COLOR_CLEANUP_MAX_COLORS} colors; add --colors <n> to reduce it first`
        );
    }
}

export async function runProcess(
    context: CommandContext,
    positionals: string[],
    options: ParsedOptions
): Promise<CommandResult> {
    const [input] = positionals;
    const output = options.output as string;
    if (extname(output).toLowerCase() !== '.png') {
        throw usage('--output must be a .png file');
    }
    const palettes = (options.palette as string[] | undefined) ?? [];
    if (palettes.length && options.colors !== undefined) {
        throw usage('Use either --colors or --palette, not both');
    }
    if (options['keep-detail'] && !palettes.length) {
        throw usage('--keep-detail applies to --palette only');
    }
    if (options.resize !== undefined && options['max-size'] !== undefined) {
        throw usage('Use either --resize or --max-size, not both');
    }
    const source = await loadSource(context, input);
    let image: RgbaImage = {
        width: source.image.width,
        height: source.image.height,
        data: new Uint8ClampedArray(source.image.data),
    };
    const steps: Record<string, unknown>[] = [];

    if (options.resize !== undefined || options['max-size'] !== undefined) {
        let width = image.width;
        let height = image.height;
        let percent: number | null = null;
        if (options.resize !== undefined) {
            const dims = calculateImageResizeDimensions(
                image.width,
                image.height,
                options.resize as number
            );
            ({ width, height, percent } = dims);
        } else {
            const max = options['max-size'] as number;
            const longest = Math.max(image.width, image.height);
            if (longest > max) {
                const scale = max / longest;
                width = Math.max(1, Math.round(image.width * scale));
                height = Math.max(1, Math.round(image.height * scale));
            }
        }
        const from = { width: image.width, height: image.height };
        image = downscaleImage(image, width, height);
        steps.push({ step: 'resize', from, to: { width, height }, percent });
        context.log(`Resized ${from.width}×${from.height} → ${width}×${height}`);
    }

    if (options.dedither) {
        const settings = {
            weight: options['dedither-weight'] as number,
            passes: options['dedither-passes'] as number,
        };
        const before = new Uint8ClampedArray(image.data);
        dedither(image.data, image.width, image.height, settings);
        let changed = 0;
        for (let i = 0; i < before.length; i += 4) {
            if (
                before[i] !== image.data[i] ||
                before[i + 1] !== image.data[i + 1] ||
                before[i + 2] !== image.data[i + 2] ||
                before[i + 3] !== image.data[i + 3]
            ) {
                changed++;
            }
        }
        steps.push({ step: 'dedither', ...settings, changedPixels: changed });
        context.log(`Dedithered: ${changed} pixels changed`);
    }

    if (options.colors !== undefined || palettes.length) {
        const resolved = palettes.length ? await resolvePalettes(context, palettes) : [];
        // The app combines checked palettes in picker order: built-ins first, then custom ones.
        const builtInOrder = new Map(ALL_BUILTIN_PALETTES.map((p, index) => [p.id, index]));
        const pickerOrder = [...resolved].sort(
            (a, b) => (builtInOrder.get(a.id) ?? Infinity) - (builtInOrder.get(b.id) ?? Infinity)
        );
        const paletteColors = selectedPaletteColors(
            pickerOrder.map((p) => p.id),
            pickerOrder.map((p) => ({ id: p.id, colors: p.colors }))
        );
        if (palettes.length && paletteColors.length === 0) {
            throw new CliError('INVALID_INPUT', 'The chosen palettes have no enabled colors');
        }
        const algorithm = options.algorithm as (typeof ALGORITHMS)[number];
        const finalColors = (options.colors as number | undefined) ?? 16;
        const { gap } = await quantize(image, {
            algorithm,
            finalColors,
            paletteColors,
            keepDetail: !!options['keep-detail'],
            onProgress: (fraction) => context.progress('Reducing colors', fraction),
        });
        steps.push({
            step: 'quantize',
            algorithm,
            target: paletteColors.length
                ? {
                      kind: 'palette',
                      palettes: resolved.map((p) => p.id),
                      colorCount: paletteColors.length,
                  }
                : { kind: 'auto', finalColors },
            keepDetail: !!options['keep-detail'],
            paletteGap: gap,
        });
    }

    if (options['clean-edges']) {
        requireReduced(image, '--clean-edges');
        const stats = cleanEdges(image.data, image.width, image.height, {}, (f) =>
            context.progress('Cleaning edges', f)
        );
        steps.push({ step: 'clean-edges', ...stats });
    }

    if (options['merge-small'] !== undefined) {
        requireReduced(image, '--merge-small');
        const plan = mergeSmallColors(
            image.data,
            image.width,
            image.height,
            {
                thresholdPercent: options['merge-small'] as number,
                keepThinLines: options['keep-thin-lines'] !== false,
            },
            (f) => context.progress('Merging small colors', f)
        );
        steps.push({
            step: 'merge-small',
            thresholdPercent: options['merge-small'],
            keepThinLines: options['keep-thin-lines'] !== false,
            under: plan.under,
            merged: plan.merged,
            colorsAfter: plan.colorsAfter,
            keptDistinct: plan.keptDistinct,
            keptLines: plan.keptLines,
        });
    }

    if (!steps.length) {
        context.warn('No processing flags given; the image is written unchanged');
    }
    const written = await context.writeBytes(output, encodePng(image));
    const info = describeImage(image, options.top as number);
    const result = { input, output: written, steps, image: info };
    if (typeof options.summary === 'string') {
        await context.writeBytes(options.summary, `${JSON.stringify(result, null, 2)}\n`);
    }
    return {
        result,
        text: [
            `Wrote ${written}`,
            ...steps.map((s) => `  ${s.step}`),
            `${info.width}×${info.height} px, ${info.colorCount} colors`,
        ].join('\n'),
    };
}
