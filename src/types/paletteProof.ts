/** Palette Proof layout types, shared by `src/lib/paletteProof.ts` and the appearance profile. */
import type { CanonicalSrgbColor, TargetSampleContext } from './appearance';

export type PaletteProofGapMm = 0 | 1;

export type PaletteProofTargetColorMode = 'original' | 'fitted';

export type PaletteProofCandidateRole =
    | 'incumbent'
    | 'previous-best'
    | 'lower-neighbor'
    | 'upper-neighbor'
    | 'unseen-neighbor'
    | 'unseen-alternative'
    | 'base-alternative'
    | 'spread'
    | 'uncertain'
    | 'discriminator'
    | 'fallback';

export interface PaletteProofCell {
    id: string;
    row: number;
    column: number;
    targetMappingId: string;
    candidateRole: PaletteProofCandidateRole;
    replacesRole?: 'lower-neighbor' | 'upper-neighbor';
    physicalPatchId: string;
    canonicalStackKey: string;
    prefixIndex: number;
}

export interface PaletteProofColumn {
    id: string;
    column: number;
    targetMappingId: string;
    targetColor: CanonicalSrgbColor;
    targetLab: readonly [number, number, number];
    usageWeight: number;
    sampleContext: TargetSampleContext;
    cellIds: readonly string[];
}

export interface PaletteProofPhysicalPatch {
    id: string;
    canonicalStackKey: string;
    prefixIndex: number;
    placement:
        | { kind: 'matrix-cell'; row: number; column: number }
        | { kind: 'foundation-reference'; edge: 'bottom' };
}

export interface PaletteProofSpec {
    schemaVersion: 1;
    id: string;
    snapshotFingerprint: string;
    targetColorMode?: PaletteProofTargetColorMode;
    targetSetMappingIds?: readonly string[];
    comparisonEnabled: boolean;
    layout: {
        kind: 'target-column-matrix';
        matrixOrientation?: 'target-columns' | 'target-rows';
        patchSizeMm: 8;
        gapMm: PaletteProofGapMm;
        marginMm: 2;
        notchSizeMm: 2;
        cornerRadiusMm: 1.2;
        rowCount: number;
        columnCount: number;
        widthMm: number;
        heightMm: number;
        reinforcementLayers?: number;
        reinforcementClearanceMm?: number;
        foundationPrefixKey: string | null;
        orientationMarker: 'top-left-notch';
    };
    targetPalette: readonly CanonicalSrgbColor[];
    columns: readonly PaletteProofColumn[];
    cells: readonly PaletteProofCell[];
    physicalPatches: readonly PaletteProofPhysicalPatch[];
}
