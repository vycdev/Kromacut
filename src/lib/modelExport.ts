/**
 * Exports the 3D view's built model. A model the mesh worker built carries an exporter that
 * writes it in the worker; any other model is written on the page from its meshes.
 */
import type * as THREE from 'three';
import { exportObjectTo3MFBlob, type Export3MFOptions } from './export3mf.ts';
import { exportObjectToStlBlob } from './exportStl.ts';

/** Root `userData` key for the {@link ModelExporter} of a model built in the mesh worker. */
export const KROMACUT_MODEL_EXPORTER = 'kromacutModelExporter';

export interface ModelExporter {
    stl(onProgress?: (progress: number) => void): Promise<Blob>;
    threeMf(options?: Export3MFOptions): Promise<Blob>;
    /** Forgets the file kept from the last export; the model can still be exported. */
    dropFile(): void;
    /** The model was cleared: let the worker drop what it keeps for its export. */
    release(): void;
}

function modelExporter(root: THREE.Object3D): ModelExporter | undefined {
    const exporter = (root.userData as Record<string, unknown> | undefined)?.[
        KROMACUT_MODEL_EXPORTER
    ];
    return exporter && typeof exporter === 'object' ? (exporter as ModelExporter) : undefined;
}

export function exportBuiltModelStl(
    root: THREE.Object3D,
    onProgress?: (progress: number) => void
): Promise<Blob> {
    const exporter = modelExporter(root);
    return exporter ? exporter.stl(onProgress) : exportObjectToStlBlob(root, onProgress);
}

export function exportBuiltModel3mf(
    root: THREE.Object3D,
    options?: Export3MFOptions
): Promise<Blob> {
    const exporter = modelExporter(root);
    return exporter ? exporter.threeMf(options) : exportObjectTo3MFBlob(root, options);
}

/** Frees the file a model keeps from its last export, such as while the next model builds. */
export function dropExportedFile(root: THREE.Object3D) {
    modelExporter(root)?.dropFile();
}

/** Forgets a cleared model's exporter, letting the worker drop its export data. */
export function releaseModelExporter(root: THREE.Object3D) {
    modelExporter(root)?.release();
    delete (root.userData as Record<string, unknown>)[KROMACUT_MODEL_EXPORTER];
}
