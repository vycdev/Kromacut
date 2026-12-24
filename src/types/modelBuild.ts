/**
 * What a model build reads: the image, its opaque bounds and the settings. Shared by the model
 * build (`lib/modelBuild.ts`), its column heights and the predicted picture.
 */
import type { FinalPrintableStackSnapshot } from './appearance.ts';
import type { MultiHeadRoutingPlan, RegionStackPlan, SmoothMeshingStrength } from './index.ts';
import type { FillerModel } from '../lib/fillerFilament.ts';

export interface ModelBuildSwatch {
    hex: string;
    a: number;
}

/** Everything a build reads besides the pixels. Mirrors the 3D view's props. */
export interface ModelBuildSettings {
    layerHeight: number;
    /** Requested first layer; the build uses the printable first layer (#195). */
    slicerFirstLayerHeight: number;
    colorSliceHeights: number[];
    colorOrder: number[];
    swatches: ModelBuildSwatch[];
    filamentSwatches?: ModelBuildSwatch[];
    pixelSize: number;
    heightScale?: number;
    smoothMeshingStrength?: SmoothMeshingStrength;
    autoPaintEnabled?: boolean;
    autoPaintTotalHeight?: number;
    autoPaintFinalStack?: FinalPrintableStackSnapshot;
    multiHeadPlan?: MultiHeadRoutingPlan;
    enhancedColorMatch?: boolean;
    preserveSeparation?: boolean;
    separationMaxDeltaE?: number;
    heightDithering?: boolean;
    ditherLineWidth?: number;
    flatPaint?: boolean;
    flatPaintFaceUp?: boolean;
    regionStackPlan?: RegionStackPlan;
    /** Filler filament for hidden Auto-paint material (#275). */
    filler?: FillerModel;
}

export interface ModelBuildImage {
    data: Uint8ClampedArray;
    width: number;
    height: number;
}

/** The opaque pixels' bounding box; the model covers only this crop. */
export interface ModelBuildBounds {
    minX: number;
    minY: number;
    boxW: number;
    boxH: number;
}
