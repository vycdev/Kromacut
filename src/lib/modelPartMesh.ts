/**
 * Built model parts (`types/modelMesh.ts`) as three.js meshes for the 3D preview, and as the
 * exporters' meshes. A part from the mesh worker and one built on the main thread make the
 * same mesh and export the same bytes.
 */
import * as THREE from 'three';
import type { ExportMesh, ModelMeshPart } from '../types/modelMesh.ts';
import { FLAT_PAINT_CARRIER_GROUP } from './flatPaint.ts';

/**
 * A preview mesh for a part: flat-shaded, front faces only, its metadata in `userData` and its
 * export geometry in `geometry.userData.kromacutExportGeometry`.
 */
export function modelPartMesh(part: ModelMeshPart): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
    geometry.setIndex(
        Array.isArray(part.indices) ? part.indices : new THREE.BufferAttribute(part.indices, 1)
    );
    geometry.userData.kromacutExportGeometry = {
        positions: part.positions,
        indices: part.indices,
        ...part.exportLayer,
    };
    const { color, roughness, transparent, opacity } = part.material;
    const material = new THREE.MeshStandardMaterial({
        color,
        side: THREE.FrontSide,
        metalness: 0,
        roughness,
        flatShading: true,
        ...(transparent !== undefined ? { transparent } : {}),
        ...(opacity !== undefined ? { opacity } : {}),
    });
    const mesh = new THREE.Mesh(geometry, material);
    Object.assign(mesh.userData, part.userData);
    return mesh;
}

/** How many filaments the model's meshes print in; Flat Paint's clear carrier is one more. */
export function modelFilamentCount(model: THREE.Object3D): number {
    const filaments = new Set<string>();
    for (const child of model.children) {
        const { geometry, material, userData } = child as THREE.Mesh<
            THREE.BufferGeometry,
            THREE.MeshStandardMaterial
        >;
        if (!geometry?.userData.kromacutExportGeometry) continue;
        const hex: string =
            userData.kromacutFilamentHex ??
            userData.kromacutPreviewFilamentHex ??
            `#${material.color.getHexString()}`;
        const carrier = userData.kromacutExportGroup === FLAT_PAINT_CARRIER_GROUP;
        filaments.add(carrier ? FLAT_PAINT_CARRIER_GROUP : hex.toLowerCase());
    }
    return filaments.size;
}

/** A part as the exporters read its preview mesh (see `exportMeshFromThree`). */
export function exportMeshFromPart(part: ModelMeshPart): ExportMesh {
    const { userData } = part;
    const nozzleIndex = userData.nozzleIndex;
    return {
        positions: part.positions,
        indices: part.indices,
        itemSize: 3,
        layer: { ...part.exportLayer },
        exportGroup: userData.kromacutExportGroup || undefined,
        filamentHex: userData.kromacutFilamentHex || undefined,
        materialKey: userData.kromacutMaterialKey || undefined,
        partName: userData.kromacutPartName || undefined,
        headIndex: typeof nozzleIndex === 'number' ? nozzleIndex : undefined,
        preserveVertexIndices: typeof nozzleIndex === 'number',
        // The preview material's color, as three.js reads it back.
        materialHex: new THREE.Color(part.material.color).getHexString().toUpperCase(),
    };
}
