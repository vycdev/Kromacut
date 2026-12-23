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
import {
    createProjectiveMapper,
    estimateStackMatrixMarkerCenters,
    type MatrixCornerEstimate,
    type MatrixPhotoPoint,
} from './stackMatrixPhotoAlignment.ts';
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

/** Longest filament name a board records. Reading a profile drops a board with a longer one. */
const MAX_RECORDED_NAME_LENGTH = 256;
/** Below this, a detected board outline is a guess the user has to check. */
const MIN_TRUSTED_ALIGNMENT_CONFIDENCE = 0.55;
/** How closely the four markers must match the plan (1 is exact) to confirm where they are. */
const MIN_MARKER_MATCH = 0.9;
/** The same for the whole board, whose recipes depend on hiding distances that are still guesses. */
const MIN_BOARD_MATCH = 0.8;
/** How much better the board must match as found than after any quarter turn. */
const MIN_UPRIGHT_MARGIN = 0.1;
/** How much better a corner moved by half a cell may match before the found one is in doubt. */
const MOVED_CORNER_TOLERANCE = 0.003;
/** Cells compared per tried placement; more would only make a large board slower to check. */
const MAX_CONFIRMING_CELLS = 128;
const GOLDEN_RATIO = 0.618033988749895;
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

function recordedName(filament: Filament): string {
    const name = filament.name || filament.brand || expandShortHex(filament.color);
    return name.slice(0, MAX_RECORDED_NAME_LENGTH);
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
            name: recordedName(filament),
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
            name: recordedName(filament),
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
    // A cell without one readable pixel has no color; it must not be recorded as black.
    if (channels[0].length === 0) throw new MessageError('messages:matrix.invalidPhoto');
    return trimmedRgb(channels);
}

function stackEquals(left: readonly number[], right: readonly number[]): boolean {
    return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** The color a printed corner marker should have, clockwise from the top left. */
export function stackMatrixMarkerColor(
    record: Pick<StackMatrixCalibrationV1, 'cornerStacks' | 'samples' | 'filaments'>,
    cornerIndex: number
): CanonicalSrgbColor {
    const stack = record.cornerStacks[cornerIndex] ?? [];
    const sample = record.samples.find((candidate) => stackEquals(candidate.stack, stack));
    if (sample) return sample.predictedColor;
    const visibleFilament = record.filaments[stack.at(-1) ?? -1];
    return canonicalColor(hexToRgb(visibleFilament?.color ?? '#808080'));
}

/** Where the markers sit on the unit square between them, clockwise from the top left. */
const MARKER_CENTERS = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
];

function sampleMarkers(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    corners: readonly MatrixPhotoPoint[],
    grid: StackMatrixCalibrationV1['grid']
): Rgb[] {
    const project = createProjectiveMapper(corners);
    const pitchU = 1 / (grid.columns + 1);
    const pitchV = 1 / (grid.rows + 1);
    return MARKER_CENTERS.map(([u, v]) =>
        sampleProjectedCell(pixels, width, height, project, u, v, pitchU, pitchV)
    );
}

/** Correlation of two color lists after removing each channel's mean, so a color cast cancels out. */
function colorMatch(measured: readonly Rgb[], expected: readonly CanonicalSrgbColor['rgb'][]) {
    let product = 0;
    let measuredEnergy = 0;
    let expectedEnergy = 0;
    for (const channel of [0, 1, 2]) {
        const mean = (colors: readonly (readonly number[])[]) =>
            colors.reduce((sum, color) => sum + color[channel], 0) / colors.length;
        const measuredMean = mean(measured);
        const expectedMean = mean(expected);
        measured.forEach((color, index) => {
            const left = color[channel] - measuredMean;
            const right = expected[index][channel] - expectedMean;
            product += left * right;
            measuredEnergy += left * left;
            expectedEnergy += right * right;
        });
    }
    return product / (Math.sqrt(measuredEnergy * expectedEnergy) || 1);
}

/**
 * True when the photo itself shows that `corners` are the markers in the right order. The outline
 * alone cannot tell: a square board looks the same from every side, and a border that blends into
 * the table pulls a corner inward. So the board has to match its plan where it was found, and no
 * other placement may match better.
 */
function boardConfirmsCorners(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    corners: readonly MatrixPhotoPoint[],
    record: StackMatrixCalibrationV1
): boolean {
    // Recipes are sorted, so every nth cell could leave out a filament. Steps of the golden ratio
    // spread the compared cells evenly without repeating a pattern.
    const share = MAX_CONFIRMING_CELLS / record.samples.length;
    const samples = record.samples.filter((_, index) => (index * GOLDEN_RATIO) % 1 < share);
    const markers = record.cornerStacks.map(
        (_, index) => stackMatrixMarkerColor(record, index).rgb
    );
    const board = [...markers, ...samples.map((sample) => sample.predictedColor.rgb)];
    const match = (placement: readonly MatrixPhotoPoint[]) => {
        try {
            const markerColors = sampleMarkers(pixels, width, height, placement, record.grid);
            const cellColors = sampleStackMatrixPhoto(
                pixels,
                width,
                height,
                placement,
                { ...record, samples },
                false
            );
            return colorMatch([...markerColors, ...cellColors], board);
        } catch {
            return -1; // Part of this placement lies outside the photo or cannot be read.
        }
    };

    const found = match(corners);
    if (found < MIN_BOARD_MATCH) return false;
    const foundMarkers = sampleMarkers(pixels, width, height, corners, record.grid);
    if (colorMatch(foundMarkers, markers) < MIN_MARKER_MATCH) return false;
    const turned = (placement: readonly MatrixPhotoPoint[], turns: number) =>
        placement.map((_, index) => placement[(index + turns) % placement.length]);
    if ([1, 2, 3].some((turns) => found < match(turned(corners, turns)) + MIN_UPRIGHT_MARGIN)) {
        return false;
    }
    const mirrored = [...corners].reverse();
    if ([0, 1, 2, 3].some((turns) => found < match(turned(mirrored, turns)))) return false;
    const project = createProjectiveMapper(corners);
    const steps = [-0.5, 0, 0.5];
    return MARKER_CENTERS.every(([u, v], corner) =>
        steps.every((right) =>
            steps.every((down) => {
                if (right === 0 && down === 0) return true;
                const moved = [...corners];
                moved[corner] = project(
                    u + right / (record.grid.columns + 1),
                    v + down / (record.grid.rows + 1)
                );
                return found >= match(moved) - MOVED_CORNER_TOLERANCE;
            })
        )
    );
}

export interface StackMatrixPhotoAlignment extends MatrixCornerEstimate {
    /** The detected corners cannot be trusted alone; the user has to confirm them. */
    needsReview: boolean;
}

/** Finds the board in a photo and decides whether its corners may be used without a check. */
export function detectStackMatrixAlignment(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    record: StackMatrixCalibrationV1
): StackMatrixPhotoAlignment {
    const { rows, columns } = record.grid;
    const estimate = estimateStackMatrixMarkerCenters(pixels, width, height, rows, columns);
    const trusted =
        estimate.method === 'detected' &&
        estimate.confidence >= MIN_TRUSTED_ALIGNMENT_CONFIDENCE &&
        !estimate.clipped;
    if (!trusted) return { ...estimate, needsReview: true };
    return {
        ...estimate,
        needsReview: !boardConfirmsCorners(pixels, width, height, estimate.corners, record),
    };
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

    const measuredCorners = sampleMarkers(pixels, width, height, corners, record.grid);
    const expectedCorners = record.cornerStacks.map(
        (_, index) => stackMatrixMarkerColor(record, index).rgb
    );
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
