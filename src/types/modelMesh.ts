/**
 * The printable model as plain data: what the model build makes, the 3D preview shows and the
 * STL and 3MF exporters write. Plain typed arrays and strings, so a mesh worker can build or
 * export it and hand the buffers over without three.js.
 */
import type { SmoothMeshingStrength } from './index.ts';

/** Layer data the STL exporter reads to write relief layers as one solid. */
export interface ExportLayerData {
    /** One byte per pixel of the crop, rows bottom-up: 1 where the layer prints. */
    activePixels?: ArrayLike<number | boolean>;
    width?: number;
    height?: number;
    pixelSize?: number;
    /** Layer top in output units. */
    topZ?: number;
    /** Layer bottom in output units, for the smoothed relief STL solid. */
    baseZ?: number;
    compactHeightfield?: boolean;
    /** Smoothed relief layers export to STL as one solid (#111). */
    smoothReliefStrength?: SmoothMeshingStrength;
}

/** The preview material of a model part. */
export interface ModelPartMaterial {
    color: string;
    roughness: number;
    transparent?: boolean;
    opacity?: number;
}

/**
 * Metadata the preview and the exporters read from a part; the 3D view stores it as the mesh's
 * `userData`.
 */
export interface ModelPartUserData {
    baseZ: number;
    topZ: number;
    /** Multi-head: the 1-based print head. */
    nozzleIndex?: number;
    kromacutFlatPaintHeightScale?: number;
    /** Parts with the same group export as one 3MF object (one per physical filament). */
    kromacutExportGroup?: string;
    kromacutFilamentHex?: string;
    kromacutMaterialKey?: string;
    kromacutPartName?: string;
    kromacutPreviewVirtualHex?: string;
    kromacutPreviewFilamentHex?: string;
}

/** One built part of the model: a relief layer, a slab part or a multi-head region layer. */
export interface ModelMeshPart {
    positions: Float32Array;
    /** Triangle vertex indices. Meshers make arrays; parts from the mesh worker carry typed ones. */
    indices: number[] | Uint32Array;
    /** Relief and slab layers' STL data, kept beside the geometry for the exporters. */
    exportLayer?: ExportLayerData;
    material: ModelPartMaterial;
    userData: ModelPartUserData;
}

/**
 * The geometry of a mesh made only when its object is written, reporting progress from 0 to 1.
 * The geometry is dropped once written, so one such mesh is in memory at a time.
 */
export type LoadExportGeometry = (
    onProgress?: (fraction: number) => void
) => Promise<{ positions: ArrayLike<number>; indices: ArrayLike<number> }>;

/** One mesh for the STL and 3MF exporters. */
export interface ExportMesh {
    positions?: ArrayLike<number>;
    /** Triangle vertex indices; missing for a non-indexed attribute geometry. */
    indices?: ArrayLike<number>;
    /** Numbers per vertex in `positions`; 3 when missing. */
    itemSize?: number;
    /**
     * True for a plain three.js geometry read through its attributes: every vertex is welded
     * by coordinate and transformed as three.js transforms points. Kromacut's own geometry
     * skips non-finite vertices and may keep its vertex indexing.
     */
    attribute?: boolean;
    /** Makes the geometry when the 3MF writes this mesh; such meshes need `filamentHex`. */
    loadGeometry?: LoadExportGeometry;
    /** Column-major 4×4 world transform (three.js `Matrix4.elements`); identity when missing. */
    matrix?: ArrayLike<number>;
    /** Meshes with the same group export as one 3MF object. */
    exportGroup?: string;
    filamentHex?: string;
    materialKey?: string;
    partName?: string;
    /** Physical head (1-based) on a multi-head printer. */
    headIndex?: number;
    /** Keep the mesher's vertex indexing instead of welding vertices by coordinate. */
    preserveVertexIndices?: boolean;
    /** The material color as uppercase RRGGBB, used when the mesh has no filament color. */
    materialHex?: string;
    /** Relief layer data for the STL exporter. */
    layer?: ExportLayerData;
}

/** A whole model for the exporters. */
export interface ExportModel {
    meshes: ExportMesh[];
    /**
     * Makes the meshes the 3MF writes in place of `meshes`, reporting progress from 0 to 1.
     * Slab layouts preview one part per color class but export merged per-filament solids.
     */
    buildExportMeshes?: (onProgress?: (fraction: number) => void) => Promise<ExportMesh[]>;
    /** The image the model was built from, for the 3MF thumbnails and its stored copy. */
    sourceImage?: unknown;
}
