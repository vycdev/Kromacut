/**
 * The wedge fit written the plain way: every candidate gets its full bisection, nothing is cached
 * and nothing stops early. `src/lib/calibration.ts` must return exactly the same numbers.
 */
import { deltaE2000 } from '../../src/lib/colorDifference.ts';
import { blendSrgbChannel, parseHexRgb, type Rgb } from '../../src/lib/colorSpace.ts';
import {
    deriveChannelTds,
    OPACITY_JND,
    solveOpacityTransmission,
    type FrontlitCalibrationInput,
    type FrontlitCalibrationRead,
} from '../../src/lib/calibration.ts';

type Mode = 'interval' | 'center';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function readResidual(
    filament: Rgb,
    td: Rgb,
    read: FrontlitCalibrationRead,
    layerHeight: number,
    jnd: number,
    maxLayers: number,
    mode: Mode
): number {
    const base = parseHexRgb(read.baseColor)!;
    const layers = Math.max(maxLayers, read.opacityLayers + 24, 240);
    const deltaAt = (thickness: number) =>
        deltaE2000(
            [0, 1, 2].map((channel) =>
                blendSrgbChannel(
                    base[channel],
                    filament[channel],
                    Math.pow(10, -thickness / td[channel])
                )
            ) as Rgb,
            filament
        );
    if (deltaAt(0) < jnd) return 50;
    let hi = Math.max(layerHeight, layers * layerHeight);
    for (let guard = 0; guard < 8 && deltaAt(hi) > jnd; guard++) hi *= 1.8;
    let threshold = layers + 1;
    if (!(deltaAt(hi) > jnd)) {
        let lo = 0;
        for (let i = 0; i < 36; i++) {
            const mid = (lo + hi) / 2;
            if (deltaAt(mid) > jnd) lo = mid;
            else hi = mid;
        }
        threshold = hi / layerHeight;
    }
    if (mode === 'center') return threshold - (read.opacityLayers - 0.5);
    const lower = Math.max(0, read.opacityLayers - 1);
    if (threshold <= lower) return lower - threshold;
    return threshold <= read.opacityLayers ? 0 : threshold - read.opacityLayers;
}

export function referenceFit(
    input: FrontlitCalibrationInput,
    jnd = OPACITY_JND,
    mode: Mode = 'interval'
) {
    const { filamentColor: color, layerHeight, maxLayers = 0 } = input;
    const reads = input.reads!;
    const filament = parseHexRgb(color)!;
    const transmission = solveOpacityTransmission(color, jnd, reads[0].baseColor);
    if (transmission === undefined) return undefined;
    const anchor = clamp(
        -(reads[0].opacityLayers * layerHeight) / Math.log10(transmission),
        0.05,
        12
    );
    const evaluate = (scalar: number, strength: number) => {
        const td = deriveChannelTds(color, scalar, strength);
        let residual = 0;
        for (const read of reads) {
            const r = readResidual(filament, td, read, layerHeight, jnd, maxLayers, mode);
            residual += r * r;
        }
        const scalarOffset = Math.log(scalar / anchor);
        const strengthOffset = strength - 0.5;
        const adjustment = scalarOffset * scalarOffset + strengthOffset * strengthOffset;
        return { scalar, strength, td, residual, adjustment };
    };
    type Candidate = ReturnType<typeof evaluate>;
    const isBetter = (left: Candidate, right: Candidate) => {
        for (const key of ['residual', 'adjustment', 'strength'] as const) {
            if (left[key] + 1e-9 < right[key]) return true;
            if (right[key] + 1e-9 < left[key]) return false;
        }
        return left.scalar < right.scalar;
    };

    let best = evaluate(anchor, 0.5);
    const coarse: Candidate[] = [];
    const strengths =
        reads.length === 1
            ? [0.5]
            : Array.from({ length: 26 }, (_, index) => Math.min(1.25, index * 0.05));
    for (const strength of strengths) {
        for (let index = 0; index < 33; index++) {
            const scalar = clamp(anchor * Math.exp(-0.8 + index * 0.05), 0.05, 12);
            const candidate = evaluate(scalar, strength);
            coarse.push(candidate);
            if (isBetter(candidate, best)) best = candidate;
        }
    }
    for (let step = 0.08; step >= 0.005; step *= 0.5) {
        let improved = true;
        for (let pass = 0; improved && pass < 6; pass++) {
            improved = false;
            for (const scalarOffset of [-step, 0, step]) {
                for (const strengthOffset of reads.length === 1 ? [0] : [-step, 0, step]) {
                    if (scalarOffset === 0 && strengthOffset === 0) continue;
                    const candidate = evaluate(
                        clamp(best.scalar * Math.exp(scalarOffset), 0.05, 12),
                        clamp(best.strength + strengthOffset, 0, 1.25)
                    );
                    if (!isBetter(candidate, best)) continue;
                    best = candidate;
                    improved = true;
                }
            }
        }
    }
    const feasible = coarse
        .filter(({ residual }) => residual <= best.residual + 0.01)
        .map(({ strength }) => strength);
    feasible.push(best.strength);
    return {
        td: best.td,
        residual: best.residual,
        rmsLayers: Math.sqrt(best.residual / reads.length),
        selectivityStrength: best.strength,
        selectivityRange: [Math.min(...feasible), Math.max(...feasible)],
    };
}

/** The JND search over every filament with two or more reads. */
export function referenceSessionJnd(filaments: FrontlitCalibrationInput[]) {
    const evaluate = (jnd: number) =>
        filaments.reduce(
            (sum, filament) => sum + (referenceFit(filament, jnd, 'center')?.residual ?? 1000),
            0
        );
    const defaultResidual = evaluate(OPACITY_JND);
    let best = { jnd: OPACITY_JND, residual: defaultResidual };
    const search = (from: number, to: number, step: number) => {
        for (let jnd = from; jnd <= to + 1e-9; jnd += step) {
            const rounded = Number(jnd.toFixed(2));
            const residual = evaluate(rounded);
            if (residual < best.residual) best = { jnd: rounded, residual };
        }
    };
    search(1, 3, 0.2);
    search(Math.max(1, best.jnd - 0.16), Math.min(3, best.jnd + 0.16), 0.04);
    const accepted =
        defaultResidual - best.residual >= Math.max(0.1, filaments.length * 0.04) &&
        best.jnd > 1 + 1e-9 &&
        best.jnd < 3 - 1e-9;
    return accepted
        ? { ...best, jndSource: 'session-fit' }
        : { jnd: OPACITY_JND, residual: defaultResidual, jndSource: 'default' };
}
