/** `profiles` and `palettes`: the built-in ids an agent can pass instead of files. */
import type { CommandSpec } from '../args.ts';
import type { CommandContext } from '../context.ts';
import { CliError } from '../errors.ts';
import {
    ALL_BUILTIN_PALETTES,
    findBuiltInPaletteById,
    findTemplateProfile,
    readPaletteFile,
    readProfileFile,
    SUPPLIER_SETS,
    TEMPLATE_PROFILES,
} from '../inputs.ts';
import { existsSync } from 'node:fs';
import type { AutoPaintProfile } from '../../src/lib/profileManager.ts';
import { appearanceHasEvidence } from '../../src/lib/profileManager.ts';
import type { CommandResult } from './types.ts';

export const profilesSpec: CommandSpec = {
    name: 'profiles',
    summary: 'List built-in filament profile templates, or show one profile (template id or file).',
    positionals: [
        {
            name: 'profile',
            description:
                'Template id or .kfil/.kapp/.json/.csv path to show; omit to list templates',
        },
    ],
    options: [],
    examples: [
        'kromacut profiles --json',
        'kromacut profiles bambu-pla-basic',
        'kromacut profiles ./my-filaments.kfil --json',
    ],
    output: 'list: {templates:[{id,name,filamentCount,calibratedCount}], supplierColorSets:[{paletteId,brand,line,colorCount}]}; show: {profiles:[{id,name,source,filaments:[{id,name,brand,color,hidingDistance,calibrated}],appearanceEvidence}]}',
};

function describeProfile(profile: AutoPaintProfile, source: 'template' | 'file') {
    return {
        id: profile.id,
        name: profile.name,
        source,
        filamentCount: profile.filaments.length,
        filaments: profile.filaments.map((filament) => ({
            id: filament.id,
            name: filament.name ?? null,
            brand: filament.brand ?? null,
            color: filament.color.toUpperCase(),
            hidingDistance: filament.td,
            calibrated: !!filament.calibration,
        })),
        appearanceEvidence: appearanceHasEvidence(profile.appearance),
    };
}

export async function runProfiles(
    context: CommandContext,
    positionals: string[]
): Promise<CommandResult> {
    const [spec] = positionals;
    if (!spec) {
        const templates = TEMPLATE_PROFILES.map((profile) => ({
            id: profile.id,
            name: profile.name,
            filamentCount: profile.filaments.length,
            calibratedCount: profile.filaments.filter((f) => f.calibration).length,
        }));
        const supplierColorSets = SUPPLIER_SETS.map((set) => ({
            paletteId: `sup_${set.id}`,
            brand: set.brand,
            line: set.line,
            colorCount: set.filaments.length,
        }));
        const lines = [
            'Filament profile templates (pass the id to --profile):',
            ...templates.map(
                (t) =>
                    `  ${t.id.padEnd(40)} ${t.name} (${t.filamentCount} filaments${t.calibratedCount ? `, ${t.calibratedCount} calibrated` : ''})`
            ),
            '',
            'Supplier color sets are palettes only (see `kromacut palettes`).',
        ];
        return { result: { templates, supplierColorSets }, text: lines.join('\n') };
    }
    let described;
    if (!existsSync(context.resolvePath(spec)) && findTemplateProfile(spec)) {
        described = [describeProfile(findTemplateProfile(spec)!, 'template')];
    } else if (existsSync(context.resolvePath(spec))) {
        described = (await readProfileFile(context, spec)).map((p) => describeProfile(p, 'file'));
    } else {
        throw new CliError(
            'NOT_FOUND',
            `No filament profile file or built-in template "${spec}". Run \`kromacut profiles\` to list template ids.`
        );
    }
    const lines = described.flatMap((profile) => [
        `${profile.name} (${profile.id}) — ${profile.filamentCount} filaments${profile.appearanceEvidence ? ', with appearance evidence' : ''}`,
        ...profile.filaments.map(
            (f) =>
                `  ${f.color}  HD ${f.hidingDistance.toFixed(3)} mm${f.calibrated ? ' (calibrated)' : ''}  ${f.name ?? ''}${f.brand ? ` · ${f.brand}` : ''}  [${f.id}]`
        ),
    ]);
    return { result: { profiles: described }, text: lines.join('\n') };
}

export const palettesSpec: CommandSpec = {
    name: 'palettes',
    summary: 'List built-in reference palettes, or show one palette (id or .kpal file).',
    positionals: [
        {
            name: 'palette',
            description: 'Palette id or .kpal/.json path to show; omit to list',
        },
    ],
    options: [],
    examples: ['kromacut palettes --json', 'kromacut palettes p8', 'kromacut palettes ./mine.kpal'],
    output: 'list: {palettes:[{id,label,size,group}]}; show: {palettes:[{id,label,colors:[{color,name}]}]}',
};

export async function runPalettes(
    context: CommandContext,
    positionals: string[]
): Promise<CommandResult> {
    const [spec] = positionals;
    if (!spec) {
        const palettes = ALL_BUILTIN_PALETTES.filter((p) => p.id !== 'auto').map((p) => ({
            id: p.id,
            label: p.label,
            size: p.size,
            group: p.group ?? 'generic',
        }));
        const lines = [
            'Built-in palettes (pass ids to `kromacut process --palette`):',
            ...palettes.map((p) => `  ${p.id.padEnd(40)} ${p.label} (${p.size} colors)`),
        ];
        return { result: { palettes }, text: lines.join('\n') };
    }
    let palettes;
    const builtIn = !existsSync(context.resolvePath(spec))
        ? findBuiltInPaletteById(spec)
        : undefined;
    if (builtIn) {
        palettes = [
            {
                id: builtIn.id,
                label: builtIn.label,
                colors: builtIn.colors.map((color, index) => ({
                    color: color.toUpperCase(),
                    name: builtIn.colorNames?.[index] ?? null,
                    enabled: true,
                })),
            },
        ];
    } else if (existsSync(context.resolvePath(spec))) {
        palettes = (await readPaletteFile(context, spec)).map((palette) => ({
            id: palette.id,
            label: palette.name,
            colors: palette.colors.map((color, index) => ({
                color: color.toUpperCase(),
                name: palette.colorNames?.[index] || null,
                enabled: !palette.disabledColors?.includes(index),
            })),
        }));
    } else {
        throw new CliError(
            'NOT_FOUND',
            `No palette file or built-in palette "${spec}". Run \`kromacut palettes\` to list ids.`
        );
    }
    const lines = palettes.flatMap((palette) => [
        `${palette.label} (${palette.id}) — ${palette.colors.length} colors`,
        ...palette.colors.map(
            (c) => `  ${c.color}${c.name ? `  ${c.name}` : ''}${c.enabled ? '' : '  (disabled)'}`
        ),
    ]);
    return { result: { palettes }, text: lines.join('\n') };
}
