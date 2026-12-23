import type { Filament } from '../types/index.ts';
import {
    channelHds,
    OPACITY_JND,
    predictOpacityLayersForTds,
    solveOpacityTransmission,
} from './calibration.ts';
import { parseHexRgb } from './colorSpace.ts';
import { hexLuminance } from './colorUtils.ts';

type BaseFilament = Pick<Filament, 'id' | 'color' | 'td' | 'calibration'>;

function extremeFilament(
    filaments: readonly BaseFilament[],
    better: (candidate: number, current: number) => boolean
): BaseFilament | undefined {
    if (filaments.length === 0) return undefined;
    return filaments.reduce((best, filament) =>
        better(hexLuminance(filament.color), hexLuminance(best.color)) ? filament : best
    );
}

/** The channel that decides when this filament hides this base. */
function governingChannel(
    filamentColor: string,
    baseColor: string,
    td: readonly [number, number, number]
): number {
    const filament = parseHexRgb(filamentColor) ?? [0, 0, 0];
    const base = parseHexRgb(baseColor) ?? [0, 0, 0];
    let best = 0;
    let bestScore = -Infinity;
    for (let channel = 0; channel < 3; channel++) {
        const score = Math.abs(filament[channel] - base[channel]) * td[channel];
        if (score > bestScore) {
            best = channel;
            bestScore = score;
        }
    }
    return best;
}

/**
 * Bases a filament's wedge reads best over: ones it can visibly hide within the wedge, starting
 * with the darkest and then preferring bases another channel decides.
 */
export function recommendedCalibrationBaseIds(
    filament: BaseFilament,
    filaments: readonly BaseFilament[],
    layerHeight: number,
    maxLayers: number,
    count: number
): string[] {
    const darkestId = extremeFilament(filaments, (a, b) => a < b)?.id;
    const lightestId = extremeFilament(filaments, (a, b) => a > b)?.id;
    const td = channelHds(filament);
    const candidates = filaments.flatMap((base) => {
        if (!solveOpacityTransmission(filament.color, OPACITY_JND, base.color)) return [];
        const predicted = predictOpacityLayersForTds(
            filament.color,
            td,
            layerHeight,
            OPACITY_JND,
            base.color,
            maxLayers
        );
        if (predicted === undefined) return [];
        return [
            {
                base,
                useful: predicted > 1 && predicted <= maxLayers,
                channel: governingChannel(filament.color, base.color, td),
                // Reads near the middle of the wedge say the most.
                midness: 1 - Math.abs(predicted - maxLayers / 2) / Math.max(1, maxLayers / 2),
            },
        ];
    });

    const useful = candidates.filter((candidate) => candidate.useful);
    const pool = useful.length > 0 ? useful : candidates;
    if (pool.length === 0) return [lightestId ?? filament.id];

    const selected = [
        pool.find((candidate) => candidate.base.id === darkestId) ??
            [...pool].sort((a, b) => hexLuminance(a.base.color) - hexLuminance(b.base.color))[0],
    ];
    while (selected.length < count && selected.length < pool.length) {
        const covered = new Set(selected.map((candidate) => candidate.channel));
        const score = (candidate: (typeof pool)[number]) =>
            (covered.has(candidate.channel) ? 0 : 10) + candidate.midness;
        const next = pool
            .filter((candidate) => !selected.some((item) => item.base.id === candidate.base.id))
            .sort((a, b) => score(b) - score(a))[0];
        if (!next) break;
        selected.push(next);
    }
    return selected.map((candidate) => candidate.base.id);
}
