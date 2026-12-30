/** `export`: build the printable model and write it as 3MF or STL, as the 3D view's Export does. */
import { extname } from 'node:path';
import { exportObjectTo3MFBlob } from '../../src/lib/export3mf.ts';
import { exportObjectToStlBlob } from '../../src/lib/exportStl.ts';
import { export3mfOptionsFromState } from '../../src/lib/headlessBuild.ts';
import type { CommandSpec, ParsedOptions } from '../args.ts';
import type { CommandContext } from '../context.ts';
import { CliError, usage } from '../errors.ts';
import { AUTO_PAINT_OPTIONS, PRINT_OPTIONS, PROFILE_OPTIONS } from '../inputs.ts';
import { instructionsFile, printInstructionsText } from '../instructions.ts';
import { inspect3mf, inspectStl } from '../meshReport.ts';
import { buildModel, describeBuild, MANUAL_OPTIONS, prepareBuild } from '../pipeline.ts';
import { buildSummaryText, SAVE_OPTIONS } from './autopaint.ts';
import { loadWasmKernels, logWasmFailure } from '../wasmKernels.ts';
import type { CommandResult } from './types.ts';

export const exportSpec: CommandSpec = {
    name: 'export',
    summary: 'Build the layered model from an image or project and write a 3MF or STL.',
    description:
        'Manual mode prints one band per image color (order and heights from --order/--heights, else darkest first ' +
        'and one layer each). Auto-paint mode (--profile, or a project saved in Auto-paint) plans filament stacks first, ' +
        'exactly as `kromacut autopaint`. The written file is read back and its topology checked; an open or ' +
        'non-manifold mesh fails the command unless --no-check is given. STL holds one color-less body and is not ' +
        'available for flat-paint, per-region or multi-head layouts; use 3MF for those.',
    positionals: [
        { name: 'input', description: 'Image (.png/.jpg) or project (.kproj)', required: true },
    ],
    options: [
        {
            name: 'output',
            alias: 'o',
            type: 'string',
            value: '<file.3mf|file.stl>',
            required: true,
            description: 'Model file to write; the extension picks the format',
        },
        ...SAVE_OPTIONS,
        {
            name: 'check',
            type: 'boolean',
            default: true,
            description:
                'Read the written model back and fail if it is not closed and manifold (--no-check to skip)',
        },
        ...MANUAL_OPTIONS,
        ...PRINT_OPTIONS,
        ...PROFILE_OPTIONS,
        ...AUTO_PAINT_OPTIONS,
    ],
    examples: [
        'kromacut export reduced.png -o print.3mf --instructions print.txt --json',
        'kromacut export reduced.png --order 2,0,1 --heights 0.4,0.24,0.6 -o print.stl',
        'kromacut export art.png -p bambu-pla-basic --mode flat-paint -o flat.3mf',
        'kromacut export project.kproj -o project.3mf',
    ],
    output: '{input, output, format, bytes, model:{objects,triangles,watertight,...}, build:{...same fields as `autopaint` or the manual layers}, instructions}',
};

export async function runExport(
    context: CommandContext,
    positionals: string[],
    options: ParsedOptions
): Promise<CommandResult> {
    const [input] = positionals;
    const output = options.output as string;
    const format = extname(output).toLowerCase().slice(1);
    if (format !== '3mf' && format !== 'stl') {
        throw usage('--output must end in .3mf or .stl');
    }
    const build = await prepareBuild(context, input, options);
    const description = describeBuild(build);
    const {
        root,
        result: { fillerSummary },
        stlUnavailable,
    } = await buildModel(context, build);
    if (format === 'stl' && stlUnavailable) {
        throw new CliError(
            'INVALID_INPUT',
            'STL export is not available for flat-paint, per-region or multi-head layouts; write a .3mf instead'
        );
    }
    let blob: Blob;
    try {
        blob =
            format === '3mf'
                ? await exportObjectTo3MFBlob(root, {
                      ...export3mfOptionsFromState(build.state),
                      wasm: await loadWasmKernels(context),
                      onWasmFailure: logWasmFailure(context),
                      onProgress: (fraction) => context.progress('Writing 3MF', fraction),
                  })
                : await exportObjectToStlBlob(root, (fraction) =>
                      context.progress('Writing STL', fraction)
                  );
    } catch (error) {
        throw new CliError(
            'FAILED',
            `${format.toUpperCase()} export failed: ${error instanceof Error ? error.message : String(error)}`
        );
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const written = await context.writeBytes(output, bytes);

    let model: Record<string, unknown> | null = null;
    if (options.check !== false) {
        // The file was just written by Kromacut: failing to read it back is a failed export.
        const readBack = async <T>(read: () => T | Promise<T>): Promise<T> => {
            try {
                return await read();
            } catch (error) {
                throw new CliError(
                    'FAILED',
                    `${written} was written but could not be read back: ${error instanceof Error ? error.message : String(error)}`,
                    { output: written }
                );
            }
        };
        if (format === '3mf') {
            const report = await readBack(() => inspect3mf(bytes, output));
            model = {
                objects: report.objects.length,
                triangles: report.totalTriangles,
                watertight: report.allWatertight,
                layerHeight: report.layerHeight,
                firstLayerHeight: report.firstLayerHeight,
                extruderCount: report.extruderCount,
                filamentColors: report.filamentColors,
                pauseHeights: report.pauseHeights,
                problems: report.objects
                    .filter((o) => !o.watertight)
                    .map((o) => ({
                        id: o.id,
                        name: o.name,
                        boundaryEdges: o.boundaryEdges,
                        nonManifoldEdges: o.nonManifoldEdges,
                        inconsistentWindingEdges: o.inconsistentWindingEdges,
                    })),
            };
        } else {
            const report = await readBack(() => inspectStl(bytes, output));
            model = {
                objects: 1,
                triangles: report.triangleCount,
                watertight: report.watertight,
                bounds: report.bounds,
                problems: report.watertight
                    ? []
                    : [
                          {
                              boundaryEdges: report.boundaryEdges,
                              nonManifoldEdges: report.nonManifoldEdges,
                              inconsistentWindingEdges: report.inconsistentWindingEdges,
                          },
                      ],
            };
        }
        if (!model.watertight) {
            throw new CliError(
                'FAILED',
                `${written} was written but is not closed and manifold; run \`kromacut inspect ${output}\` for details`,
                { output: written, model }
            );
        }
    }

    const instructions = printInstructionsText(build.state, fillerSummary);
    if (typeof options.instructions === 'string') {
        const path = await context.writeBytes(
            options.instructions,
            instructionsFile(options.instructions, build.state, description, fillerSummary)
        );
        context.log(`Saved instructions to ${path}`);
    }
    const result = {
        input,
        output: written,
        format,
        bytes: bytes.length,
        model,
        build: description,
        instructions,
    };
    return {
        result,
        text: [
            `Wrote ${written} (${(bytes.length / 1024).toFixed(1)} KiB${model ? `, ${model.objects} objects, ${model.triangles} triangles, ${model.watertight ? 'watertight' : 'NOT watertight'}` : ''})`,
            ...buildSummaryText(description),
            '',
            instructions,
        ].join('\n'),
    };
}
