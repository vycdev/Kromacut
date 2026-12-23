/** `autopaint`: plan the filament stack for an image and report predicted colors and swaps. */
import type { CommandSpec, ParsedOptions } from '../args.ts';
import type { CommandContext } from '../context.ts';
import { toJson } from '../context.ts';
import { AUTO_PAINT_OPTIONS, PRINT_OPTIONS, PROFILE_OPTIONS } from '../inputs.ts';
import { instructionsFile, printInstructionsText } from '../instructions.ts';
import { describeBuild, MANUAL_OPTIONS, prepareBuild, type BuildDescription } from '../pipeline.ts';
import type { CommandResult } from './types.ts';

export const SAVE_OPTIONS = [
    {
        name: 'instructions',
        type: 'string' as const,
        value: '<file.txt|file.json>',
        description:
            'Write the print instructions: .txt is the Copy button text, .json adds the full build description',
    },
];

export const autopaintSpec: CommandSpec = {
    name: 'autopaint',
    summary: 'Choose filament stacks for an image with Auto-paint and report the plan.',
    description:
        'Runs the same Auto-paint as the 3D panel: printable-detail simulation, the optimizer and the chosen layout ' +
        '(relief, flat-paint, per-region or multi-head). Results are deterministic: the optimizer seed defaults to a ' +
        'hash of the inputs, so the same image, filaments and settings give the same plan. Filaments come from ' +
        '--profile (a community profile id from `kromacut profiles` or a profile file) or from a .kproj project.',
    positionals: [
        { name: 'input', description: 'Image (.png/.jpg) or project (.kproj)', required: true },
    ],
    options: [
        ...PROFILE_OPTIONS,
        ...AUTO_PAINT_OPTIONS,
        ...PRINT_OPTIONS,
        ...MANUAL_OPTIONS.filter((option) => option.name === 'max-colors'),
        {
            name: 'save-plan',
            type: 'string',
            value: '<file.json>',
            description: 'Write the JSON result (the plan) to this file',
        },
        ...SAVE_OPTIONS,
    ],
    examples: [
        'kromacut autopaint reduced.png --profile bambu-pla-basic --json',
        'kromacut autopaint art.png -p filaments.kfil --mode flat-paint --save-plan plan.json',
        'kromacut autopaint art.png -p filaments.kfil --mode multi-head --heads 4 --instructions steps.txt',
    ],
    output: '{paintMode,mode,image,print,profile,autoPaint,totalHeight,stack:[{filamentId,name,color,startHeight,endHeight,startLayer}],colors:[{target,predicted,deltaE00,share,height}],deltaE00:{average,median,p95,worst},quality,optimizer,colorSeparation,printableDetail,swapPlan:[{type,color,layer,height}],multiHead:{heads,headSchedule}|null,regionStacks|null,notices,instructions}',
};

export function buildSummaryText(description: BuildDescription): string[] {
    const lines: string[] = [];
    if (description.paintMode === 'manual') {
        lines.push(`Manual stack, total height ${description.totalHeight.toFixed(3)} mm`);
        for (const layer of description.layers) {
            lines.push(
                `  ${layer.color}  ${layer.startHeight.toFixed(3)}–${layer.endHeight.toFixed(3)} mm (from layer ${layer.startLayer})`
            );
        }
        return lines;
    }
    const auto = description;
    lines.push(
        `Auto-paint (${auto.mode}) with ${auto.profile.name}: ${auto.stack.length} filament bands, total height ${auto.totalHeight.toFixed(3)} mm`
    );
    lines.push(
        `ΔE00 average ${auto.deltaE00.average.toFixed(2)}, median ${auto.deltaE00.median.toFixed(2)}, p95 ${auto.deltaE00.p95.toFixed(2)}; quality ${auto.quality.label}`
    );
    if (auto.importantArea) {
        const { before, after } = auto.importantArea;
        const change = (key: 'marked' | 'rest') =>
            [before?.[key], after[key]]
                .filter((value) => typeof value === 'number')
                .map((value) => value.toFixed(2))
                .join(' → ');
        lines.push(
            `Important area (${auto.autoPaint.importantAreaStrength}%): ΔE00 ${change('marked')}, rest of the picture ${change('rest')}`
        );
    }
    lines.push('Stack (bottom to top):');
    for (const band of auto.stack) {
        lines.push(
            `  ${band.color}  ${band.startHeight.toFixed(3)}–${band.endHeight.toFixed(3)} mm  ${band.name ?? band.filamentId}`
        );
    }
    lines.push('Colors (target → predicted, ΔE00, share):');
    for (const color of auto.colors) {
        lines.push(
            `  ${color.target} → ${color.predicted}  ${color.deltaE00.toFixed(2)}  ${(color.share * 100).toFixed(1)}%`
        );
    }
    return lines;
}

export async function runAutopaint(
    context: CommandContext,
    positionals: string[],
    options: ParsedOptions
): Promise<CommandResult> {
    const build = await prepareBuild(context, positionals[0], options, 'autopaint');
    const description = describeBuild(build);
    const instructions = printInstructionsText(build.state);
    const result = { input: positionals[0], ...description, instructions };
    if (typeof options['save-plan'] === 'string') {
        const written = await context.writeBytes(options['save-plan'], `${toJson(result)}\n`);
        context.log(`Saved plan to ${written}`);
    }
    if (typeof options.instructions === 'string') {
        const written = await context.writeBytes(
            options.instructions,
            instructionsFile(options.instructions, build.state, description)
        );
        context.log(`Saved instructions to ${written}`);
    }
    return { result, text: [...buildSummaryText(description), '', instructions].join('\n') };
}
