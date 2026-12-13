import type {
    AppearanceEffectiveOpticsModelV1,
    AppearanceEmpiricalLutV1,
    AppearanceExactAnchorV1,
    AppearanceLocalEvidenceV1,
    AppearanceRankModelV1,
    AppearanceEffectiveFilamentOpticsV1,
} from '../../src/types/appearance.ts';
import type { FrontlitCalibration } from '../../src/lib/calibration.ts';
import type { Filament } from '../../src/types/index.ts';
import { createIdentityAppearanceRankModel } from '../../src/lib/appearanceModel.ts';

export function makeFrontlitCalibration(
    td: [number, number, number],
    overrides: Partial<FrontlitCalibration> = {}
): FrontlitCalibration {
    return {
        opacityLayers: 6,
        layerHeight: 0.1,
        firstLayerHeight: 0.2,
        td,
        tdSingleValue: td[1],
        jnd: 2,
        baseColor: '#000000',
        confidence: 1,
        basis: 'frontlit',
        calibrationDate: '2026-01-01T00:00:00.000Z',
        ...overrides,
    };
}

export function makeAppliedAppearanceRankModel(
    overrides: Partial<AppearanceRankModelV1> = {}
): AppearanceRankModelV1 {
    return {
        ...createIdentityAppearanceRankModel(),
        applied: true,
        gateReason: 'applied',
        deltaL: 2,
        confidence: 0.8,
        observationCount: 20,
        trainingObservationCount: 16,
        trainingDistinctStackCount: 8,
        distinctStackCount: 10,
        heldOutCount: 4,
        heldOutDistinctStackCount: 4,
        baselineAgreement: 0.5,
        fittedAgreement: 0.8,
        ...overrides,
    };
}

export function makeEffectiveFilamentOptics(
    filamentId: string,
    priorHd: number | readonly [number, number, number],
    effectiveHdChannels: readonly [number, number, number],
    priorOpaqueColor: readonly [number, number, number],
    effectiveOpaqueColor: readonly [number, number, number],
    transmissionExponent = 1,
    sampleCount = 64
): AppearanceEffectiveFilamentOpticsV1 {
    const priorHdChannels: readonly [number, number, number] =
        typeof priorHd === 'number' ? [priorHd, priorHd, priorHd] : priorHd;
    return {
        filamentId,
        priorHdChannels,
        effectiveHdChannels,
        priorOpaqueColor,
        effectiveOpaqueColor,
        transmissionExponent,
        sampleCount,
    };
}

export function makeEffectiveOpticsModel(
    overrides: Partial<AppearanceEffectiveOpticsModelV1> &
        Pick<AppearanceEffectiveOpticsModelV1, 'fingerprint' | 'filaments'>
): AppearanceEffectiveOpticsModelV1 {
    return {
        schemaVersion: 1,
        modelVersion: 'matrix-effective-optics-v3',
        applied: true,
        gateReason: 'applied',
        matrixCount: 1,
        sampleCount: 64,
        baselineMeanDeltaE: 14,
        fittedMeanDeltaE: 4,
        crossValidationMeanDeltaE: 5,
        crossValidationP90DeltaE: 8,
        crossValidationSampleCount: 64,
        confidence: 0.9,
        substrateInteractions: [],
        ...overrides,
    };
}

export function makeLocalEvidence(
    overrides: Partial<AppearanceLocalEvidenceV1> &
        Pick<
            AppearanceLocalEvidenceV1,
            'id' | 'sourceStackKey' | 'baseLab' | 'targetLab' | 'suffixLayers'
        >
): AppearanceLocalEvidenceV1 {
    return {
        proofIds: [`proof-${overrides.id}`],
        judgmentIds: [`judgment-${overrides.id}`],
        observedAt: '2026-08-16T12:00:00.000Z',
        winnerCount: 1,
        loserCount: 0,
        noneCount: 0,
        tieWinnerCount: 0,
        supportWeight: 0.8,
        rejectionWeight: 0,
        preference: -0.44,
        confidence: 0.8,
        correctionStrength: 0,
        ...overrides,
    };
}

export function makeExactAnchor(
    overrides: Partial<AppearanceExactAnchorV1> &
        Pick<AppearanceExactAnchorV1, 'id' | 'source' | 'targetLab' | 'suffixLayers'>
): AppearanceExactAnchorV1 {
    return {
        proofId: `proof-${overrides.id}`,
        sourceStackKey: `stack-${overrides.id}`,
        maxSubstrateTransmission: 0,
        ...overrides,
    };
}

export function makeEmpiricalLut(
    overrides: Partial<AppearanceEmpiricalLutV1> &
        Pick<
            AppearanceEmpiricalLutV1,
            | 'id'
            | 'sourceMatrixId'
            | 'layerHeight'
            | 'stackLayerCount'
            | 'backingFilamentId'
            | 'foundationLayers'
            | 'filamentIds'
            | 'samples'
        >
): AppearanceEmpiricalLutV1 {
    return {
        observedAt: '2026-08-14T12:00:00.000Z',
        alignmentWeight: 1,
        coverageWeight: 1,
        recencyWeight: 1,
        agreementWeight: 1,
        matrixWeight: 1,
        coverageRadius: 10,
        ...overrides,
    };
}

export function makeGrayGradientSwatches(
    n: number,
    count = 1
): Array<{ hex: string; count: number }> {
    return Array.from({ length: n }, (_, i) => {
        const v = Math.round((i / (n - 1)) * 255);
        const h = v.toString(16).padStart(2, '0');
        return { hex: `#${h}${h}${h}`, count };
    });
}

export function makeFilament(id: string, color: string, td: number, name?: string): Filament {
    return { id, color, td, name };
}
