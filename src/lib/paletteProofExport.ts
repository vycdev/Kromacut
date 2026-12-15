import type { FinalPrintableStackSnapshot } from '../types/appearance';
import { translateRuntimeMessage } from './runtimeMessages.ts';
import { translate } from './i18n.ts';
import { exportObjectTo3MFBlob, type Export3MFOptions } from './export3mf.ts';
import { buildPaletteProofGeometry, disposePaletteProofGeometry } from './paletteProofGeometry.ts';
import type { PaletteProofSpec } from './paletteProof';
import { validatePaletteProofSpec } from './paletteProof.ts';
import {
    headPauseLayers,
    planSequentialStackHeads,
    sequentialLayerHead,
    type HeadLoadPlan,
} from './calibrationHeadPlan.ts';

export interface PaletteProofExportOptions {
    /** Multi-head printer head count, when Multi-head mode is on. */
    heads?: number;
    onProgress?: (progress: number) => void;
    onZipProgress?: (progress: { percent: number; currentFile?: string | null }) => void;
}

export interface PaletteProofManifest {
    schemaVersion: 1;
    proof: PaletteProofSpec;
    finalStack: FinalPrintableStackSnapshot;
}

function assertValidProof(snapshot: FinalPrintableStackSnapshot, spec: PaletteProofSpec): void {
    const errors = validatePaletteProofSpec(snapshot, spec);
    if (errors.length > 0) {
        throw new Error(`Invalid Palette Proof specification: ${errors.join('; ')}`);
    }
}

export function buildPaletteProofManifest(
    snapshot: FinalPrintableStackSnapshot,
    spec: PaletteProofSpec
): PaletteProofManifest {
    assertValidProof(snapshot, spec);
    return {
        schemaVersion: 1,
        proof: spec,
        finalStack: snapshot,
    };
}

/** Filament id of every printed proof layer, bottom first. */
function proofLayerFilamentIds(
    snapshot: FinalPrintableStackSnapshot,
    spec: PaletteProofSpec
): string[] {
    const maxPrefixIndex = Math.max(...spec.cells.map((cell) => cell.prefixIndex));
    return snapshot.layers.slice(0, maxPrefixIndex + 1).map((layer) => layer.filamentId);
}

/**
 * Head loads and reload pauses for printing a proof on a multi-head printer.
 * The proof prints one filament per layer, so heads only need reloading when a
 * layer needs a filament that no head holds.
 */
export function paletteProofHeadPlan(
    snapshot: FinalPrintableStackSnapshot,
    spec: PaletteProofSpec,
    heads: number
): HeadLoadPlan {
    assertValidProof(snapshot, spec);
    return planSequentialStackHeads(proofLayerFilamentIds(snapshot, spec), heads);
}

export function buildPaletteProofPrintInstructions(
    snapshot: FinalPrintableStackSnapshot,
    spec: PaletteProofSpec,
    heads?: number
): string {
    assertValidProof(snapshot, spec);
    const maxPrefixIndex = Math.max(...spec.cells.map((cell) => cell.prefixIndex));
    const usedLayers = snapshot.layers.slice(0, maxPrefixIndex + 1);
    const reinforcementLayers = spec.layout.reinforcementLayers ?? 0;
    const lines = [
        'Kromacut Palette Proof Print Instructions',
        '------------------------------------------',
        `Proof ID: ${spec.id}`,
        `Final stack: ${snapshot.fingerprint}`,
        `Target color source: ${
            spec.targetColorMode === 'fitted' ? 'Fitted / achievable' : 'Original image'
        }`,
        `Coupon size: ${spec.layout.widthMm.toFixed(1)} x ${spec.layout.heightMm.toFixed(1)} mm`,
        `Sample spacing: ${
            spec.layout.gapMm === 0
                ? 'touching (no gaps)'
                : `${spec.layout.gapMm.toFixed(1)} mm gaps`
        }`,
        `Corner radius: ${spec.layout.cornerRadiusMm.toFixed(1)} mm`,
        `Layer height: ${snapshot.settings.layerHeight.toFixed(3)} mm`,
        `First layer height: ${snapshot.settings.firstLayerHeight.toFixed(3)} mm`,
        `Printed layers: ${usedLayers.length}`,
        ...(reinforcementLayers > 0
            ? [`Reinforcement grid: ${reinforcementLayers} layer(s) above the first layer`]
            : []),
        '',
        'Slicer setup:',
        '- Keep the coupon face-up and at 100% scale.',
        '- Use 100% infill and one perimeter/wall.',
        '- Confirm every 3MF layer part is assigned to the matching physical filament.',
        '- The missing corner is the top-left marker in the Kromacut patch map.',
        '- The target color row is screen-only and is not printed.',
        ...(reinforcementLayers > 0
            ? [
                  '- Reinforcement occupies only margins and trenches; sample squares keep their exact stacks.',
              ]
            : [
                  '- Touching active cells are joined per layer; every sample keeps its exact stack height.',
              ]),
        '',
        'Physical sequence:',
    ];

    let previousFilamentId: string | undefined;
    let sequenceIndex = 1;
    for (const layer of usedLayers) {
        if (layer.filamentId === previousFilamentId) continue;
        if (previousFilamentId === undefined) {
            lines.push(
                `${sequenceIndex}. Start with ${layer.filamentColor} (${layer.filamentId}) at layer 1.`
            );
        } else {
            lines.push(
                `${sequenceIndex}. Change to ${layer.filamentColor} (${layer.filamentId}) before layer ${
                    layer.index + 1
                } at Z ${layer.startHeight.toFixed(3)} mm.`
            );
        }
        previousFilamentId = layer.filamentId;
        sequenceIndex++;
    }

    if (heads !== undefined) {
        const plan = paletteProofHeadPlan(snapshot, spec, heads);
        const colorOf = new Map(usedLayers.map((layer) => [layer.filamentId, layer.filamentColor]));
        const describe = (id: string) => (id ? `${colorOf.get(id) ?? id} (${id})` : 'empty');
        lines.push('');
        lines.push(`Head schedule (${heads} heads):`);
        plan.events.forEach((event, index) => {
            if (index === 0) {
                lines.push('Before printing, load:');
                event.loads.forEach((id, head) =>
                    lines.push(`- Head ${head + 1}: ${describe(id)}`)
                );
                return;
            }
            lines.push(`Pause before layer ${event.startLayer}, reload:`);
            const previous = plan.events[index - 1].loads;
            event.changed.forEach((changed, head) => {
                if (changed) {
                    lines.push(
                        `- Head ${head + 1}: ${describe(previous[head])} -> ${describe(event.loads[head])}`
                    );
                }
            });
        });
    }

    lines.push('');
    lines.push('Patch references:');
    for (const column of spec.columns) {
        lines.push(
            `Column ${column.column + 1}: target ${column.targetColor.hex.toUpperCase()} (${column.targetMappingId})`
        );
        for (const cellId of column.cellIds) {
            const cell = spec.cells.find((candidate) => candidate.id === cellId);
            if (!cell) continue;
            const location = translateRuntimeMessage(
                cell.physicalPatchId === 'foundation-reference'
                    ? 'foundation margin'
                    : `matrix cell ${cell.id}`
            );
            lines.push(
                `- ${cell.id}: ${location}, prefix ${cell.prefixIndex + 1}, ${translate(`calibration:proof.candidateRoles.${cell.candidateRole}`)}`
            );
        }
    }

    lines.push('');
    lines.push('View the printed top surface under the lighting used for normal evaluation.');
    return lines.map(translateRuntimeMessage).join('\n');
}

export async function exportPaletteProof3MF(
    snapshot: FinalPrintableStackSnapshot,
    spec: PaletteProofSpec,
    options: PaletteProofExportOptions = {}
): Promise<Blob> {
    const geometry = buildPaletteProofGeometry(snapshot, spec);
    const manifest = buildPaletteProofManifest(snapshot, spec);
    const heads = options.heads;
    const instructions = buildPaletteProofPrintInstructions(snapshot, spec, heads);

    // Multi-head: every layer part prints on its planned head, with an M600
    // pause wherever heads must be reloaded.
    let headOptions: Pick<Export3MFOptions, 'extruderCount' | 'swapLayers'> = {};
    if (heads !== undefined) {
        const layerIds = proofLayerFilamentIds(snapshot, spec);
        const plan = planSequentialStackHeads(layerIds, heads);
        geometry.object.traverse((child) => {
            const layerIndex = child.userData.paletteProofLayerIndex;
            if (typeof layerIndex !== 'number') return;
            child.userData.kromacutHeadIndex = sequentialLayerHead(plan, layerIds, layerIndex);
        });
        const colorOf = new Map(
            snapshot.layers.map((layer) => [layer.filamentId, layer.filamentColor])
        );
        headOptions = {
            extruderCount: heads,
            swapLayers: headPauseLayers(plan, (id) => colorOf.get(id)),
        };
    }

    try {
        return await exportObjectTo3MFBlob(geometry.object, {
            ...headOptions,
            layerHeight: snapshot.settings.layerHeight,
            firstLayerHeight: snapshot.settings.firstLayerHeight,
            onProgress: options.onProgress,
            onZipProgress: options.onZipProgress,
            metadataFiles: [
                {
                    name: 'palette-proof.json',
                    content: JSON.stringify(manifest, null, 2),
                    contentType: 'application/json',
                },
                {
                    name: 'palette-proof-instructions.txt',
                    content: instructions,
                    contentType: 'text/plain',
                },
            ],
        });
    } finally {
        disposePaletteProofGeometry(geometry.object);
    }
}
