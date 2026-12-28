/** Downloads of a model that the mesh worker built. */
import type * as THREE from 'three';
import type { ModelMeshPart } from '../types/modelMesh';
import { getWasmEnabled } from './experimentalFeatures';
import { exportObjectTo3MFBlob } from './export3mf';
import { createExportFileCache, exportFileKey } from './exportFileCache';
import { exportObjectToStlBlob } from './exportStl';
import {
    MeshWorkerUnavailableError,
    type MeshBuildClient,
    type MeshWorkerBuild,
} from './meshBuildClient';
import type { ModelExporter } from './modelExport';
import type { RgbaRowSource } from './png';

/**
 * The build's image for the 3MF export, which stores it as a lossless PNG and
 * makes its thumbnails from it. This is the processed 2D canvas the user sees
 * (after edits and quantization), not the `printableFeaturePixels` Auto-paint
 * may build the geometry from. Canvases keep premultiplied alpha, so fully
 * transparent pixels read back as transparent black and partly transparent
 * ones may have rounded colors. The canvas is an immutable snapshot, so every
 * read returns the pixels the model was built from. Rows are read a band at a
 * time, so the export never copies the whole canvas at once.
 */
export function canvasSourceImage(canvas: HTMLCanvasElement): RgbaRowSource {
    const { width, height } = canvas;
    return {
        width,
        height,
        readRows(y, rows) {
            const context = canvas.getContext('2d', { willReadFrequently: true });
            if (!context) throw new Error('Unable to read the model image');
            return context.getImageData(0, y, width, rows).data;
        },
    };
}

/**
 * Exports a model the mesh worker built, in the worker. If the worker is gone, a model with
 * preview parts only is written on the page from its meshes instead. The worker's last file is
 * kept for the next export with the same options; it depends on nothing else, because the parts,
 * the worker's solids and the canvas never change. A file written on the page is not kept: it
 * reads the preview's meshes, whose colors and placement can.
 */
export function workerModelExporter(
    client: MeshBuildClient,
    build: MeshWorkerBuild,
    parts: ModelMeshPart[],
    modelGroup: THREE.Object3D,
    canvas: HTMLCanvasElement
): ModelExporter {
    const onPage = async (inWorker: () => Promise<Blob>, local: () => Promise<Blob>) => {
        try {
            return await inWorker();
        } catch (error) {
            if (!(error instanceof MeshWorkerUnavailableError) || build.exportsSolids) throw error;
            console.warn('[ThreeDView] mesh worker export failed; exporting on the page', error);
            return local();
        }
    };
    const files = createExportFileCache();
    return {
        stl: (onProgress) =>
            onPage(
                () =>
                    files.file(exportFileKey({ format: 'stl' }), () =>
                        client.export({ buildId: build.buildId, format: 'stl', parts, onProgress })
                    ),
                () => exportObjectToStlBlob(modelGroup, onProgress)
            ),
        threeMf: (options = {}) => {
            const { onProgress, onZipProgress, ...inputs } = options;
            const wasm = getWasmEnabled();
            return onPage(
                () =>
                    files.file(exportFileKey({ format: '3mf', wasm, inputs }), () =>
                        client.export({
                            buildId: build.buildId,
                            format: '3mf',
                            // Slab layouts write the merged solids the worker keeps.
                            parts: build.exportsSolids ? [] : parts,
                            options,
                            onProgress,
                            onZipProgress,
                            wasm,
                            sourceImage:
                                options.sourceImage === null ? null : canvasSourceImage(canvas),
                        })
                    ),
                () => exportObjectTo3MFBlob(modelGroup, options)
            );
        },
        dropFile: () => files.drop(),
        release: () => {
            files.drop();
            client.release(build.buildId);
        },
    };
}
