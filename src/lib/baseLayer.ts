/**
 * Fixed base layer for Auto-paint (#95).
 *
 * The base is one first layer of a chosen profile filament under the whole
 * Auto-paint stack. Auto-paint plans its own colors over it, so the base can
 * tint thin layers above it, and the prediction includes it (see
 * calculateIdealHeight). Downstream the base is simply the stack's first
 * printed layer: preview, swap plan, STL/3MF and multi-head routing print it
 * like any other layer. Slab layouts keep it as the outer face and the filler
 * never relabels it.
 *
 * Everything here is deterministic and React-free.
 */

import type { Filament, InstructionBaseLayer } from '../types/index.ts';
import { normalizeHexColor } from './colorUtils.ts';

/**
 * A stored base setting as saved data: a filament ID, or null for None.
 * Whether the ID is still in the profile is checked where it is used.
 */
export function normalizeBaseFilamentId(value: unknown): string | null {
    return typeof value === 'string' && value ? value.slice(0, 256) : null;
}

/** The stored base ID when the profile still has it; None (null) otherwise. */
export function effectiveBaseFilamentId(
    baseFilamentId: string | null | undefined,
    filaments: readonly Pick<Filament, 'id'>[]
): string | null {
    if (typeof baseFilamentId !== 'string' || !baseFilamentId) return null;
    return filaments.some((filament) => filament.id === baseFilamentId) ? baseFilamentId : null;
}

/**
 * Stack layers below the planned colors: 1 when the stack has a base layer,
 * otherwise 0. The base is always the first printed layer.
 */
export function baseLayerCount(
    finalStack:
        | {
              settings?: { baseFilamentId?: string };
              layers: readonly { filamentId: string }[];
          }
        | null
        | undefined
): 0 | 1 {
    const id = finalStack?.settings?.baseFilamentId;
    return id && finalStack.layers[0]?.filamentId === id ? 1 : 0;
}

/** The base layer a built stack prints, for Print Instructions; undefined without one. */
export function describeBaseLayer(
    finalStack:
        | {
              settings?: { baseFilamentId?: string };
              layers: readonly { filamentId: string; filamentColor: string; thickness: number }[];
          }
        | null
        | undefined,
    filaments: readonly Pick<Filament, 'id' | 'name' | 'color'>[]
): InstructionBaseLayer | undefined {
    if (!finalStack || baseLayerCount(finalStack) === 0) return undefined;
    const layer = finalStack.layers[0];
    const filament = filaments.find((entry) => entry.id === layer.filamentId);
    const hex = normalizeHexColor(filament?.color ?? layer.filamentColor, '#888888');
    return {
        filamentId: layer.filamentId,
        hex,
        name: filament?.name?.trim() || hex,
        thickness: layer.thickness,
    };
}

/**
 * The Print Instructions line for the base: under the model, or on the back
 * of a face-down Flat Paint slab, where it prints last.
 */
export function baseLayerInstructionKey(faceDown: boolean) {
    return faceDown
        ? ('printInstructions.baseBack' as const)
        : ('printInstructions.baseBottom' as const);
}
