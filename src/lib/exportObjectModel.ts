/**
 * Reads a three.js object tree as the exporters' plain model (`types/modelMesh.ts`), so a scene,
 * the command line and tests export through the same buffer-based writers as the mesh worker.
 */
import * as THREE from 'three';
import type { ExportMesh, ExportModel, LoadExportGeometry } from '../types/modelMesh.ts';
import { IDENTITY_MATRIX } from './exportMesh.ts';

export type { LoadExportGeometry } from '../types/modelMesh.ts';

/** Root `userData` key for the image the model was built from (an `RgbaPixels`). */
export const KROMACUT_SOURCE_IMAGE = 'kromacutSourceImage';

/**
 * Root `userData` key for a function that returns the meshes to export in place of the root's
 * own preview meshes, in the root's local coordinates. Slab layouts preview one part per color
 * class but export merged slabs. The function reports how far it has got, from 0 to 1. It may
 * return three.js meshes or plain export meshes.
 */
export const KROMACUT_BUILD_EXPORT_MESHES = 'kromacutBuildExportMeshes';
export type BuildExportMeshes = (
    onProgress?: (fraction: number) => void
) => Promise<ReadonlyArray<THREE.Mesh | ExportMesh>>;

/**
 * Mesh `userData` key for a {@link LoadExportGeometry} that makes the mesh's export geometry
 * when its object is written. These meshes need `kromacutFilamentHex`.
 */
export const KROMACUT_LOAD_EXPORT_GEOMETRY = 'kromacutLoadExportGeometry';

function userString(userData: Record<string, unknown>, key: string): string | undefined {
    const value = userData[key];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function isThreeMesh(value: unknown): value is THREE.Mesh {
    return !!(value as THREE.Mesh | undefined)?.isMesh;
}

/** One three.js mesh as an export mesh, transformed by its current world matrix. */
export function exportMeshFromThree(mesh: THREE.Mesh): ExportMesh {
    const userData = (mesh.userData ?? {}) as Record<string, unknown>;
    const { nozzleIndex, kromacutHeadIndex } = userData;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const color =
        material && 'color' in material ? (material as THREE.MeshBasicMaterial).color : null;
    const exportMesh: ExportMesh = {
        matrix: [...mesh.matrixWorld.elements],
        exportGroup: userString(userData, 'kromacutExportGroup'),
        filamentHex: userString(userData, 'kromacutFilamentHex'),
        materialKey: userString(userData, 'kromacutMaterialKey'),
        partName: userString(userData, 'kromacutPartName'),
        // Multi-head image builds set `nozzleIndex`; calibration prints set
        // `kromacutHeadIndex`, which only picks the head.
        headIndex:
            typeof nozzleIndex === 'number'
                ? nozzleIndex
                : typeof kromacutHeadIndex === 'number'
                  ? kromacutHeadIndex
                  : undefined,
        preserveVertexIndices:
            typeof nozzleIndex === 'number' || userData.kromacutPreserveVertexIndices === true,
        materialHex: color ? color.getHexString().toUpperCase() : undefined,
    };
    const load = userData[KROMACUT_LOAD_EXPORT_GEOMETRY];
    if (typeof load === 'function') {
        exportMesh.loadGeometry = load as LoadExportGeometry;
        return exportMesh;
    }
    const geometry = mesh.geometry;
    const source = geometry.userData?.kromacutExportGeometry as
        | (Record<string, unknown> & { positions?: ArrayLike<number>; indices?: ArrayLike<number> })
        | undefined;
    if (source?.positions && source.indices) {
        const { positions, indices, itemSize, ...layer } = source;
        exportMesh.positions = positions;
        exportMesh.indices = indices;
        exportMesh.itemSize = typeof itemSize === 'number' ? itemSize : 3;
        exportMesh.layer = layer;
        return exportMesh;
    }
    // A plain geometry: copy its attributes as three.js reads them.
    const position = geometry.getAttribute('position');
    const count = position?.count ?? 0;
    const positions = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) {
        positions[i * 3] = position.getX(i);
        positions[i * 3 + 1] = position.getY(i);
        positions[i * 3 + 2] = position.getZ(i);
    }
    exportMesh.positions = positions;
    exportMesh.attribute = true;
    const index = geometry.getIndex();
    if (index) {
        const indices = new Float64Array(index.count);
        for (let i = 0; i < index.count; i++) indices[i] = index.getX(i);
        exportMesh.indices = indices;
    }
    return exportMesh;
}

/**
 * Every mesh under `root` (hidden ones too: preview range controls may hide layers, but exports
 * include every generated physical layer), the root's export-mesh builder and its source image.
 */
export function exportModelFromObject(root: THREE.Object3D): ExportModel {
    root.updateMatrixWorld(true);
    const meshes: ExportMesh[] = [];
    root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry) meshes.push(exportMeshFromThree(mesh));
    });
    const userData = (root.userData ?? {}) as Record<string, unknown>;
    const build = userData[KROMACUT_BUILD_EXPORT_MESHES];
    const model: ExportModel = { meshes, sourceImage: userData[KROMACUT_SOURCE_IMAGE] };
    if (typeof build === 'function') {
        model.buildExportMeshes = async (onProgress) => {
            // The built meshes are placed like the preview, under the root's transform.
            const holder = new THREE.Group();
            holder.matrixAutoUpdate = false;
            holder.matrix.copy(root.matrixWorld);
            const built = await (build as BuildExportMeshes)(onProgress);
            for (const item of built) if (isThreeMesh(item)) holder.add(item);
            holder.updateMatrixWorld(true);
            return built.map((item) => {
                if (isThreeMesh(item)) return exportMeshFromThree(item);
                const local = new THREE.Matrix4().fromArray(
                    Array.from(item.matrix ?? IDENTITY_MATRIX)
                );
                const world = new THREE.Matrix4().multiplyMatrices(holder.matrixWorld, local);
                return { ...item, matrix: [...world.elements] };
            });
        };
    }
    return model;
}
