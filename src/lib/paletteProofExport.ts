import type { FinalPrintableStackSnapshot } from '../types/appearance';
import { translate } from './i18n.ts';
import { messageList, type MessageTranslator } from './messageCode.ts';
import { exportObjectTo3MFBlob, type Export3MFOptions } from './export3mf.ts';
import { buildPaletteProofGeometry, disposePaletteProofGeometry } from './paletteProofGeometry.ts';
import type { PaletteProofSpec } from './paletteProof';
import { validatePaletteProofSpec } from './paletteProof.ts';
import { MessageError } from './messageError.ts';
import {
    headPauseLayers,
    planSequentialStackHeads,
    sequentialLayerHead,
    type HeadLoadPlan,
} from './calibrationHeadPlan.ts';

interface PaletteProofExportOptions {
    /** Multi-head printer head count, when Multi-head mode is on. */
    heads?: number;
    onProgress?: (progress: number) => void;
    onZipProgress?: (progress: { percent: number; currentFile?: string | null }) => void;
}

interface PaletteProofManifest {
    schemaVersion: 1;
    proof: PaletteProofSpec;
    finalStack: FinalPrintableStackSnapshot;
}

function assertValidProof(snapshot: FinalPrintableStackSnapshot, spec: PaletteProofSpec): void {
    const errors = validatePaletteProofSpec(snapshot, spec);
    if (errors.length > 0) {
        throw new MessageError('messages:proof.invalidSpecification', {
            details: messageList(errors, '; '),
        });
    }
}

function buildPaletteProofManifest(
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

/**
 * The proof's instruction file. `t` renders catalog keys; the default is the selected language,
 * so the exported text follows the app.
 */
export function buildPaletteProofPrintInstructions(
    snapshot: FinalPrintableStackSnapshot,
    spec: PaletteProofSpec,
    heads?: number,
    t: MessageTranslator = translate as unknown as MessageTranslator
): string {
    assertValidProof(snapshot, spec);
    const maxPrefixIndex = Math.max(...spec.cells.map((cell) => cell.prefixIndex));
    const usedLayers = snapshot.layers.slice(0, maxPrefixIndex + 1);
    const reinforcementLayers = spec.layout.reinforcementLayers ?? 0;
    const line = (key: string, values?: Record<string, string | number>) =>
        t(`messages:instructions.${key}`, values);
    const lines = [
        line('proofTitle'),
        '------------------------------------------',
        line('proofId', { id: spec.id }),
        line('finalStack', { fingerprint: snapshot.fingerprint }),
        line(spec.targetColorMode === 'fitted' ? 'targetFitted' : 'targetOriginal'),
        line('couponSize', {
            width: spec.layout.widthMm.toFixed(1),
            height: spec.layout.heightMm.toFixed(1),
        }),
        spec.layout.gapMm === 0
            ? line('spacingTouching')
            : line('spacingGaps', { gap: spec.layout.gapMm.toFixed(1) }),
        line('cornerRadius', { radius: spec.layout.cornerRadiusMm.toFixed(1) }),
        line('layerHeight', { height: snapshot.settings.layerHeight.toFixed(3) }),
        line('firstLayerHeight', { height: snapshot.settings.firstLayerHeight.toFixed(3) }),
        line('printedLayers', { count: usedLayers.length }),
        ...(reinforcementLayers > 0 ? [line('reinforcement', { count: reinforcementLayers })] : []),
        '',
        line('slicerSetup'),
        line('couponOrientation'),
        line('solidInfill'),
        line('confirmMaterials'),
        line('orientationMarker'),
        line('targetScreenOnly'),
        line(reinforcementLayers > 0 ? 'reinforcementMargins' : 'joinedCells'),
        '',
        line('physicalSequence'),
    ];

    let previousFilamentId: string | undefined;
    let sequenceIndex = 1;
    for (const layer of usedLayers) {
        if (layer.filamentId === previousFilamentId) continue;
        if (previousFilamentId === undefined) {
            lines.push(
                line('proofStart', {
                    step: sequenceIndex,
                    color: layer.filamentColor,
                    id: layer.filamentId,
                })
            );
        } else {
            lines.push(
                line('proofSwap', {
                    step: sequenceIndex,
                    color: layer.filamentColor,
                    id: layer.filamentId,
                    layer: layer.index + 1,
                    height: layer.startHeight.toFixed(3),
                })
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
        // Only the heading has a catalog entry; the schedule lines stay English.
        lines.push(`${t('calibration:heads.proofSchedule', { heads })}:`);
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
    lines.push(line('patchReferences'));
    for (const column of spec.columns) {
        lines.push(
            line('columnTarget', {
                column: column.column + 1,
                color: column.targetColor.hex.toUpperCase(),
                id: column.targetMappingId,
            })
        );
        for (const cellId of column.cellIds) {
            const cell = spec.cells.find((candidate) => candidate.id === cellId);
            if (!cell) continue;
            const values = {
                id: cell.id,
                cell: cell.id,
                prefix: cell.prefixIndex + 1,
                role: t(`calibration:proof.candidateRoles.${cell.candidateRole}`),
            };
            lines.push(
                cell.physicalPatchId === 'foundation-reference'
                    ? line('patchFoundation', values)
                    : line('patchCell', values)
            );
        }
    }

    lines.push('');
    lines.push(line('viewTop'));
    return lines.join('\n');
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
