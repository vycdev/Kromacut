/** `process`: the 2D image steps (resize, dedither, quantize, color cleanup) without the app. */
import { extname } from 'node:path';
import { autoAlgorithmWeight } from '../../src/lib/algorithmWeight.ts';
import { dedither } from '../../src/lib/dedither.ts';
import {
    cleanEdges,
    COLOR_CLEANUP_MAX_COLORS,
    countOpaqueColors,
} from '../../src/lib/edgeClean.ts';
import { WasmColorPasses } from '../../src/lib/colorPassesWasm.ts';
import { calculateImageResizeDimensions } from '../../src/lib/imageResize.ts';
import {
    applyImageStyle,
    DEFAULT_STYLE_COLORS,
    IMAGE_STYLE_IDS,
    STYLE_STRENGTH_MAX,
    STYLE_STRENGTH_MIN,
    type ImageStyle,
    type ImageStyleId,
} from '../../src/lib/imageStyles.ts';
import { mergeSmallColors } from '../../src/lib/mergeSmallColors.ts';
import { quantizeImageData, type QuantizeAlgorithm } from '../../src/lib/quantizeImage.ts';
import { DEFAULT_RESIZE_MODE, RESIZE_MODES, resampleImage } from '../../src/lib/resample.ts';
import { selectedPaletteColors } from '../../src/lib/paletteSelection.ts';
import type { PaletteGap } from '../../src/lib/paletteMapping.ts';
import { formatHexRgb, parseHexRgb } from '../../src/lib/colorSpace.ts';
import type { CommandSpec, ParsedOptions } from '../args.ts';
import type { CommandContext } from '../context.ts';
import { CliError, usage } from '../errors.ts';
import { encodePng, type RgbaImage } from '../image.ts';
import { ALL_BUILTIN_PALETTES, loadSource, resolvePalettes } from '../inputs.ts';
import { loadWasmKernels, logWasmFailure } from '../wasmKernels.ts';
import { describeImage } from './inspect.ts';
import type { CommandResult } from './types.ts';

const ALGORITHMS = [
    'kmeans',
    'wu',
    'median-cut',
    'octree',
    'posterize',
    'none',
] as const satisfies readonly QuantizeAlgorithm[];

/** Style names on the command line, such as `black-and-white` for the app's `blackAndWhite`. */
const styleName = (id: ImageStyleId) => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const STYLE_NAMES = IMAGE_STYLE_IDS.map(styleName);

export const processSpec: CommandSpec = {
    name: 'process',
    summary:
        'Run the 2D image steps (resize, style, dedither, reduce colors, clean up) and write a PNG.',
    description:
        'Steps run in a fixed order: resize, style, dedither, quantize (reduce colors), clean edges, merge small colors. ' +
        'Each runs only when its flag is given. Every step uses the same code as the app, ' +
        'so the same input gives the same pixels.',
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
        {
            name: 'resize-mode',
            type: 'choice',
            value: '<smooth|sharp>',
            choices: RESIZE_MODES,
            default: DEFAULT_RESIZE_MODE,
            description:
                "Resize method, as in the Resize dialog: smooth blends, sharp keeps each area's most common color",
        },
        {
            name: 'style',
            type: 'choice',
            value: `<${STYLE_NAMES.join('|')}>`,
            choices: STYLE_NAMES,
            description: 'Style preset, as in the Adjustments panel',
        },
        {
            name: 'style-strength',
            type: 'integer',
            value: '<1-100>',
            min: STYLE_STRENGTH_MIN,
            max: STYLE_STRENGTH_MAX,
            description: `With --style: how much the style replaces the image colors (default ${STYLE_STRENGTH_MAX})`,
        },
        {
            name: 'style-colors',
            type: 'list',
            value: '<#dark,#light>',
            description: `With --style two-colors: its two colors (default ${DEFAULT_STYLE_COLORS.dark},${DEFAULT_STYLE_COLORS.light})`,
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
        'kromacut process photo.jpg --style sepia --colors 6 -o sepia.png',
        'kromacut process art.png --palette sup_bambu_pla_basic --keep-detail -o mapped.png',
        'kromacut process reduced.png --clean-edges --merge-small 0.5 -o clean.png',
    ],
    output: '{input, output, steps:[{step, ...details}], image:{width,height,colorCount,swatches,...}}',
};

/** The app's quantize Apply (useQuantize) on raw pixels, through the same library call. */
async function quantize(
    image: RgbaImage,
    options: {
        algorithm: QuantizeAlgorithm;
        finalColors: number;
        paletteColors: string[];
        keepDetail: boolean;
        wasm: WasmColorPasses;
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
    const measured: { gap: PaletteGap | null } = { gap: null };
    await quantizeImageData(
        data,
        {
            algorithm: options.algorithm,
            weight,
            target: fixed
                ? { kind: 'palette', colors: options.paletteColors, keepDetail: options.keepDetail }
                : { kind: 'auto', finalColors: options.finalColors },
        },
        {
            wasm: options.wasm,
            onAlgorithmProgress: (f) => options.onProgress(f * 0.6),
            onPostProgress: (f) => options.onProgress(0.6 + f * 0.4),
            onPaletteGap: (gap) => {
                measured.gap = gap;
            },
        }
    );
    return measured;
}

/** The style the options ask for, with the Adjustments panel's defaults. */
function readStyle(options: ParsedOptions): ImageStyle | null {
    const id = IMAGE_STYLE_IDS.find((name) => styleName(name) === options.style);
    const colors = options['style-colors'] as string[] | undefined;
    if (!id) {
        if (colors || options['style-strength'] !== undefined) {
            throw usage('--style-strength and --style-colors apply to --style only');
        }
        return null;
    }
    const strength = (options['style-strength'] as number | undefined) ?? STYLE_STRENGTH_MAX;
    if (id !== 'twoColors') {
        if (colors) throw usage('--style-colors applies to --style two-colors only');
        return { id, strength };
    }
    if (!colors) return { id, strength, colors: DEFAULT_STYLE_COLORS };
    const [dark, light] = colors.map(parseHexRgb);
    if (colors.length !== 2 || !dark || !light) {
        throw usage('--style-colors needs two hex colors, the dark one first: #0a2989,#f5c860');
    }
    return {
        id,
        strength,
        colors: { dark: formatHexRgb(...dark), light: formatHexRgb(...light) },
    };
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
    const style = readStyle(options);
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
        const mode = options['resize-mode'] as (typeof RESIZE_MODES)[number];
        if (width !== image.width || height !== image.height) {
            image = { width, height, data: await resampleImage(image, width, height, mode) };
        }
        steps.push({ step: 'resize', from, to: { width, height }, percent, mode });
        context.log(`Resized ${from.width}×${from.height} → ${width}×${height}`);
    }

    if (style) {
        applyImageStyle(image.data, style);
        const { id, ...settings } = style;
        steps.push({ step: 'style', style: styleName(id), ...settings });
        context.log(`Applied style ${styleName(id)} at ${style.strength}%`);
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
            wasm: new WasmColorPasses(await loadWasmKernels(context), logWasmFailure(context)),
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
