/**
 * Messages between the 3D view and the mesh worker, and the plain-data form of build settings.
 * The worker builds the model's part buffers and writes STL/3MF exports off the main thread.
 */
import type { FillerSummary } from '../types/index.ts';
import type { ModelMeshPart } from '../types/modelMesh.ts';
import type { AppearanceEffectiveOpticsModelV1 } from '../types/appearance.ts';
import type { CompactStlStats } from './exportStl.ts';
import type { Export3MFOptions } from './export3mf.ts';
import { fillerModelFromOptics, type FillerModel } from './fillerFilament.ts';
import type { WorkerErrorFields } from './messageError.ts';
import type {
    ModelBuildBounds,
    ModelBuildImage,
    ModelBuildSettings,
    ModelBuildStep,
    ModelLayerBuildMetrics,
} from './modelBuild.ts';
import type { RgbaImage } from './png.ts';

/** A filler as plain data: its choice and the optics its hidden-layer counter uses. */
export type MeshWorkerFiller = Omit<FillerModel, 'hiddenLayers' | 'optics'> & {
    optics: AppearanceEffectiveOpticsModelV1;
};

/** Build settings as plain data. */
export type MeshWorkerSettings = Omit<ModelBuildSettings, 'filler'> & {
    filler?: MeshWorkerFiller;
};

/** 3MF options without callbacks, source image or kernel, which the worker gets separately. */
export type MeshWorker3mfOptions = Omit<
    Export3MFOptions,
    'onProgress' | 'onZipProgress' | 'sourceImage' | 'wasm' | 'onWasmFailure' | 'writeObjects'
>;

export interface MeshWorkerBuildSummary {
    slabHeight?: number;
    layerMetrics: ModelLayerBuildMetrics[];
    fillerSummary: FillerSummary | null;
    /** Slab layouts: the worker keeps what it needs to make the 3MF export solids. */
    exportsSolids: boolean;
}

/** The worker requests one band at a time from the immutable canvas on the page. */
export interface MeshImagePort {
    width: number;
    height: number;
    port: MessagePort;
}

export type MeshWorkerRequest =
    | {
          type: 'build';
          id: number;
          image: ModelBuildImage;
          bounds: ModelBuildBounds;
          settings: MeshWorkerSettings;
          /** Get the WebAssembly kernel ready for a 3MF export of this build. */
          wasm?: boolean;
      }
    /** Stop a build; a newer build also stops the one before it. */
    | { type: 'cancel'; id: number }
    | {
          type: 'export';
          id: number;
          /** The build whose export solids a slab layout's 3MF uses. */
          buildId: number;
          format: 'stl' | '3mf';
          /** The preview parts to write; slab 3MFs write the build's solids instead. */
          parts: ModelMeshPart[];
          options?: MeshWorker3mfOptions;
          /** The image the 3MF stores and makes thumbnails from; null leaves it out. */
          sourceImage?: RgbaImage | MeshImagePort | null;
          /** Write a 3MF with the WebAssembly kernel if it loads. */
          wasm?: boolean;
          /** Write a large 3MF in more workers, which may answer `writersFailed`. */
          writers?: boolean;
      }
    /** Load the kernels, before this worker takes over a large export. */
    | { type: 'warm'; id: number }
    /** Drop what the worker keeps for a build's export. */
    | { type: 'release'; buildId: number };

export type MeshWorkerResponse =
    | { type: 'progress'; id: number; progress?: number; step?: ModelBuildStep }
    | { type: 'part'; id: number; part: ModelMeshPart }
    | { type: 'built'; id: number; summary: MeshWorkerBuildSummary }
    | { type: 'cancelled'; id: number }
    /** The kernels are loaded. */
    | { type: 'warm'; id: number }
    /** The job failed: its English text, and its message code when it has one. */
    | ({ type: 'error'; id: number } & WorkerErrorFields)
    /** A worker helping with the export failed, and the parts are lost: ask again without them. */
    | { type: 'writersFailed'; id: number; reason: string }
    | {
          type: 'exportProgress';
          id: number;
          progress?: number;
          zip?: { percent: number; currentFile?: string | null };
      }
    | {
          type: 'exported';
          id: number;
          blob: Blob;
          stlStats?: CompactStlStats;
          /** Why WebAssembly was asked for but JavaScript wrote some or all of the 3MF. */
          fallbackReason?: string;
      };

/**
 * Build settings as plain data, or null when they hold something a worker can't rebuild
 * (a filler without its optics).
 */
export function meshWorkerSettings(settings: ModelBuildSettings): MeshWorkerSettings | null {
    const { filler, ...rest } = settings;
    if (!filler) return rest;
    if (!filler.optics) return null;
    const choice: Partial<FillerModel> = { ...filler };
    delete choice.hiddenLayers;
    return { ...rest, filler: choice as MeshWorkerFiller };
}

/** The worker's build settings, with the filler's hidden-layer counter made again. */
export function modelBuildSettings(settings: MeshWorkerSettings): ModelBuildSettings {
    const { filler, ...rest } = settings;
    if (!filler) return rest;
    const { optics, ...choice } = filler;
    return { ...rest, filler: fillerModelFromOptics(choice, optics) };
}
