import type { ExportMesh, ExportModel } from '../types/modelMesh.ts';
import { KROMACUT_CONFIG } from './slicerDefaults.ts';
import {
    applyMultiHeadProjectSettings,
    customGcodePerLayerXml,
    layerPrintZ,
} from './multiHeadSlicerSettings.ts';
import {
    clampProgress,
    exportBuildProgress,
    exportBuildSpan,
    exportMeshProgress,
    exportZipProgress,
    progressInSpan,
} from './progress.ts';
import { toHex6 } from './colorUtils.ts';
import {
    orcaPausesXml,
    PRUSA_CONFIG,
    PRUSA_MODEL_CONFIG,
    PRUSA_SWAPS,
    prusaColorChangesXml,
    prusaModelConfigXml,
    type SwapPauses,
} from './swapPauses.ts';
import { MessageError } from './messageError.ts';
import { escapeXmlAttribute } from './xml.ts';
import {
    addPlatePoint,
    applyGenericPrinterSettings,
    applySingleHeadFilamentSettings,
    baseProjectSettings,
    emptyPlateBounds,
    modelSettingsObjectXml,
    modelSettingsPartXml,
    modelSettingsXml,
    modelStartTag,
    Package3mfWriter,
    platePlacement,
    plateXml,
    translationTransform,
} from './package3mf.ts';
import { randomUuid } from './uuid.ts';
import {
    encodePng,
    fitImageToSquare,
    fitImageToSquareAsync,
    toRowSource,
    writePng,
    type RgbaPixels,
    type RgbaRowSource,
} from './png.ts';
import { applyMatrix4ToPoint, meshMatrix } from './exportMesh.ts';
import { exportModelFromObject } from './exportObjectModel.ts';
import type * as THREE from 'three';
import type { Filament, PrintProfileSettings, SmoothMeshingStrength } from '../types';
import { applyFilamentSlicerSettings, slicerSettingsForSlots } from './filamentSlicerSettings.ts';
import { COORD_SCALE, meshRowsXml, type MeshRows } from './meshRows.ts';
import { applyPrintProfile } from './printProfileSlicerSettings.ts';
import { FLAT_PAINT_CARRIER_GROUP } from './flatPaint.ts';
import { applySlicerPresetLinks } from './slicerPresetLinks.ts';
import type { ZipEntryWasm } from './zipEntryWasm.ts';
import type { ZipEntryWriter } from './zipWriter.ts';
import { yieldToEventLoop } from './yield.ts';

export {
    KROMACUT_BUILD_EXPORT_MESHES,
    KROMACUT_LOAD_EXPORT_GEOMETRY,
    KROMACUT_SOURCE_IMAGE,
    type BuildExportMeshes,
    type LoadExportGeometry,
} from './exportObjectModel.ts';

/**
 * Bambu Studio reads a 3MF's settings, pauses included, only from a file its own application
 * wrote; the Orca family accepts the name too. The version is an old one, so no slicer calls the
 * file newer than itself. Files that link the user's presets or pause for swaps by hand use it.
 * In any other file the settings would replace the user's with factory defaults, so those keep
 * Kromacut's own name.
 */
const BAMBU_APPLICATION = 'BambuStudio-02.00.00.00';
const APPLICATION = 'Kromacut_Print';

export interface Export3MFOptions {
    /** Slicer settings from the user's print profile (#330); without one, Kromacut's defaults. */
    printProfile?: PrintProfileSettings | null;
    layerHeight?: number;
    firstLayerHeight?: number;
    smoothMeshingStrength?: SmoothMeshingStrength;
    layerFilamentColors?: string[]; // Optional per-layer filament colors (hex) for export
    /**
     * The filaments the model was built with, for the slicer settings (#331) the 3MF brings. On a
     * multi-head printer each slot is a head, with the settings of its starting filament.
     */
    filaments?: readonly Pick<Filament, 'id' | 'color' | 'slicer'>[];
    /**
     * Number of physical heads on the target printer (e.g. 4 for a Snapmaker U1).
     * When set, the 3MF declares exactly N nozzle_diameter entries and part extruder
     * values are clamped to [1, N]. Print it with an N-head printer profile selected in
     * the slicer (e.g. Snapmaker U1).
     * When omitted, falls back to AMS-style: single nozzle_diameter, K filament slots.
     */
    extruderCount?: number;
    /** The id in `filaments` each head starts with; without them, its color tells. */
    headFilamentIds?: readonly string[];
    /**
     * Printer layers (1-based) where the print must pause so the operator can swap the
     * filament loaded on the heads — i.e. the multi-head "Head Schedule" swap checkpoints.
     * Each becomes a PausePrint marker in Metadata/custom_gcode_per_layer.xml at the
     * layer's print_z, so OrcaSlicer inserts a pause (machine_pause_gcode / M600) at the
     * start of that layer. Without these, Orca treats every head as one fixed filament for
     * the whole print and silently drops the mid-print swaps.
     */
    swapLayers?: { layer: number; color?: string }[];
    /**
     * For a printer with one nozzle and no filament changer (#450): the file has one filament and
     * a stop at each swap. Not used with `extruderCount`.
     */
    swapPauses?: SwapPauses;
    onProgress?: (progress: number) => void;
    onZipProgress?: (progress: { percent: number; currentFile?: string | null }) => void;
    metadataFiles?: readonly {
        name: string;
        content: string;
        contentType: string;
    }[];
    /**
     * The 2D image the model was built from, after edits and quantization. It is
     * stored losslessly at {@link SOURCE_IMAGE_PATH} and scaled down for the
     * package and plate thumbnails. Pixels are read a band of rows at a time,
     * once for the thumbnails before the model is written and once for the
     * full image after it, so a full-size copy is never held. Omitted, the
     * model's source image is used, if it has one;
     * `null` leaves the image out.
     */
    sourceImage?: RgbaPixels | null;
    /** The WebAssembly kernel that writes the model faster; JavaScript takes over if it fails. */
    wasm?: ZipEntryWasm | null;
    onWasmFailure?: (reason: string) => void;
}

/**
 * The full-size build image, a lossless PNG a later import could restore. It
 * sits directly in Metadata/, like Kromacut's other files: Orca-family slicers
 * copy every Metadata/*.png out on load and fail on one in a subfolder.
 */
export const SOURCE_IMAGE_PATH = 'Metadata/kromacut-source.png';
/** OPC package thumbnail (3MF core spec), shown by file browsers. */
export const THUMBNAIL_PATH = 'Metadata/thumbnail.png';
/** Plate previews that Bambu Studio and Orca-family slicers look for. */
export const PLATE_THUMBNAIL_PATH = 'Metadata/plate_1.png';
export const PLATE_SMALL_THUMBNAIL_PATH = 'Metadata/plate_1_small.png';
export const THUMBNAIL_SIZE = 512;
export const SMALL_THUMBNAIL_SIZE = 128;

/** The name of a Metadata/ path inside that folder. */
function metadataName(path: string): string {
    return path.slice('Metadata/'.length);
}

/**
 * Metadata/ files the exporter writes itself, so `metadataFiles` can't use
 * their names (compared case-insensitively, as archive tools on Windows and
 * macOS would).
 */
const RESERVED_METADATA_NAMES = new Set(
    [
        'model_settings.config',
        'kromacut.config',
        'project_settings.config',
        'custom_gcode_per_layer.xml',
        PRUSA_CONFIG,
        PRUSA_MODEL_CONFIG,
        PRUSA_SWAPS,
        ...[
            SOURCE_IMAGE_PATH,
            THUMBNAIL_PATH,
            PLATE_THUMBNAIL_PATH,
            PLATE_SMALL_THUMBNAIL_PATH,
        ].map(metadataName),
    ].map((name) => name.toLowerCase())
);

const OPC_THUMBNAIL_RELATIONSHIP =
    'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail';
const BAMBU_COVER_MIDDLE_RELATIONSHIP =
    'http://schemas.bambulab.com/package/2021/cover-thumbnail-middle';
const BAMBU_COVER_SMALL_RELATIONSHIP =
    'http://schemas.bambulab.com/package/2021/cover-thumbnail-small';

/** The image is extra: one that can't be read is left out instead of failing the export. */
function sourceImageRows(
    model: ExportModel,
    option: Export3MFOptions['sourceImage']
): RgbaRowSource | null {
    if (option === null) return null;
    const pixels = option ?? model.sourceImage;
    if (pixels == null) return null;
    const source = toRowSource(pixels);
    if (!source) console.warn('3MF export: ignoring a source image that is not RGBA pixels');
    return source;
}

interface Thumbnails {
    large: Uint8Array;
    small: Uint8Array;
    /** Whether the whole source image is opaque, so its PNG can be RGB. */
    opaque: boolean;
}

async function makeThumbnails(source: RgbaRowSource | null): Promise<Thumbnails | null> {
    if (!source) return null;
    try {
        const { image: large, opaque } = await fitImageToSquareAsync(source, THUMBNAIL_SIZE);
        return {
            large: encodePng(large),
            small: encodePng(fitImageToSquare(large, SMALL_THUMBNAIL_SIZE)),
            opaque,
        };
    } catch (err) {
        console.warn('3MF export: could not read the source image for its thumbnails', err);
        return null;
    }
}

type TriangleIndexChunk = {
    data: Uint32Array;
    length: number;
};

/**
 * Meshes with the same `exportGroup` are merged into a single 3MF object (used by Flat Paint to
 * export one object per physical filament). Ungrouped meshes keep one object per mesh.
 */
interface ExportMeshGroup {
    meshes: ExportMesh[];
    overrideHex?: string;
    materialKey?: string;
    partName?: string;
}

/** Writes a three.js object tree: see {@link exportModelFromObject} and {@link exportModelTo3MFBlob}. */
export async function exportObjectTo3MFBlob(
    root: THREE.Object3D,
    options?: Export3MFOptions
): Promise<Blob> {
    return exportModelTo3MFBlob(exportModelFromObject(root), options);
}

/** Writes a model as a 3MF package: one object per mesh or export group, plus slicer settings. */
export async function exportModelTo3MFBlob(
    model: ExportModel,
    options?: Export3MFOptions
): Promise<Blob> {
    let modelXml: ZipEntryWriter | undefined;
    try {
        return await writeModelPackage(model, options, (entry) => (modelXml = entry));
    } catch (error) {
        // Frees the kernel's memory; does nothing once the model is complete.
        modelXml?.abort();
        throw error;
    }
}

/** `onModelEntry` gets the package's model entry as soon as it is open. */
async function writeModelPackage(
    model: ExportModel,
    options: Export3MFOptions | undefined,
    onModelEntry: (entry: ZipEntryWriter) => void
): Promise<Blob> {
    const metadataFiles = options?.metadataFiles ?? [];
    const metadataNames = new Set<string>();
    for (const file of metadataFiles) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(file.name)) {
            throw new MessageError('messages:files.metadataFilename', { name: file.name });
        }
        if (
            !/^[A-Za-z0-9][A-Za-z0-9.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9.+-]{0,126}$/.test(
                file.contentType
            )
        ) {
            throw new MessageError('messages:files.metadataType', { type: file.contentType });
        }
        if (RESERVED_METADATA_NAMES.has(file.name.toLowerCase())) {
            throw new MessageError('messages:files.metadataReserved', { name: file.name });
        }
        if (metadataNames.has(file.name)) {
            throw new MessageError('messages:files.metadataDuplicate', { name: file.name });
        }
        metadataNames.add(file.name);
    }

    // The thumbnails are made now, because the package relationships that
    // point at them come first; the full image is read again at the end. An
    // image that can't be read for the thumbnails is left out altogether.
    const imageRows = sourceImageRows(model, options?.sourceImage);
    const thumbnails = await makeThumbnails(imageRows);

    // The package thumbnail comes from the OPC spec; Bambu Studio and Orca
    // forks read the cover relationships, as in the projects they save.
    const pkg = new Package3mfWriter({
        overrides: metadataFiles.map((file) => ({
            partName: `/Metadata/${file.name}`,
            contentType: file.contentType,
        })),
        relationships: thumbnails
            ? [
                  { target: `/${THUMBNAIL_PATH}`, type: OPC_THUMBNAIL_RELATIONSHIP },
                  { target: `/${PLATE_THUMBNAIL_PATH}`, type: BAMBU_COVER_MIDDLE_RELATIONSHIP },
                  {
                      target: `/${PLATE_SMALL_THUMBNAIL_PATH}`,
                      type: BAMBU_COVER_SMALL_RELATIONSHIP,
                  },
              ]
            : [],
        wasm: options?.wasm,
        onWasmFailure: options?.onWasmFailure,
    });

    const onProgress = options?.onProgress;
    const reportProgress = (value: number) => {
        onProgress?.(clampProgress(value));
    };

    // The model's meshes include every generated physical layer, even ones
    // preview range controls hide. A model may supply its own export geometry.
    const buildsExportMeshes = !!model.buildExportMeshes;
    const meshes: ExportMesh[] = model.buildExportMeshes
        ? await model.buildExportMeshes((fraction) => reportProgress(exportBuildProgress(fraction)))
        : model.meshes;

    if (meshes.length === 0) throw new MessageError('messages:files.noMeshes');

    // Group meshes into exported objects (see ExportMeshGroup).
    const groups: ExportMeshGroup[] = [];
    const groupByKey = new Map<string, ExportMeshGroup>();

    meshes.forEach((mesh, meshIndex) => {
        const groupKey = mesh.exportGroup || undefined;
        const meshHex = mesh.filamentHex || undefined;
        const materialKey = mesh.materialKey || undefined;
        const meshName = mesh.partName || undefined;

        if (groupKey) {
            if (!meshHex) {
                throw new MessageError('messages:files.groupColorMissing', { name: groupKey });
            }
            let group = groupByKey.get(groupKey);
            if (!group) {
                group = {
                    meshes: [],
                    overrideHex: meshHex,
                    materialKey: materialKey ?? groupKey,
                    partName: meshName,
                };
                groupByKey.set(groupKey, group);
                groups.push(group);
            }
            group.meshes.push(mesh);
            if (meshHex !== group.overrideHex) {
                throw new MessageError('messages:files.groupColorsMixed', { name: groupKey });
            }
            group.materialKey ??= materialKey ?? groupKey;
            group.partName ??= meshName;
        } else {
            // Untagged meshes keep positional filament color mapping by mesh index.
            groups.push({
                meshes: [mesh],
                overrideHex: meshHex ?? options?.layerFilamentColors?.[meshIndex],
                partName: meshName,
            });
        }
    });

    const N = options?.extruderCount ?? 0;
    const swapPauses = N >= 2 ? undefined : options?.swapPauses;
    if (swapPauses) {
        // One filament in the slicer, so its layers are one object. Separate parts would make
        // PrusaSlicer ask whether they belong together.
        groups.splice(0, groups.length, {
            meshes: groups.flatMap((group) => group.meshes),
            overrideHex: swapPauses.startHex,
            partName: 'Kromacut Model',
        });
    }

    // Collect materials (colors)
    // We map hex string -> index in basematerials
    const colorMap = new Map<string, number>();
    const colors: string[] = [];
    const colorKeys: (string | undefined)[] = [];

    // A mesh without a filament color takes its material's color.
    const groupHex = (mesh: ExportMesh, overrideHex?: string): string =>
        overrideHex ? (toHex6(overrideHex)?.slice(1) ?? 'FFFFFF') : (mesh.materialHex ?? 'FFFFFF');

    const getMaterialIndex = (
        mesh: ExportMesh,
        overrideHex?: string,
        materialKey?: string
    ): number => {
        const hex = groupHex(mesh, overrideHex);
        const mapKey = materialKey ? `${materialKey}:${hex}` : hex;
        if (!colorMap.has(mapKey)) {
            colorMap.set(mapKey, colors.length);
            colors.push(hex);
            colorKeys.push(materialKey);
        }
        return colorMap.get(mapKey)!;
    };

    // Pre-calculate all materials so we can write the header correctly.
    // For multi-head mode also collect one representative color per nozzle so
    // Orca's filament panel shows something meaningful (cosmetic only — basematerials
    // drives actual rendering; each nozzle's true color changes at phase boundaries
    // per the Kromacut filament-swap instructions).
    const nozzleRepColor = new Map<number, string>(); // nozzle (1-based) -> RRGGBB
    for (const group of groups) {
        getMaterialIndex(group.meshes[0], group.overrideHex, group.materialKey);
        if (options?.extruderCount) {
            const ni = group.meshes[0].headIndex;
            if (ni !== undefined && !nozzleRepColor.has(ni)) {
                nozzleRepColor.set(ni, groupHex(group.meshes[0], group.overrideHex));
            }
        }
    }

    // Prepare Project Settings (Minimal), with the user's layer heights
    const projectSettings = baseProjectSettings(options?.layerHeight, options?.firstLayerHeight);

    // Apply Colors/Filaments
    // Ensure we have at least one color if none found (fallback to white)
    const exportColors = colors.length > 0 ? colors : ['FFFFFF'];

    if (N >= 2) {
        applyMultiHeadProjectSettings(
            projectSettings,
            N,
            Array.from({ length: N }, (_, k) => nozzleRepColor.get(k + 1))
        );
    } else {
        // Single-head / AMS-style fallback: one nozzle_diameter, K colour slots.
        applySingleHeadFilamentSettings(
            projectSettings,
            exportColors.map((c) => '#' + c)
        );
    }
    const presetLinks = applyPrintProfile(
        projectSettings,
        options?.printProfile ?? undefined,
        N >= 2 ? N : 0
    );
    const slots =
        N >= 2
            ? Array.from({ length: N }, (_, k) => ({
                  color: nozzleRepColor.get(k + 1),
                  filamentId: options?.headFilamentIds?.[k],
              }))
            : exportColors.map((color, index) => ({
                  // The carrier prints in clear filament, whatever filament shares its preview color.
                  color: colorKeys[index] === FLAT_PAINT_CARRIER_GROUP ? undefined : color,
                  materialKey: colorKeys[index],
              }));
    applySlicerPresetLinks(projectSettings, {
        process: presetLinks.process,
        printer: presetLinks.printer,
        filaments: applyFilamentSlicerSettings(
            projectSettings,
            slicerSettingsForSlots(slots, options?.filaments ?? []),
            presetLinks.filament
        ),
    });
    if (!presetLinks.printer) applyGenericPrinterSettings(projectSettings);
    if (swapPauses) {
        // Without a linked preset: M600 runs until the user picks their printer, whose own pause
        // G-code then takes over, and Bambu Studio's command line stops working on its own
        // project without a process name.
        if (!presetLinks.printer) projectSettings.machine_pause_gcode = 'M600';
        if (!presetLinks.process) projectSettings.print_settings_id = 'Kromacut';
    }

    // Build object resources in chunks: each chunk is encoded and compressed
    // into the package as soon as it fills, then dropped.
    const modelXml = pkg.beginModel();
    onModelEntry(modelXml);
    const xmlEncoder = new TextEncoder();
    let currentChunkParts: string[] = [];
    let currentChunkLength = 0;
    const XML_CHUNK_SIZE = 8 * 1024 * 1024;

    const flushXmlChunk = () => {
        if (currentChunkLength === 0) return;
        modelXml.write(xmlEncoder.encode(currentChunkParts.join('')));
        currentChunkParts = [];
        currentChunkLength = 0;
    };

    const write = (str: string) => {
        currentChunkParts.push(str);
        currentChunkLength += str.length;
        if (currentChunkLength >= XML_CHUNK_SIZE) {
            flushXmlChunk();
        }
    };

    // A long run of mesh rows goes to the package as numbers; a short one joins the text around it.
    const ROWS_PER_WRITE = 16384;
    const MIN_ROWS = 256;
    const writeRows = (rows: MeshRows) => {
        if (rows.values.length < 3 * MIN_ROWS) {
            write(meshRowsXml(rows));
            return;
        }
        flushXmlChunk();
        modelXml.writeRows(rows);
    };

    // IDs: 1 = BaseMaterials, 2..N = Objects
    const baseMatId = 1;
    let nextId = 2;

    const toCoordUnits = (n: number) => Math.round(n * COORD_SCALE);
    // XY extent of every written vertex, in coordinate units, to place the model on the plate.
    const plateBounds = emptyPlateBounds();

    // Transformed attribute vertex
    const v = new Float64Array(3);

    // The model's top, in coordinate units, and its triangles.
    let modelTop = 0;
    let modelTriangles = 0;

    // Store IDs of generated mesh objects to group them later
    const componentIds: number[] = [];
    // Store metadata for model_settings.config
    const componentMeta: { id: number; name: string; colorIdx: number }[] = [];

    // Header and BaseMaterials
    let header = `<?xml version="1.0" encoding="UTF-8"?>
${modelStartTag('xmlns:Kromacut="https://github.com/vycdev/Kromacut"')}
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <metadata name="Application">${swapPauses || presetLinks.printer ? BAMBU_APPLICATION : APPLICATION}</metadata>
`;
    if (options?.smoothMeshingStrength !== undefined) {
        header += ` <metadata name="Kromacut:SmoothMeshingStrength">${options.smoothMeshingStrength}</metadata>
`;
    }
    if (options?.layerHeight !== undefined) {
        header += ` <metadata name="slic3rpe:layer_height">${options.layerHeight}</metadata>
`;
    }
    if (options?.firstLayerHeight !== undefined) {
        header += ` <metadata name="slic3rpe:first_layer_height">${options.firstLayerHeight}</metadata>
`;
    }
    header += ` <resources>
`;

    // Write Base Materials if we have any
    if (colors.length > 0) {
        header += `  <basematerials id="${baseMatId}">
`;
        for (const hex of colors) {
            header += `   <base name="${hex}" displaycolor="#${hex}FF" />
`;
        }
        header += `  </basematerials>
`;
    }

    write(header);

    // Yield every N vertices/triangles to allow GC and UI updates
    const YIELD_EVERY = 100000;
    let opsSinceYield = 0;

    // Progress tracking
    const totalGroups = groups.length;
    // Mesh serialization and its compression own the first 80%, after any
    // export solids the model built; finishing the package owns the last 20%.
    const meshProgressStart = buildsExportMeshes ? exportBuildSpan() : 0;
    const reportMeshProgress = (groupIdx: number, meshFrac: number) => {
        if (!onProgress) return;
        reportProgress(exportMeshProgress(groupIdx, totalGroups, meshFrac, meshProgressStart));
    };

    for (let i = 0; i < groups.length; i++) {
        const group = groups[i];
        const overrideHex = group.overrideHex;
        const matIdx = getMaterialIndex(group.meshes[0], overrideHex, group.materialKey);
        const objectId = nextId++;
        componentIds.push(objectId);

        const hex = groupHex(group.meshes[0], overrideHex);
        const objectName = group.partName ?? `Layer ${i + 1} (#${hex})`;
        // Use nozzle index from userData when present (multi-head: set by ThreeDView
        // from the DP nozzle-assignment result).  Fall back to color-order index for
        // single-head and spatial-variance paths.
        const rawNozzle = group.meshes[0].headIndex ?? matIdx + 1;
        // In multi-head mode clamp to [1, N] — a part referencing nozzle > N would
        // cause an out-of-bounds vector access in OrcaSlicer.
        const nozzleIdx = N >= 2 ? Math.max(1, Math.min(rawNozzle, N)) : rawNozzle;
        componentMeta.push({
            id: objectId,
            name: objectName,
            colorIdx: nozzleIdx,
        });

        const writeMeshGroupObject = async (
            groupMeshes: ExportMesh[],
            meshObjectId: number,
            meshName: string,
            progressStart: number,
            progressSpan: number
        ) => {
            write(`<object id="${meshObjectId}" p:UUID="${randomUuid()}" pid="${baseMatId}" pindex="${matIdx}" type="model" name="${escapeXmlAttribute(meshName)}">
`);
            write(` <mesh>
`);
            const phaseProgress = (value: number) =>
                progressInSpan(progressStart, progressSpan, value);
            // Geometry made at export takes about as long as writing it.
            const LOAD_SHARE = groupMeshes.some((mesh) => mesh.loadGeometry) ? 0.5 : 0;
            const writePhase = (value: number) =>
                phaseProgress(LOAD_SHARE + (1 - LOAD_SHARE) * value);
            const COLLECT_START = phaseProgress(0);
            const COLLECT_END = writePhase(0.42);
            const VERTEX_WRITE_END = writePhase(0.68);
            const TRIANGLE_WRITE_END = writePhase(1);

            // Shared output buffers for the whole object. Vertex welding is
            // reset per member mesh so each member stays an independent
            // closed shell inside the exported object.
            let exportVertexCoords = new Float64Array(3 * 1024);
            let exportVertexLength = 0;
            const pushExportVertex = (x: number, y: number, z: number) => {
                if (exportVertexLength + 3 > exportVertexCoords.length) {
                    const grown = new Float64Array(exportVertexCoords.length * 2);
                    grown.set(exportVertexCoords);
                    exportVertexCoords = grown;
                }
                exportVertexCoords[exportVertexLength++] = x;
                exportVertexCoords[exportVertexLength++] = y;
                exportVertexCoords[exportVertexLength++] = z;
            };
            const triangleChunks: TriangleIndexChunk[] = [];
            const TRIANGLE_CHUNK_INDICES = 300000;
            let currentTriangleChunk = new Uint32Array(TRIANGLE_CHUNK_INDICES);
            let currentTriangleChunkLength = 0;
            let exportTriangleCount = 0;

            const flushTriangleChunk = () => {
                if (currentTriangleChunkLength === 0) return;
                triangleChunks.push({
                    data: currentTriangleChunk,
                    length: currentTriangleChunkLength,
                });
                currentTriangleChunk = new Uint32Array(TRIANGLE_CHUNK_INDICES);
                currentTriangleChunkLength = 0;
            };

            const pushExportTriangle = (v1: number, v2: number, v3: number) => {
                if (currentTriangleChunkLength + 3 > currentTriangleChunk.length) {
                    flushTriangleChunk();
                }

                currentTriangleChunk[currentTriangleChunkLength++] = v1;
                currentTriangleChunk[currentTriangleChunkLength++] = v2;
                currentTriangleChunk[currentTriangleChunkLength++] = v3;
                exportTriangleCount++;
            };

            const addExportTriangleByIndex = (v1: number, v2: number, v3: number) => {
                if (v1 < 0 || v2 < 0 || v3 < 0 || v1 === v2 || v2 === v3 || v1 === v3) {
                    return;
                }

                const p1 = v1 * 3;
                const p2 = v2 * 3;
                const p3 = v3 * 3;
                const abx = exportVertexCoords[p2] - exportVertexCoords[p1];
                const aby = exportVertexCoords[p2 + 1] - exportVertexCoords[p1 + 1];
                const abz = exportVertexCoords[p2 + 2] - exportVertexCoords[p1 + 2];
                const acx = exportVertexCoords[p3] - exportVertexCoords[p1];
                const acy = exportVertexCoords[p3 + 1] - exportVertexCoords[p1 + 1];
                const acz = exportVertexCoords[p3 + 2] - exportVertexCoords[p1 + 2];
                const crossX = aby * acz - abz * acy;
                const crossY = abz * acx - abx * acz;
                const crossZ = abx * acy - aby * acx;

                if (crossX === 0 && crossY === 0 && crossZ === 0) {
                    return;
                }

                pushExportTriangle(v1, v2, v3);
            };

            const memberCount = groupMeshes.length;
            const collectSpan = COLLECT_END - COLLECT_START;

            for (let memberIdx = 0; memberIdx < memberCount; memberIdx++) {
                const mesh = groupMeshes[memberIdx];
                const memberStart = COLLECT_START + (collectSpan * memberIdx) / memberCount;
                // A member made at export loads in the first part of its span.
                const load = mesh.loadGeometry;
                const memberLoadSpan = load ? (LOAD_SHARE * progressSpan) / memberCount : 0;
                const memberCollectStart = memberStart + memberLoadSpan;
                const memberCollectSpan = collectSpan / memberCount - memberLoadSpan;
                const reportCollect = (fraction: number) => {
                    reportMeshProgress(
                        i,
                        progressInSpan(memberCollectStart, memberCollectSpan, fraction)
                    );
                };
                const source: {
                    positions: ArrayLike<number>;
                    indices?: ArrayLike<number>;
                    itemSize?: number;
                } | null = load
                    ? {
                          ...(await load((fraction) =>
                              reportMeshProgress(
                                  i,
                                  progressInSpan(memberStart, memberLoadSpan, fraction)
                              )
                          )),
                          itemSize: 3,
                      }
                    : mesh.attribute || !mesh.positions
                      ? null
                      : {
                            positions: mesh.positions,
                            indices: mesh.indices,
                            itemSize: mesh.itemSize,
                        };
                const matrix = meshMatrix(mesh.matrix);
                if (load && !source?.indices) {
                    throw new Error('Export geometry loader returned no indices');
                }

                // Per-member welding map. Voxel surfaces retain their indexed fans
                // even when separate sheets touch at identical coordinates.
                const exportVertexMap = new Map<string, number>();

                const addCoordVertex = (
                    coordX: number,
                    coordY: number,
                    coordZ: number,
                    sourceIndex?: number
                ) => {
                    // A source index is seen once: its caller caches the result.
                    if (sourceIndex !== undefined) {
                        pushExportVertex(coordX, coordY, coordZ);
                        return exportVertexLength / 3 - 1;
                    }
                    const key = `${coordX},${coordY},${coordZ}`;
                    let exportIndex = exportVertexMap.get(key);

                    if (exportIndex === undefined) {
                        exportIndex = exportVertexLength / 3;
                        exportVertexMap.set(key, exportIndex);
                        pushExportVertex(coordX, coordY, coordZ);
                    }

                    return exportIndex;
                };

                if (source?.indices) {
                    const positions = source.positions;
                    const indices = source.indices;
                    // Keep the multi-head and merged slab meshers' vertex
                    // indexing instead of re-welding by coordinate.
                    const preserveVertexIndices = mesh.preserveVertexIndices === true;
                    const itemSize = source.itemSize ?? 3;
                    const matrixElements = matrix;
                    const sourceVertexCount = Math.floor(positions.length / itemSize);
                    const sourceTriangleCount = Math.floor(indices.length / 3);
                    const sourceToExportVertex = new Int32Array(sourceVertexCount);
                    sourceToExportVertex.fill(-1);

                    const getSourceExportVertex = (sourceIndex: number) => {
                        if (
                            !Number.isInteger(sourceIndex) ||
                            sourceIndex < 0 ||
                            sourceIndex >= sourceVertexCount
                        ) {
                            return -1;
                        }

                        const cached = sourceToExportVertex[sourceIndex];
                        if (cached !== -1) {
                            return cached >= 0 ? cached : -1;
                        }

                        const sourceOffset = sourceIndex * itemSize;
                        const x = positions[sourceOffset];
                        const y = positions[sourceOffset + 1];
                        const z = positions[sourceOffset + 2];

                        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
                            sourceToExportVertex[sourceIndex] = -2;
                            return -1;
                        }

                        const transformedX =
                            matrixElements[0] * x +
                            matrixElements[4] * y +
                            matrixElements[8] * z +
                            matrixElements[12];
                        const transformedY =
                            matrixElements[1] * x +
                            matrixElements[5] * y +
                            matrixElements[9] * z +
                            matrixElements[13];
                        const transformedZ =
                            matrixElements[2] * x +
                            matrixElements[6] * y +
                            matrixElements[10] * z +
                            matrixElements[14];

                        const exportIndex = addCoordVertex(
                            toCoordUnits(transformedX),
                            toCoordUnits(transformedY),
                            toCoordUnits(transformedZ),
                            preserveVertexIndices ? sourceIndex : undefined
                        );

                        sourceToExportVertex[sourceIndex] = exportIndex;
                        return exportIndex;
                    };

                    for (let j = 0; j < sourceTriangleCount; j++) {
                        addExportTriangleByIndex(
                            getSourceExportVertex(indices[j * 3]),
                            getSourceExportVertex(indices[j * 3 + 1]),
                            getSourceExportVertex(indices[j * 3 + 2])
                        );

                        opsSinceYield++;
                        if (opsSinceYield > YIELD_EVERY) {
                            opsSinceYield = 0;
                            reportCollect(
                                sourceTriangleCount > 0 ? (j + 1) / sourceTriangleCount : 1
                            );
                            await yieldToEventLoop();
                        }
                    }
                } else {
                    // A plain geometry, read through its attributes as three.js would.
                    const pos = mesh.positions ?? [];
                    const index = mesh.indices;
                    const getExportVertex = (vertexIndex: number) => {
                        const offset = vertexIndex * 3;
                        applyMatrix4ToPoint(
                            matrix,
                            pos[offset],
                            pos[offset + 1],
                            pos[offset + 2],
                            v
                        );
                        return addCoordVertex(
                            toCoordUnits(v[0]),
                            toCoordUnits(v[1]),
                            toCoordUnits(v[2])
                        );
                    };

                    const addAttributeTriangle = (a: number, b: number, c: number) => {
                        addExportTriangleByIndex(
                            getExportVertex(a),
                            getExportVertex(b),
                            getExportVertex(c)
                        );
                    };

                    if (index) {
                        const elementCount = index.length;
                        for (let j = 0; j < elementCount; j += 3) {
                            addAttributeTriangle(index[j], index[j + 1], index[j + 2]);
                            opsSinceYield++;
                            if (opsSinceYield > YIELD_EVERY) {
                                opsSinceYield = 0;
                                reportCollect((j + 3) / elementCount);
                                await yieldToEventLoop();
                            }
                        }
                    } else {
                        const elementCount = Math.floor(pos.length / 3);
                        for (let j = 0; j < elementCount; j += 3) {
                            addAttributeTriangle(j, j + 1, j + 2);
                            opsSinceYield++;
                            if (opsSinceYield > YIELD_EVERY) {
                                opsSinceYield = 0;
                                reportCollect((j + 3) / elementCount);
                                await yieldToEventLoop();
                            }
                        }
                    }
                }

                exportVertexMap.clear();
            }

            flushTriangleChunk();
            reportMeshProgress(i, COLLECT_END);

            write(`  <vertices>
`);

            for (let j = 0; j < exportVertexLength; j += 3) {
                addPlatePoint(plateBounds, exportVertexCoords[j], exportVertexCoords[j + 1]);
                if (exportVertexCoords[j + 2] > modelTop) modelTop = exportVertexCoords[j + 2];
            }
            for (let j = 0; j < exportVertexLength; j += 3 * ROWS_PER_WRITE) {
                const end = Math.min(exportVertexLength, j + 3 * ROWS_PER_WRITE);
                writeRows({ kind: 'vertices', values: exportVertexCoords.subarray(j, end) });
                opsSinceYield += (end - j) / 3;
                if (opsSinceYield > YIELD_EVERY) {
                    opsSinceYield = 0;
                    reportMeshProgress(
                        i,
                        progressInSpan(
                            COLLECT_END,
                            VERTEX_WRITE_END - COLLECT_END,
                            end / exportVertexLength
                        )
                    );
                    await yieldToEventLoop();
                }
            }
            reportMeshProgress(i, VERTEX_WRITE_END);
            write(`  </vertices>
`);
            write(`  <triangles>
`);
            modelTriangles += exportTriangleCount;

            let trianglesWritten = 0;
            for (const chunk of triangleChunks) {
                for (let j = 0; j < chunk.length; j += 3 * ROWS_PER_WRITE) {
                    const end = Math.min(chunk.length, j + 3 * ROWS_PER_WRITE);
                    writeRows({ kind: 'triangles', values: chunk.data.subarray(j, end) });
                    trianglesWritten += (end - j) / 3;
                    opsSinceYield += (end - j) / 3;
                    if (opsSinceYield > YIELD_EVERY) {
                        opsSinceYield = 0;
                        reportMeshProgress(
                            i,
                            progressInSpan(
                                VERTEX_WRITE_END,
                                TRIANGLE_WRITE_END - VERTEX_WRITE_END,
                                trianglesWritten / exportTriangleCount
                            )
                        );
                        await yieldToEventLoop();
                    }
                }
            }
            reportMeshProgress(i, TRIANGLE_WRITE_END);

            write(`  </triangles>
`);
            write(` </mesh>
`);
            write(`</object>
`);
            exportVertexCoords = new Float64Array(0);
            exportVertexLength = 0;
            triangleChunks.length = 0;
            currentTriangleChunk = new Uint32Array(0);
        };

        await writeMeshGroupObject(group.meshes, objectId, objectName, 0, 1);
    }

    // Assembly Object
    const assemblyId = nextId++;
    const assemblyUuid = randomUuid();
    write(`<object id="${assemblyId}" p:UUID="${assemblyUuid}" type="model" name="Kromacut Model">
`);
    write(` <components>
`);
    for (const id of componentIds) {
        const compUuid = randomUuid();
        write(`  <component objectid="${id}" p:UUID="${compUuid}" />
`);
    }
    write(` </components>
`);
    write(`</object>
`);

    write(` </resources>
`);
    write(` <build p:UUID="${randomUuid()}">
`);
    const placement = platePlacement({
        minX: plateBounds.minX / COORD_SCALE,
        maxX: plateBounds.maxX / COORD_SCALE,
        minY: plateBounds.minY / COORD_SCALE,
        maxY: plateBounds.maxY / COORD_SCALE,
    });
    write(`<item objectid="${assemblyId}" p:UUID="${randomUuid()}" transform="${translationTransform(placement.x, placement.y)}" />
`);
    write(` </build>
`);
    write(`</model>`);

    flushXmlChunk();
    modelXml.close();
    reportProgress(exportZipProgress(0));
    options?.onZipProgress?.({ percent: 0, currentFile: null });

    // Generate Metadata/model_settings.config
    // This is required for Bambu Studio / Orca Slicer / Creality Print to correctly identify
    // the multipart object structure and assign names/settings, avoiding the "profile selection" prompt
    // and enabling correct color assignment visualization.
    const modelSettings = modelSettingsXml(
        modelSettingsObjectXml(
            assemblyId,
            'Kromacut Model',
            1,
            componentMeta
                .map((comp) =>
                    modelSettingsPartXml({ id: comp.id, name: comp.name, extruder: comp.colorIdx })
                )
                .join(''),
            // Without a linked process, picking a printer loads its default process, whose layer
            // height can skip a whole filament.
            presetLinks.process && !swapPauses
                ? undefined
                : { layer_height: projectSettings.layer_height as string }
        ),
        plateXml([assemblyId], thumbnails ? PLATE_THUMBNAIL_PATH : undefined),
        ` <assemble>
  <assemble_item object_id="${assemblyId}" instance_id="0" transform="1 0 0 0 1 0 0 0 1 110 110 0" offset="0 0 0" />
 </assemble>
`
    );

    pkg.addMetadata('model_settings.config', modelSettings);

    pkg.addMetadata('kromacut.config', KROMACUT_CONFIG);
    pkg.addMetadata('project_settings.config', JSON.stringify(projectSettings, null, 4));

    for (const file of metadataFiles) {
        pkg.addMetadata(file.name, file.content);
    }

    // Manual head-swap pauses (multi-head Head Schedule), one PausePrint marker
    // per swap layer at that layer's print_z.
    const lhVal = Number(projectSettings.layer_height) || 0.2;
    const flVal = Number(projectSettings.initial_layer_print_height) || lhVal;
    const customGcodeXml = customGcodePerLayerXml(options?.swapLayers ?? [], lhVal, flVal);
    if (customGcodeXml) pkg.addMetadata('custom_gcode_per_layer.xml', customGcodeXml);
    if (swapPauses) {
        // A swap above the model has no layer to stop at; slicers would stop at the top one.
        const swaps = swapPauses.swaps.filter(
            ({ layer }) =>
                layer >= 2 && layerPrintZ(layer - 1, lhVal, flVal) < modelTop / COORD_SCALE - 1e-4
        );
        const pausesXml = orcaPausesXml(swaps, lhVal, flVal);
        if (pausesXml) pkg.addMetadata('custom_gcode_per_layer.xml', pausesXml);
        pkg.addMetadata(PRUSA_CONFIG, '');
        pkg.addMetadata(
            PRUSA_MODEL_CONFIG,
            prusaModelConfigXml(componentIds[0], 'Kromacut Model', modelTriangles, lhVal)
        );
        pkg.addMetadata(PRUSA_SWAPS, prusaColorChangesXml(swaps, lhVal, flVal));
    }

    if (thumbnails && imageRows) {
        // PNG data is already deflated, so it is stored as is.
        pkg.addMetadata(metadataName(THUMBNAIL_PATH), thumbnails.large, { store: true });
        pkg.addMetadata(metadataName(PLATE_THUMBNAIL_PATH), thumbnails.large, { store: true });
        pkg.addMetadata(metadataName(PLATE_SMALL_THUMBNAIL_PATH), thumbnails.small, {
            store: true,
        });
        await writeSourceImage(pkg, imageRows, thumbnails.opaque, (fraction) => {
            reportProgress(exportZipProgress(0.95 * fraction));
            options?.onZipProgress?.({ percent: 95 * fraction, currentFile: SOURCE_IMAGE_PATH });
        });
    }

    const blob = pkg.finish();
    options?.onZipProgress?.({ percent: 100, currentFile: null });
    reportProgress(exportZipProgress(1));
    return blob;
}

/**
 * Streams the full-size image into the archive, read again a band at a time
 * so the pixels aren't held while the geometry is written. The image isn't a
 * relationship target, so if it fails part-way the entry is dropped and the
 * rest of the 3MF is kept as it is.
 */
async function writeSourceImage(
    pkg: Package3mfWriter,
    source: RgbaRowSource,
    opaque: boolean,
    onProgress: (fraction: number) => void
) {
    const entry = pkg.beginMetadata(metadataName(SOURCE_IMAGE_PATH), { store: true });
    try {
        await writePng(source, (bytes) => entry.write(bytes), { opaque, onProgress });
        entry.close();
    } catch (err) {
        entry.abort();
        console.warn('3MF export: left out the full-size source image', err);
    }
}
