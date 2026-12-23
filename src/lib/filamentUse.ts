/**
 * How much of each filament a built model takes, estimated from the volume of its meshes. That
 * is the material of a solid print: purging, filament changes and supports come on top.
 * React-free.
 */
import type { ModelPartUserData } from '../types/modelMesh.ts';
import type * as THREE from 'three';
import { FLAT_PAINT_CARRIER_GROUP } from './flatPaint.ts';

/** Typical PLA, in g/cm³. */
export const ESTIMATE_DENSITY = 1.24;
/** The common filament diameter, in mm. */
export const ESTIMATE_DIAMETER = 1.75;

export interface FilamentVolume {
    hex: string;
    /** In mm³. */
    volume: number;
    /** Flat Paint's transparent carrier, which prints in clear filament. */
    carrier: boolean;
}

export interface FilamentUsePart {
    positions: ArrayLike<number>;
    indices: ArrayLike<number>;
    userData: Partial<ModelPartUserData>;
    /** The part's own color, when it names no filament (Manual mode). */
    color: string;
}

/** Volume of a closed mesh, from the signed tetrahedra under its triangles. */
export function meshVolume(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
    let sum = 0;
    for (let i = 0; i + 2 < indices.length; i += 3) {
        const a = indices[i] * 3;
        const b = indices[i + 1] * 3;
        const c = indices[i + 2] * 3;
        const bx = positions[b];
        const by = positions[b + 1];
        const bz = positions[b + 2];
        const cx = positions[c];
        const cy = positions[c + 1];
        const cz = positions[c + 2];
        sum +=
            positions[a] * (by * cz - bz * cy) +
            positions[a + 1] * (bz * cx - bx * cz) +
            positions[a + 2] * (bx * cy - by * cx);
    }
    return Math.abs(sum) / 6;
}

/** The volume of every filament in the model, the lowest one on the plate first. */
export function filamentVolumes(parts: Iterable<FilamentUsePart>): FilamentVolume[] {
    const byFilament = new Map<string, FilamentVolume & { baseZ: number }>();
    for (const { positions, indices, userData, color } of parts) {
        const hex = (
            userData.kromacutFilamentHex ??
            userData.kromacutPreviewFilamentHex ??
            color
        ).toLowerCase();
        const carrier = userData.kromacutExportGroup === FLAT_PAINT_CARRIER_GROUP;
        const key = carrier ? FLAT_PAINT_CARRIER_GROUP : hex;
        const volume = meshVolume(positions, indices);
        const baseZ = userData.baseZ ?? 0;
        const entry = byFilament.get(key);
        if (entry) {
            entry.volume += volume;
            entry.baseZ = Math.min(entry.baseZ, baseZ);
        } else if (volume > 0) {
            byFilament.set(key, { hex, volume, carrier, baseZ });
        }
    }
    return [...byFilament.values()]
        .sort((a, b) => a.baseZ - b.baseZ)
        .map(({ hex, volume, carrier }) => ({ hex, volume, carrier }));
}

/** The volumes of a built model, from its meshes in the scene (see `modelPartMesh`). */
export function modelFilamentVolumes(model: THREE.Object3D): FilamentVolume[] {
    const parts: FilamentUsePart[] = [];
    for (const child of model.children) {
        const { geometry, material, userData } = child as THREE.Mesh<
            THREE.BufferGeometry,
            THREE.MeshStandardMaterial
        >;
        const source = geometry?.userData.kromacutExportGeometry;
        if (!source) continue;
        const color = `#${material.color.getHexString()}`;
        parts.push({ positions: source.positions, indices: source.indices, userData, color });
    }
    return filamentVolumes(parts);
}

export const filamentGrams = (volume: number) => (volume / 1000) * ESTIMATE_DENSITY;

export const filamentMeters = (volume: number) =>
    volume / (Math.PI * (ESTIMATE_DIAMETER / 2) ** 2) / 1000;
