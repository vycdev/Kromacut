import type { Filament } from '../types';
import type { CanonicalSrgbColor, AppearanceAnchorLayer } from '../types/appearance';
import {
    fingerprintAppearanceFilaments,
    MAX_STACK_MATRIX_SAMPLES,
    MAX_STACK_MATRIX_RECIPE_LAYERS,
    type StackMatrixCalibrationV1,
} from './appearanceProfile.ts';
import { blendColors, hexToRgb, rgbToHex, type RGB } from './autoPaint.ts';
import { channelHdsForSubstrate } from './calibration.ts';
import { rgbToLab, type Rgb } from './colorDifference.ts';
import { deltaE76Squared, srgbLuma } from './colorSpace.ts';
import { expandShortHex } from './colorUtils.ts';
import { fingerprintJson } from './fingerprint.ts';
import { createProjectiveMapper, type MatrixPhotoPoint } from './stackMatrixPhotoAlignment.ts';
import { planAdaptiveStackMatrix } from './stackMatrixPlanning.ts';
import { randomUuid } from './uuid.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import { MessageError } from './messageError.ts';

export type { MatrixPhotoPoint } from './stackMatrixPhotoAlignment';

export interface StackMatrixBuildOptions {
    layerHeight: number;
    firstLayerHeight: number;
    /** Legacy fixed-depth planner. Omitted when a physical recipe cap is supplied. */
    stackLayerCount?: number;
    /** Maximum recipe thickness in mm; does not change the regular print layer height. */
    maximumRecipeThickness?: number;
    /** Conservative whole-board material-change bound, including corner references. */
    maximumSwapCycles?: number;
    previousMatrices?: readonly StackMatrixCalibrationV1[];
    maximumSamples: number;
    backingFilamentId: string;
    /** Fingerprint of the complete named profile that owns this subset matrix. */
    ownerProfileFingerprint?: string;
}

interface StackMatrixCompletionEvidence {
    alignmentConfidence: number;
    alignmentMethod: 'detected' | 'manual';
    alignmentVerified: boolean;
}

export const STACK_MATRIX_PATCH_SIZE_MM = 5;
export const STACK_MATRIX_GAP_MM = 0;
/** Data cells of a new board unless the user picks another count. */
export const STACK_MATRIX_DEFAULT_SAMPLES = 256;

const MAX_MATRIX_FILAMENTS = 8;
const MIN_HD_GAMUT_POOL_SIZE = 8_192;
const HD_GAMUT_POOL_MULTIPLIER = 8;

export function lightestStackMatrixFilamentId(
    filaments: readonly Pick<Filament, 'id' | 'color'>[]
): string {
    let lightestId = '';
    let lightestLuminance = Number.NEGATIVE_INFINITY;
    for (const filament of filaments) {
        const rgb = hexToRgb(filament.color);
        const luminance = srgbLuma(rgb.r, rgb.g, rgb.b);
        if (luminance > lightestLuminance) {
            lightestId = filament.id;
            lightestLuminance = luminance;
        }
    }
    return lightestId;
}

function roundHeight(value: number): number {
    return Math.round(value * 1e6) / 1e6;
}

function canonicalColor(rgb: RGB | Rgb): CanonicalSrgbColor {
    const values = Array.isArray(rgb) ? rgb : [rgb.r, rgb.g, rgb.b];
    const channels = values.map((channel) => Math.round(Math.max(0, Math.min(255, channel)))) as [
        number,
        number,
        number,
    ];
    return {
        space: 'srgb',
        encoding: 'uint8',
        whitePoint: 'D65',
        rgb: channels,
        hex: rgbToHex({ r: channels[0], g: channels[1], b: channels[2] }),
    };
}

export function matrixFoundationLayerThicknesses(
    layerHeight: number,
    firstLayerHeight: number
): number[] {
    // A new board starts with exactly one printable first layer. Do not add
    // structural or HD-derived layers: stored boards retain their own frozen
    // foundation schedule, while opacity is handled when applying evidence.
    return [roundHeight(Math.max(0.001, printableFirstLayerHeight(layerHeight, firstLayerHeight)))];
}

function decodeCombination(value: number, base: number, length: number): number[] {
    const stack = new Array<number>(length);
    let remaining = value;
    for (let index = length - 1; index >= 0; index--) {
        stack[index] = remaining % base;
        remaining = Math.floor(remaining / base);
    }
    return stack;
}

/** Boards record six-digit colors, which is how Auto-paint writes the layers it compares them to. */
const recordedColor = (filament: Pick<Filament, 'color'>) =>
    expandShortHex(filament.color).toLowerCase();

function stackLayers(
    filaments: readonly Filament[],
    backingIndex: number,
    foundationLayerThicknesses: readonly number[],
    stack: readonly number[],
    layerHeight: number
): AppearanceAnchorLayer[] {
    const backing = filaments[backingIndex];
    return [
        ...foundationLayerThicknesses.map((thickness) => ({
            filamentId: backing.id,
            filamentColor: recordedColor(backing),
            thickness,
        })),
        ...stack.map((filamentIndex) => ({
            filamentId: filaments[filamentIndex].id,
            filamentColor: recordedColor(filaments[filamentIndex]),
            thickness: roundHeight(layerHeight),
        })),
    ];
}

function predictStackColor(
    filaments: readonly Filament[],
    backingIndex: number,
    stack: readonly number[],
    layerHeight: number
): CanonicalSrgbColor {
    let current = hexToRgb(filaments[backingIndex].color);
    let runStart = current;
    let runIndex = -1;
    let substrateIndex = backingIndex;
    let runThickness = 0;
    for (const filamentIndex of stack) {
        if (filamentIndex !== runIndex) {
            runStart = current;
            substrateIndex = runIndex >= 0 ? runIndex : backingIndex;
            runIndex = filamentIndex;
            runThickness = 0;
        }
        runThickness += layerHeight;
        const filament = filaments[filamentIndex];
        current = blendColors(
            runStart,
            hexToRgb(filament.color),
            channelHdsForSubstrate(filament, filaments[substrateIndex].color),
            runThickness
        );
    }
    return canonicalColor(current);
}

interface Candidate {
    combinationIndex: number;
    stack: number[];
    predictedColor: CanonicalSrgbColor;
    lab: ReturnType<typeof rgbToLab>;
}

const squaredLabDistance = deltaE76Squared;

function selectHdGamutCandidates(
    candidates: Candidate[],
    pureCombinationIndices: readonly number[],
    maximumSamples: number
): Candidate[] {
    if (candidates.length <= maximumSamples) return candidates;
    const selectedIndices: number[] = [];
    const selectedSet = new Set<number>();
    const add = (candidateIndex: number) => {
        if (
            candidateIndex >= 0 &&
            candidateIndex < candidates.length &&
            !selectedSet.has(candidateIndex) &&
            selectedIndices.length < maximumSamples
        ) {
            selectedSet.add(candidateIndex);
            selectedIndices.push(candidateIndex);
        }
    };

    // Every pure filament recipe is retained, even when the rest of the board
    // is selected for HD-predicted gamut coverage.
    for (const combinationIndex of pureCombinationIndices) {
        add(candidates.findIndex((candidate) => candidate.combinationIndex === combinationIndex));
    }

    const minimumDistances = new Float64Array(candidates.length);
    minimumDistances.fill(Infinity);
    const updateDistances = (selectedIndex: number) => {
        const selected = candidates[selectedIndex];
        for (let index = 0; index < candidates.length; index++) {
            if (selectedSet.has(index)) {
                minimumDistances[index] = -1;
                continue;
            }
            minimumDistances[index] = Math.min(
                minimumDistances[index],
                squaredLabDistance(candidates[index].lab, selected.lab)
            );
        }
    };
    for (const selectedIndex of selectedIndices) updateDistances(selectedIndex);

    while (selectedIndices.length < maximumSamples) {
        let bestIndex = -1;
        let bestDistance = -1;
        for (let index = 0; index < candidates.length; index++) {
            const distance = minimumDistances[index];
            if (distance > bestDistance + 1e-12) {
                bestDistance = distance;
                bestIndex = index;
            }
        }
        if (bestIndex < 0) break;
        add(bestIndex);
        updateDistances(bestIndex);
    }

    return selectedIndices
        .map((index) => candidates[index])
        .sort((left, right) => left.combinationIndex - right.combinationIndex);
}

function pureCombinationIndices(filamentCount: number, stackLayerCount: number): number[] {
    return Array.from({ length: filamentCount }, (_, filamentIndex) => {
        let combinationIndex = 0;
        for (let layer = 0; layer < stackLayerCount; layer++) {
            combinationIndex = combinationIndex * filamentCount + filamentIndex;
        }
        return combinationIndex;
    });
}

function candidatePoolCombinationIndices(
    totalCombinationCount: number,
    maximumSamples: number,
    pureIndices: readonly number[]
): number[] {
    if (totalCombinationCount <= maximumSamples) {
        return Array.from({ length: totalCombinationCount }, (_, index) => index);
    }
    const poolSize = Math.min(
        totalCombinationCount,
        Math.max(MIN_HD_GAMUT_POOL_SIZE, maximumSamples * HD_GAMUT_POOL_MULTIPLIER)
    );
    const indices = new Set<number>(pureIndices);
    if (poolSize === 1) indices.add(0);
    else {
        for (let slot = 0; slot < poolSize; slot++) {
            indices.add(Math.round((slot * (totalCombinationCount - 1)) / (poolSize - 1)));
        }
    }
    return [...indices].sort((left, right) => left - right);
}

export function buildStackMatrixCalibration(
    inputFilaments: readonly Filament[],
    options: StackMatrixBuildOptions,
    timestamp = new Date().toISOString()
): StackMatrixCalibrationV1 {
    const filaments = inputFilaments.slice(0, MAX_MATRIX_FILAMENTS);
    if (filaments.length < 2) throw new MessageError('messages:matrix.filamentsRequired');
    const backingIndex = filaments.findIndex(
        (filament) => filament.id === options.backingFilamentId
    );
    if (backingIndex < 0) throw new MessageError('messages:matrix.backingMissing');
    if (options.maximumRecipeThickness !== undefined) {
        return buildAdaptiveStackMatrixCalibration(
            filaments,
            inputFilaments,
            backingIndex,
            options,
            timestamp
        );
    }
    const stackLayerCount = Math.max(2, Math.min(6, Math.round(options.stackLayerCount ?? 3)));
    const maximumSamples = Math.max(
        filaments.length,
        Math.min(MAX_STACK_MATRIX_SAMPLES, Math.round(options.maximumSamples))
    );
    const totalCombinationCount = filaments.length ** stackLayerCount;
    if (totalCombinationCount > 10_000_000) {
        throw new MessageError('messages:matrix.tooManyCombinations');
    }

    const pureIndices = pureCombinationIndices(filaments.length, stackLayerCount);
    const poolIndices = candidatePoolCombinationIndices(
        totalCombinationCount,
        maximumSamples,
        pureIndices
    );
    const candidates: Candidate[] = [];
    for (const combinationIndex of poolIndices) {
        const stack = decodeCombination(combinationIndex, filaments.length, stackLayerCount);
        const predictedColor = predictStackColor(
            filaments,
            backingIndex,
            stack,
            options.layerHeight
        );
        candidates.push({
            combinationIndex,
            stack,
            predictedColor,
            lab: rgbToLab([predictedColor.rgb[0], predictedColor.rgb[1], predictedColor.rgb[2]]),
        });
    }
    const selected = selectHdGamutCandidates(candidates, pureIndices, maximumSamples);
    const columns = Math.ceil(Math.sqrt(selected.length));
    const rows = Math.ceil(selected.length / columns);
    const foundationLayerThicknesses = matrixFoundationLayerThicknesses(
        options.layerHeight,
        options.firstLayerHeight
    );
    const printableFirst = printableFirstLayerHeight(options.layerHeight, options.firstLayerHeight);
    const samples = selected.map((candidate, index) => {
        const layers = stackLayers(
            filaments,
            backingIndex,
            foundationLayerThicknesses,
            candidate.stack,
            options.layerHeight
        );
        return {
            index,
            row: Math.floor(index / columns),
            column: index % columns,
            stack: candidate.stack,
            canonicalStackKey: fingerprintJson('stack-v1', layers),
            predictedColor: candidate.predictedColor,
        };
    });
    const pureStack = (filamentIndex: number) =>
        Array.from({ length: stackLayerCount }, () => filamentIndex);
    const markerIndices = [
        backingIndex,
        0,
        Math.floor((filaments.length - 1) / 2),
        filaments.length - 1,
    ];

    return {
        schemaVersion: 1,
        id: `stack-matrix-${randomUuid()}`,
        status: 'planned',
        process: {
            filamentProfileFingerprint:
                options.ownerProfileFingerprint ?? fingerprintAppearanceFilaments(inputFilaments),
            layerHeight: roundHeight(options.layerHeight),
            firstLayerHeight: roundHeight(printableFirst),
            unknownFields: [],
        },
        filaments: filaments.map((filament) => ({
            id: filament.id,
            color: recordedColor(filament),
            name: filament.name || filament.brand || expandShortHex(filament.color),
        })),
        backingFilamentIndex: backingIndex,
        foundationLayerThicknesses,
        stackLayerCount,
        grid: {
            rows,
            columns,
            patchSize: STACK_MATRIX_PATCH_SIZE_MM,
            gap: STACK_MATRIX_GAP_MM,
        },
        totalCombinationCount,
        selection: selected.length === totalCombinationCount ? 'exhaustive' : 'hd-gamut',
        samples,
        cornerStacks: markerIndices.map(pureStack),
        createdAt: timestamp,
    };
}

function buildAdaptiveStackMatrixCalibration(
    filaments: readonly Filament[],
    ownerFilaments: readonly Filament[],
    backingIndex: number,
    options: StackMatrixBuildOptions,
    timestamp: string
): StackMatrixCalibrationV1 {
    const maximumRecipeThickness = options.maximumRecipeThickness!;
    if (
        !Number.isFinite(options.layerHeight) ||
        options.layerHeight < 0.001 ||
        options.layerHeight > 10 ||
        !Number.isFinite(options.firstLayerHeight) ||
        options.firstLayerHeight < 0 ||
        options.firstLayerHeight > 10
    ) {
        throw new MessageError('messages:matrix.invalidHeights');
    }
    const layerHeight = roundHeight(options.layerHeight);
    const stackLayerCount = Math.floor((maximumRecipeThickness + 1e-9) / layerHeight);
    if (
        !Number.isFinite(maximumRecipeThickness) ||
        stackLayerCount < 1 ||
        stackLayerCount > MAX_STACK_MATRIX_RECIPE_LAYERS ||
        maximumRecipeThickness > MAX_STACK_MATRIX_RECIPE_LAYERS * layerHeight + 1e-9
    ) {
        throw new MessageError('messages:matrix.invalidThickness', {
            layers: MAX_STACK_MATRIX_RECIPE_LAYERS,
        });
    }
    if (!Number.isFinite(options.maximumSamples) || options.maximumSamples < 1) {
        throw new MessageError('messages:matrix.invalidPatchCount');
    }
    if (
        options.maximumSwapCycles !== undefined &&
        (!Number.isSafeInteger(options.maximumSwapCycles) || options.maximumSwapCycles < 0)
    ) {
        throw new MessageError('messages:matrix.invalidBudget');
    }
    const maximumSamples = Math.max(
        filaments.length,
        Math.min(MAX_STACK_MATRIX_SAMPLES, Math.round(options.maximumSamples))
    );
    const firstLayerHeight = roundHeight(
        printableFirstLayerHeight(layerHeight, options.firstLayerHeight)
    );
    const foundationLayerThicknesses = matrixFoundationLayerThicknesses(
        layerHeight,
        firstLayerHeight
    );
    const filamentProfileFingerprint =
        options.ownerProfileFingerprint ?? fingerprintAppearanceFilaments(ownerFilaments);
    const planned = planAdaptiveStackMatrix({
        filaments,
        backingIndex,
        layerCount: stackLayerCount,
        layerHeight,
        firstLayerHeight,
        foundationLayerThicknesses,
        ownerProfileFingerprint: filamentProfileFingerprint,
        maximumSamples,
        maximumSwapCycles: options.maximumSwapCycles,
        previousMatrices: options.previousMatrices,
        predictColor: (stack) => predictStackColor(filaments, backingIndex, stack, layerHeight),
    });
    const columns = Math.ceil(Math.sqrt(planned.candidates.length));
    const rows = Math.ceil(planned.candidates.length / columns);
    let totalCombinationCount = 1;
    let totalCombinationCountCapped = false;
    // Padding aliases recipes with leading backing. Count unique full-depth
    // physical stacks, not the same stack repeatedly at different recipe depths.
    for (let layer = 0; layer < stackLayerCount; layer++) {
        if (totalCombinationCount > Number.MAX_SAFE_INTEGER / filaments.length) {
            totalCombinationCount = Number.MAX_SAFE_INTEGER;
            totalCombinationCountCapped = true;
            break;
        }
        totalCombinationCount *= filaments.length;
    }
    return {
        schemaVersion: 2,
        id: `stack-matrix-${randomUuid()}`,
        status: 'planned',
        process: { filamentProfileFingerprint, layerHeight, firstLayerHeight, unknownFields: [] },
        filaments: filaments.map((filament) => ({
            id: filament.id,
            color: recordedColor(filament),
            name: filament.name || filament.brand || expandShortHex(filament.color),
        })),
        backingFilamentIndex: backingIndex,
        foundationLayerThicknesses,
        stackLayerCount,
        grid: { rows, columns, patchSize: STACK_MATRIX_PATCH_SIZE_MM, gap: STACK_MATRIX_GAP_MM },
        totalCombinationCount,
        selection: 'adaptive-gamut',
        samples: planned.candidates.map((candidate, index) => ({
            ...candidate,
            index,
            row: Math.floor(index / columns),
            column: index % columns,
            canonicalStackKey: fingerprintJson(
                'stack-v1',
                stackLayers(
                    filaments,
                    backingIndex,
                    foundationLayerThicknesses,
                    candidate.stack,
                    layerHeight
                )
            ),
        })),
        cornerStacks: planned.cornerStacks,
        planning: {
            maximumRecipeThickness,
            candidateCount: planned.candidateCount,
            compatibleHistoryCount: planned.compatibleHistoryCount,
            measuredRecipeCount: planned.measuredRecipeCount,
            referenceSampleCount: planned.referenceSampleCount,
            unmeasuredSampleCount: planned.unmeasuredSampleCount,
            ...(options.maximumSwapCycles !== undefined
                ? { maximumSwapCycles: options.maximumSwapCycles }
                : {}),
            estimatedSwapCycles: planned.estimatedSwapCycles,
            ...(totalCombinationCountCapped ? { totalCombinationCountCapped: true } : {}),
        },
        createdAt: timestamp,
    };
}

export function markStackMatrixExported(
    record: StackMatrixCalibrationV1,
    timestamp = new Date().toISOString()
): StackMatrixCalibrationV1 {
    return { ...record, exportedAt: timestamp };
}

export function completeStackMatrixCalibration(
    record: StackMatrixCalibrationV1,
    measuredColors: readonly Rgb[],
    photoName: string,
    referenceCorrection: boolean,
    timestamp = new Date().toISOString(),
    evidence?: StackMatrixCompletionEvidence
): StackMatrixCalibrationV1 {
    if (measuredColors.length !== record.samples.length) {
        throw new MessageError('messages:matrix.photoMismatch');
    }
    return {
        ...record,
        status: 'complete',
        samples: record.samples.map((sample, index) => ({
            ...sample,
            measuredColor: canonicalColor(measuredColors[index]),
        })),
        completedAt: timestamp,
        photoName: photoName.slice(0, 256) || 'matrix-photo',
        referenceCorrection,
        ...(evidence
            ? {
                  alignmentConfidence: Math.max(0, Math.min(1, evidence.alignmentConfidence)),
                  alignmentMethod: evidence.alignmentMethod,
                  alignmentVerified: evidence.alignmentVerified,
              }
            : {}),
    };
}

function trimmedRgb(channels: number[][]): Rgb {
    return channels.map((values) => {
        if (values.length === 0) return 0;
        values.sort((left, right) => left - right);
        const trim = Math.floor(values.length * 0.1);
        const kept = values.slice(trim, Math.max(trim + 1, values.length - trim));
        return Math.round(kept.reduce((sum, value) => sum + value, 0) / kept.length);
    }) as Rgb;
}

function sampleProjectedCell(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    project: (u: number, v: number) => MatrixPhotoPoint,
    centerU: number,
    centerV: number,
    pitchU: number,
    pitchV: number
): Rgb {
    const channels: number[][] = [[], [], []];
    const sampleGridSize = 9;
    const insetHalfSize = 0.16;
    for (let sampleY = 0; sampleY < sampleGridSize; sampleY++) {
        const offsetV = (sampleY / (sampleGridSize - 1) - 0.5) * 2 * insetHalfSize * pitchV;
        for (let sampleX = 0; sampleX < sampleGridSize; sampleX++) {
            const offsetU = (sampleX / (sampleGridSize - 1) - 0.5) * 2 * insetHalfSize * pitchU;
            const point = project(centerU + offsetU, centerV + offsetV);
            const x = Math.round(point.x);
            const y = Math.round(point.y);
            if (x < 0 || x >= width || y < 0 || y >= height) continue;
            const offset = (y * width + x) * 4;
            if (pixels[offset + 3] < 128) continue;
            channels[0].push(pixels[offset]);
            channels[1].push(pixels[offset + 1]);
            channels[2].push(pixels[offset + 2]);
        }
    }
    return trimmedRgb(channels);
}

function stackEquals(left: readonly number[], right: readonly number[]): boolean {
    return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function sampleStackMatrixPhoto(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    corners: readonly MatrixPhotoPoint[],
    record: StackMatrixCalibrationV1,
    referenceCorrection: boolean
): Rgb[] {
    if (pixels.length !== width * height * 4) {
        throw new MessageError('messages:matrix.invalidPhoto');
    }
    const project = createProjectiveMapper(corners);
    const pitchU = 1 / (record.grid.columns + 1);
    const pitchV = 1 / (record.grid.rows + 1);
    const measured = record.samples.map((sample) =>
        sampleProjectedCell(
            pixels,
            width,
            height,
            project,
            (sample.column + 1) * pitchU,
            (sample.row + 1) * pitchV,
            pitchU,
            pitchV
        )
    );
    if (!referenceCorrection) return measured;

    const measuredCorners = [
        sampleProjectedCell(pixels, width, height, project, 0, 0, pitchU, pitchV),
        sampleProjectedCell(pixels, width, height, project, 1, 0, pitchU, pitchV),
        sampleProjectedCell(pixels, width, height, project, 1, 1, pitchU, pitchV),
        sampleProjectedCell(pixels, width, height, project, 0, 1, pitchU, pitchV),
    ];
    const expectedCorners = record.cornerStacks.map((stack) => {
        const sample = record.samples.find((candidate) => stackEquals(candidate.stack, stack));
        return sample?.predictedColor.rgb ?? ([128, 128, 128] as const);
    });
    const gains = [0, 1, 2].map((channel) => {
        const measuredTotal = measuredCorners.reduce((sum, color) => sum + color[channel], 0);
        const expectedTotal = expectedCorners.reduce((sum, color) => sum + color[channel], 0);
        return Math.max(0.5, Math.min(2, expectedTotal / Math.max(1, measuredTotal)));
    });
    return measured.map(
        (rgb) =>
            rgb.map((channel, index) =>
                Math.round(Math.max(0, Math.min(255, channel * gains[index])))
            ) as Rgb
    );
}

/** Size of a new board with `samples` data cells and its marker border, before it is planned. */
export function plannedStackMatrixSize(samples: number): { width: number; height: number } {
    const columns = Math.ceil(Math.sqrt(samples));
    return stackMatrixPhysicalSize({
        grid: {
            rows: Math.ceil(samples / Math.max(1, columns)),
            columns,
            patchSize: STACK_MATRIX_PATCH_SIZE_MM,
            gap: STACK_MATRIX_GAP_MM,
        },
    });
}

export function stackMatrixPhysicalSize(record: Pick<StackMatrixCalibrationV1, 'grid'>): {
    width: number;
    height: number;
} {
    const physicalColumns = record.grid.columns + 2;
    const physicalRows = record.grid.rows + 2;
    return {
        width: physicalColumns * record.grid.patchSize + (physicalColumns - 1) * record.grid.gap,
        height: physicalRows * record.grid.patchSize + (physicalRows - 1) * record.grid.gap,
    };
}
