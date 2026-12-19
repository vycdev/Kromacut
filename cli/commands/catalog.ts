/** `profiles` and `palettes`: the built-in ids an agent can pass instead of files. */
import type { CommandSpec } from '../args.ts';
import type { CommandContext } from '../context.ts';
import { CliError } from '../errors.ts';
import {
    allPalettes,
    findBuiltInPaletteById,
    findCommunityProfile,
    readPaletteFile,
    readProfileFile,
} from '../inputs.ts';
import { listCommunityProfiles } from '../community.ts';
import { existsSync } from 'node:fs';
import type { AutoPaintProfile } from '../../src/lib/profileManager.ts';
import { appearanceHasEvidence } from '../../src/lib/profileManager.ts';
import type { CommandResult } from './types.ts';

export const profilesSpec: CommandSpec = {
    name: 'profiles',
    summary: 'List community filament profiles, or show one profile (community id or file).',
    positionals: [
        {
            name: 'profile',
            description:
                'Community profile id or .kfil/.kapp/.json/.csv path to show; omit to list them',
        },
    ],
    options: [],
    examples: [
        'kromacut profiles --json',
        'kromacut profiles snapmaker/snapspeed-pla/u1-four-color',
        'kromacut profiles ./my-filaments.kfil --json',
    ],
    output: 'list: {profiles:[{id,name,kind,filamentCount,calibratedCount}]}; show: {profiles:[{id,name,source,filaments:[{id,name,brand,color,hidingDistance,calibrated}],appearanceEvidence}]}',
};

function describeProfile(profile: AutoPaintProfile, source: 'community' | 'file') {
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
        const profiles = listCommunityProfiles();
        const lines = [
            'Community filament profiles (pass the id to --profile):',
            ...profiles.map(
                (p) =>
                    `  ${p.id.padEnd(44)} ${p.name} (${p.filamentCount} filaments, ${p.kind}${p.calibratedCount ? `, ${p.calibratedCount} calibrated` : ''})`
            ),
            '',
            'Supplier color sets are palettes (see `kromacut palettes`).',
        ];
        return { result: { profiles }, text: lines.join('\n') };
    }
    let described;
    const community = existsSync(context.resolvePath(spec)) ? undefined : findCommunityProfile(spec);
    if (community) {
        described = [describeProfile(community, 'community')];
    } else if (existsSync(context.resolvePath(spec))) {
        described = (await readProfileFile(context, spec)).map((p) => describeProfile(p, 'file'));
    } else {
        throw new CliError(
            'NOT_FOUND',
            `No filament profile file or community profile "${spec}". Run \`kromacut profiles\` to list community profile ids.`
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
        const palettes = allPalettes().filter((p) => p.id !== 'auto').map((p) => ({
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
