import * as THREE from 'three';
import { MINIMAL_PROJECT_SETTINGS, KROMACUT_CONFIG } from './slicerDefaults.ts';
import {
    clampProgress,
    exportBuildProgress,
    exportBuildSpan,
    exportMeshProgress,
    exportZipProgress,
    progressInSpan,
} from './progress.ts';
import { normalizeHexColor } from './colorUtils.ts';
import { escapeXmlAttribute } from './xml.ts';
import { StreamingZipWriter } from './zipWriter.ts';
import {
    encodePng,
    fitImageToSquare,
    fitImageToSquareAsync,
    toRowSource,
    writePng,
    type RgbaPixels,
    type RgbaRowSource,
} from './png.ts';
import type { SmoothMeshingStrength } from '../types';

export interface Export3MFOptions {
    layerHeight?: number;
    firstLayerHeight?: number;
    smoothMeshingStrength?: SmoothMeshingStrength;
    layerFilamentColors?: string[]; // Optional per-layer filament colors (hex) for export
    /**
     * Number of physical nozzles on the target printer (e.g. 3 for a 3-head U1).
     * When set, the 3MF declares exactly N nozzle_diameter entries and part extruder
     * values are clamped to [1, N].  Orca must have a matching N-nozzle printer profile
     * selected (e.g. Snapmaker U1) or it will crash on import.
     * When omitted, falls back to AMS-style: single nozzle_diameter, K filament slots.
     */
    extruderCount?: number;
    /**
     * Printer layers (1-based) where the print must pause so the operator can swap the
     * filament loaded on the heads — i.e. the multi-head "Head Schedule" swap checkpoints.
     * Each becomes a PausePrint marker in Metadata/custom_gcode_per_layer.xml at the
     * layer's print_z, so OrcaSlicer inserts a pause (machine_pause_gcode / M600) at the
     * start of that layer. Without these, Orca treats every head as one fixed filament for
     * the whole print and silently drops the mid-print swaps.
     */
    swapLayers?: { layer: number; color?: string }[];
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
     * root's {@link KROMACUT_SOURCE_IMAGE} source is used, if it has one;
     * `null` leaves the image out.
     */
    sourceImage?: RgbaPixels | null;
}

/** Root `userData` key for the {@link RgbaRowSource} of the image the model was built from. */
export const KROMACUT_SOURCE_IMAGE = 'kromacutSourceImage';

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
        ...[
            SOURCE_IMAGE_PATH,
            THUMBNAIL_PATH,
            PLATE_THUMBNAIL_PATH,
            PLATE_SMALL_THUMBNAIL_PATH,
        ].map((path) => path.slice('Metadata/'.length)),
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
    root: THREE.Object3D,
    option: Export3MFOptions['sourceImage']
): RgbaRowSource | null {
    if (option === null) return null;
    const pixels =
        option ?? (root.userData as Record<string, unknown> | undefined)?.[KROMACUT_SOURCE_IMAGE];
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

type ExportGeometrySource = {
    positions: ArrayLike<number>;
    indices?: ArrayLike<number>;
    itemSize?: number;
};

/**
 * Root `userData` key for a function that returns the meshes to export in
 * place of the root's own preview meshes, in the root's local coordinates.
 * Slab layouts preview one part per color class but export merged slabs.
 * The function reports how far it has got, from 0 to 1.
 */
export const KROMACUT_BUILD_EXPORT_MESHES = 'kromacutBuildExportMeshes';
export type BuildExportMeshes = (onProgress?: (fraction: number) => void) => Promise<THREE.Mesh[]>;

/**
 * Mesh `userData` key for a function that makes the mesh's export geometry
 * when its object is written, reporting progress from 0 to 1. The geometry is
 * dropped once written, so only one such mesh is in memory at a time. These
 * meshes need `kromacutFilamentHex`.
 */
export const KROMACUT_LOAD_EXPORT_GEOMETRY = 'kromacutLoadExportGeometry';
export type LoadExportGeometry = (
    onProgress?: (fraction: number) => void
) => Promise<{ positions: ArrayLike<number>; indices: ArrayLike<number> }>;

function exportGeometryLoader(mesh: THREE.Mesh): LoadExportGeometry | undefined {
    const load = (mesh.userData as Record<string, unknown> | undefined)?.[
        KROMACUT_LOAD_EXPORT_GEOMETRY
    ];
    return typeof load === 'function' ? (load as LoadExportGeometry) : undefined;
}

/**
 * Meshes tagged with the same `userData.kromacutExportGroup` key are merged
 * into a single 3MF object (used by Flat Paint to export one object per
 * physical filament). Untagged meshes keep the one-object-per-mesh behavior.
 */
interface ExportMeshGroup {
    meshes: THREE.Mesh[];
    overrideHex?: string;
    materialKey?: string;
    partName?: string;
}

function getKromacutExportGeometry(geometry: THREE.BufferGeometry): ExportGeometrySource | null {
    const source = geometry.userData?.kromacutExportGeometry as ExportGeometrySource | undefined;
    if (!source?.positions || !source.indices) return null;
    return {
        positions: source.positions,
        indices: source.indices,
        itemSize: source.itemSize ?? 3,
    };
}

function readMeshUserDataString(mesh: THREE.Mesh, key: string): string | undefined {
    const value = (mesh.userData as Record<string, unknown> | undefined)?.[key];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = (Math.random() * 16) | 0,
            v = c == 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export async function exportObjectTo3MFBlob(
    root: THREE.Object3D,
    options?: Export3MFOptions
): Promise<Blob> {
    const metadataFiles = options?.metadataFiles ?? [];
    const metadataNames = new Set<string>();
    for (const file of metadataFiles) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(file.name)) {
            throw new Error(`Invalid 3MF metadata filename: ${file.name}`);
        }
        if (
            !/^[A-Za-z0-9][A-Za-z0-9.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9.+-]{0,126}$/.test(
                file.contentType
            )
        ) {
            throw new Error(`Invalid 3MF metadata content type: ${file.contentType}`);
        }
        if (RESERVED_METADATA_NAMES.has(file.name.toLowerCase())) {
            throw new Error(`Reserved 3MF metadata filename: ${file.name}`);
        }
        if (metadataNames.has(file.name)) {
            throw new Error(`Duplicate 3MF metadata filename: ${file.name}`);
        }
        metadataNames.add(file.name);
    }

    // The thumbnails are made now, because the package relationships that
    // point at them come first; the full image is read again at the end. An
    // image that can't be read for the thumbnails is left out altogether.
    const imageRows = sourceImageRows(root, options?.sourceImage);
    const thumbnails = await makeThumbnails(imageRows);

    // [Content_Types].xml
    const metadataContentTypes = metadataFiles
        .map(
            (file) =>
                ` <Override PartName="/Metadata/${file.name}" ContentType="${file.contentType}"/>`
        )
        .join('\n');
    const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="config" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="xml" ContentType="application/xml"/>
${metadataContentTypes}${metadataContentTypes ? '\n' : ''}</Types>`;
    // Each part is compressed as it is written, so the model XML never has to
    // exist whole in memory, and Zip64 keeps a model over 4 GB readable.
    const zip = new StreamingZipWriter({ level: 1 });
    zip.addFile('[Content_Types].xml', contentTypes);

    // _rels/.rels
    // The package thumbnail comes from the OPC spec; Bambu Studio and Orca
    // forks read the cover relationships, as in the projects they save.
    const thumbnailRels = thumbnails
        ? ` <Relationship Target="/${THUMBNAIL_PATH}" Id="rel2" Type="${OPC_THUMBNAIL_RELATIONSHIP}"/>
 <Relationship Target="/${PLATE_THUMBNAIL_PATH}" Id="rel3" Type="${BAMBU_COVER_MIDDLE_RELATIONSHIP}"/>
 <Relationship Target="/${PLATE_SMALL_THUMBNAIL_PATH}" Id="rel4" Type="${BAMBU_COVER_SMALL_RELATIONSHIP}"/>
`
        : '';
    const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
 <Relationship Target="/Metadata/model_settings.config" Id="rel1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
${thumbnailRels}</Relationships>`;
    zip.addDirectory('_rels/');
    zip.addFile('_rels/.rels', rels);

    const onProgress = options?.onProgress;
    const reportProgress = (value: number) => {
        onProgress?.(clampProgress(value));
    };

    // Collect generated meshes. Preview range controls may hide layers in the scene,
    // but exports must still include every generated physical layer.
    const meshes: THREE.Mesh[] = [];
    root.updateMatrixWorld(true);
    const buildExportMeshes = (root.userData as Record<string, unknown> | undefined)?.[
        KROMACUT_BUILD_EXPORT_MESHES
    ];
    const buildsExportMeshes = typeof buildExportMeshes === 'function';
    if (buildsExportMeshes) {
        // The model supplies its own export geometry, placed like its preview.
        const holder = new THREE.Group();
        holder.matrixAutoUpdate = false;
        holder.matrix.copy(root.matrixWorld);
        const built = await (buildExportMeshes as BuildExportMeshes)((fraction) =>
            reportProgress(exportBuildProgress(fraction))
        );
        for (const mesh of built) holder.add(mesh);
        holder.updateMatrixWorld(true);
        meshes.push(...(holder.children as THREE.Mesh[]));
    } else {
        root.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
                const m = obj as THREE.Mesh;
                if (m.geometry) {
                    meshes.push(m);
                }
            }
        });
    }

    if (meshes.length === 0) throw new Error('No meshes to export');

    // Group meshes into exported objects (see ExportMeshGroup).
    const groups: ExportMeshGroup[] = [];
    const groupByKey = new Map<string, ExportMeshGroup>();

    meshes.forEach((mesh, meshIndex) => {
        const groupKey = readMeshUserDataString(mesh, 'kromacutExportGroup');
        const meshHex = readMeshUserDataString(mesh, 'kromacutFilamentHex');
        const materialKey = readMeshUserDataString(mesh, 'kromacutMaterialKey');
        const meshName = readMeshUserDataString(mesh, 'kromacutPartName');

        if (groupKey) {
            if (!meshHex) {
                throw new Error(`Export group "${groupKey}" is missing kromacutFilamentHex`);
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
                throw new Error(`Export group "${groupKey}" contains multiple filament colors`);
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

    // Collect materials (colors)
    // We map hex string -> index in basematerials
    const colorMap = new Map<string, number>();
    const colors: string[] = [];

    const normalizeHex = (hex?: string): string | null => {
        const normalized = normalizeHexColor(hex, '');
        return normalized ? normalized.slice(1) : null;
    };

    const getMaterialIndex = (
        material: THREE.Material | THREE.Material[],
        overrideHex?: string,
        materialKey?: string
    ): number => {
        const mat = Array.isArray(material) ? material[0] : material;
        let hex = normalizeHex(overrideHex) || 'FFFFFF';
        if (!overrideHex && 'color' in mat && (mat as THREE.MeshStandardMaterial).color) {
            hex = (mat as THREE.MeshStandardMaterial).color.getHexString().toUpperCase();
        }
        const mapKey = materialKey ? `${materialKey}:${hex}` : hex;
        if (!colorMap.has(mapKey)) {
            colorMap.set(mapKey, colors.length);
            colors.push(hex);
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
        getMaterialIndex(group.meshes[0].material, group.overrideHex, group.materialKey);
        if (options?.extruderCount) {
            const ni = typeof group.meshes[0].userData?.nozzleIndex === 'number'
                ? group.meshes[0].userData.nozzleIndex : null;
            if (ni !== null && !nozzleRepColor.has(ni)) {
                const overrideHex = group.overrideHex;
                const mat = Array.isArray(group.meshes[0].material)
                    ? group.meshes[0].material[0]
                    : group.meshes[0].material;
                let hex = normalizeHex(overrideHex) || 'FFFFFF';
                if (!overrideHex && 'color' in mat && (mat as THREE.MeshStandardMaterial).color) {
                    hex = (mat as THREE.MeshStandardMaterial).color.getHexString().toUpperCase();
                }
                nozzleRepColor.set(ni, hex);
            }
        }
    }

    // Prepare Project Settings (Minimal)
    const projectSettings = { ...MINIMAL_PROJECT_SETTINGS };

    // Apply user options
    if (options?.layerHeight) {
        projectSettings.layer_height = options.layerHeight.toString();
    }
    if (options?.firstLayerHeight) {
        projectSettings.initial_layer_print_height = options.firstLayerHeight.toString();
    }

    // Apply Colors/Filaments
    // Ensure we have at least one color if none found (fallback to white)
    const exportColors = colors.length > 0 ? colors : ['FFFFFF'];

    // Helper to expand arrays to match color count
    const expand = (val: string, count: number) => Array(count).fill(val);

    const N = options?.extruderCount ?? 0;
    if (N >= 2) {
        // Multi-head (true multi-nozzle, e.g. Snapmaker U1): exactly N slots.
        // Orca requires nozzle_diameter.length == extruder count in the loaded printer
        // profile — the user must select a matching N-nozzle profile before importing.
        projectSettings.filament_colour = Array.from({ length: N }, (_, k) =>
            '#' + (nozzleRepColor.get(k + 1) ?? 'FFFFFF')
        );
        projectSettings.filament_type = expand('PLA', N);
        projectSettings.filament_settings_id = expand('Generic PLA @Kromacut 0.4 nozzle', N);
        projectSettings.filament_vendor = expand('Generic', N);
        projectSettings.nozzle_diameter = expand('0.4', N);
        // Declare N filaments' diameter. OrcaSlicer derives the *filament count* from
        // filament_diameter.length (PresetBundle::validate_presets / project load), NOT
        // from filament_colour. Our filament presets ("Generic PLA @Kromacut…") don't
        // resolve to a system preset, so any per-filament array we omit defaults to a
        // single element. If filament_diameter is length 1 while filament_colour/
        // filament_map are length N, Orca builds one filament slot but multi-extruder
        // slicing indexes per-filament vector<double>s by filament id 1..N-1 → an
        // out-of-bounds std::vector::operator[] assertion that aborts the slice. Emitting
        // it at length N makes Orca build N slots and expand the other arrays to match.
        (projectSettings as Record<string, unknown>).filament_diameter = expand('1.75', N);
        // Declare every per-*extruder* setting at length N for the same reason.
        //
        // Our printer preset ("Kromacut 0.4 nozzle") also doesn't resolve to a system
        // preset, so Orca builds a self-defined N-extruder printer from these project
        // settings. nozzle_diameter (length N) makes Orca treat it as an N-extruder
        // printer, but every other per-extruder array we omit stays at its length-1
        // default — and both project load (Tab::switch_excluder → extruder_type[k]) and
        // slicing index those by extruder id 1..N-1, hitting a std::vector::operator[]
        // out-of-bounds abort. We emit the full per-extruder key set
        // (PrintConfigDef::m_extruder_option_keys + nozzle_volume_type) at length N.
        // Values are generic 0.4 mm direct-drive defaults — the print itself is governed
        // by the user's selected printer profile; these only need to be present and the
        // right length. Serialization matches Orca's profile JSON: enums as labels, bools
        // as "1"/"0", points as "0x0".
        const perExtruderDefaults: Record<string, string> = {
            // floats / percents
            min_layer_height: '0.08',
            max_layer_height: '0.3',
            extruder_printable_height: projectSettings.printable_height ?? '300',
            nozzle_volume: '0',
            retraction_length: '0.8',
            z_hop: '0.4',
            travel_slope: '3',
            retract_lift_above: '0',
            retract_lift_below: '0',
            retraction_speed: '30',
            deretraction_speed: '30',
            retract_before_wipe: '0%',
            retract_restart_extra: '0',
            retraction_minimum_travel: '1',
            wipe_distance: '1',
            retract_length_toolchange: '2',
            retract_restart_extra_toolchange: '0',
            retraction_distances_when_cut: '18',
            // enums (label form). extruder_type[k] / nozzle_volume_type[k] are what the
            // GUI's switch_excluder() indexes at load time, so these are essential.
            extruder_type: 'Direct Drive',
            default_nozzle_volume_type: 'Standard',
            nozzle_volume_type: 'Standard',
            z_hop_types: 'Auto Lift',
            retract_lift_enforce: 'All Surfaces',
            nozzle_type: 'undefine',
            // ints
            nozzle_flush_dataset: '0',
            // bools
            wipe: '1',
            retract_when_changing_layer: '1',
            long_retractions_when_cut: '0',
            // points / strings
            extruder_offset: '0x0',
            extruder_colour: '#FCE94F',
            default_filament_profile: '',
        };
        for (const [key, value] of Object.entries(perExtruderDefaults)) {
            (projectSettings as Record<string, unknown>)[key] = expand(value, N);
        }
        // Flush matrix between filaments, indexed per nozzle as
        // flush_matrix[old_filament * filamentCount + new_filament] in GCode::set_extruder
        // at every tool change. Orca expects (nozzleCount × filamentCount²) entries; if
        // unset it defaults too small and the first tool change reads out of bounds. A
        // toolchanger never cross-purges between heads, so zeros are correct here.
        (projectSettings as Record<string, unknown>).flush_volumes_matrix = expand('0', N * N * N);
        (projectSettings as Record<string, unknown>).flush_multiplier = expand('1', N);
        // The self-defined printer has no pause G-code, so PausePrint markers (below)
        // would expand to nothing. Provide one so the head-swap pauses actually emit.
        (projectSettings as Record<string, unknown>).machine_pause_gcode = 'M600';
        // Pin each logical filament to its matching physical nozzle/tool.
        //
        // On a toolchanger like the Snapmaker U1, a part's "extruder" value is a
        // *logical* filament index. The physical tool that actually prints it is
        // filament_map[extruder] (see OrcaSlicer get_extruder_index). With the
        // default filament_map_mode ("Auto For Flush") Orca *recomputes* that map on
        // slice to minimise flushing, which scrambles Kromacut's nozzle assignments —
        // the imported part extruders no longer match the heads we chose.
        //
        // We assign extruder k to physical nozzle k, so the map must be the identity
        // [1..N], and the mode must be "Manual" so Orca keeps it instead of
        // re-deriving it (Print.cpp only honours a supplied map when mode >= fmmManual).
        (projectSettings as Record<string, unknown>).filament_map = Array.from(
            { length: N },
            (_, k) => (k + 1).toString()
        );
        (projectSettings as Record<string, unknown>).filament_map_mode = 'Manual';
        // Toolchanger/multi-head printers use relative extrusion (M83). Orca requires a
        // "G92 E0" extruder-position reset at each layer to avoid floating-point drift,
        // and rejects the slice otherwise ("Relative extruder addressing requires
        // resetting the extruder position at each layer ... Add 'G92 E0' to layer_gcode").
        //
        // The validator (Print.cpp validate()) only inspects before_layer_change_gcode
        // and layer_change_gcode — "layer_gcode" is a PrusaSlicer key name that doesn't
        // exist in Orca at all, so the value we used to write here was silently dropped
        // and never satisfied the check. Write the real Orca key instead.
        (projectSettings as Record<string, unknown>).before_layer_change_gcode =
            ';BEFORE_LAYER_CHANGE\n;[layer_z]\nG92 E0\n';
    } else {
        // Single-head / AMS-style fallback: one nozzle_diameter, K colour slots.
        projectSettings.filament_colour = exportColors.map((c) => '#' + c);
        projectSettings.filament_type = expand('PLA', exportColors.length);
        projectSettings.filament_settings_id = expand('Generic PLA @Kromacut 0.4 nozzle', exportColors.length);
        projectSettings.filament_vendor = expand('Generic', exportColors.length);
        // Keep filament_diameter length in step with the colour slots so Orca's
        // filament-count derivation (filament_diameter.length) matches; see the
        // multi-head branch above for why a short array crashes the slicer.
        (projectSettings as Record<string, unknown>).filament_diameter = expand(
            '1.75',
            exportColors.length
        );
    }

    // Build object resources in chunks: each chunk is encoded and compressed
    // into the package as soon as it fills, then dropped.
    zip.addDirectory('3D/');
    const modelXml = zip.beginFile('3D/3dmodel.model');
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

    // IDs: 1 = BaseMaterials, 2..N = Objects
    const baseMatId = 1;
    let nextId = 2;

    const COORD_SCALE = 100000;
    const toCoordUnits = (n: number) => Math.round(n * COORD_SCALE);
    const formatCoord = (units: number) => (units / COORD_SCALE).toString();

    // Vector helper
    const v = new THREE.Vector3();

    // Store IDs of generated mesh objects to group them later
    const componentIds: number[] = [];
    // Store metadata for model_settings.config
    const componentMeta: { id: number; name: string; colorIdx: number }[] = [];

    // Header and BaseMaterials
    let header = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" xmlns:Kromacut="https://github.com/vycdev/Kromacut" requiredextensions="p">
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <metadata name="Application">Kromacut_Print</metadata>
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
        const matIdx = getMaterialIndex(group.meshes[0].material, overrideHex, group.materialKey);
        const objectId = nextId++;
        componentIds.push(objectId);

        let hex = normalizeHex(overrideHex) || 'FFFFFF';
        const firstMaterial = group.meshes[0].material;
        const firstMat = Array.isArray(firstMaterial) ? firstMaterial[0] : firstMaterial;
        if (!overrideHex && 'color' in firstMat && (firstMat as THREE.MeshStandardMaterial).color) {
            hex = (firstMat as THREE.MeshStandardMaterial).color.getHexString().toUpperCase();
        }
        const objectName = group.partName ?? `Layer ${i + 1} (#${hex})`;
        // Use nozzle index from userData when present (multi-head: set by ThreeDView
        // from the DP nozzle-assignment result).  Fall back to color-order index for
        // single-head and spatial-variance paths.
        const rawNozzle = typeof group.meshes[0].userData?.nozzleIndex === 'number'
            ? group.meshes[0].userData.nozzleIndex
            : matIdx + 1;
        // In multi-head mode clamp to [1, N] — a part referencing nozzle > N would
        // cause an out-of-bounds vector access in OrcaSlicer.
        const nozzleIdx = N >= 2 ? Math.max(1, Math.min(rawNozzle, N)) : rawNozzle;
        componentMeta.push({
            id: objectId,
            name: objectName,
            colorIdx: nozzleIdx,
        });

        const writeMeshGroupObject = async (
            groupMeshes: THREE.Mesh[],
            meshObjectId: number,
            meshName: string,
            progressStart: number,
            progressSpan: number
        ) => {
            write(`<object id="${meshObjectId}" p:UUID="${generateUUID()}" pid="${baseMatId}" pindex="${matIdx}" type="model" name="${escapeXmlAttribute(meshName)}">
`);
            write(` <mesh>
`);
            const phaseProgress = (value: number) =>
                progressInSpan(progressStart, progressSpan, value);
            // Geometry made at export takes about as long as writing it.
            const LOAD_SHARE = groupMeshes.some((mesh) => exportGeometryLoader(mesh)) ? 0.5 : 0;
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
                const geom = mesh.geometry;
                const pos = geom.getAttribute('position');
                const index = geom.getIndex();
                const memberStart = COLLECT_START + (collectSpan * memberIdx) / memberCount;
                // A member made at export loads in the first part of its span.
                const load = exportGeometryLoader(mesh);
                const memberLoadSpan = load ? (LOAD_SHARE * progressSpan) / memberCount : 0;
                const memberCollectStart = memberStart + memberLoadSpan;
                const memberCollectSpan = collectSpan / memberCount - memberLoadSpan;
                const reportCollect = (fraction: number) => {
                    reportMeshProgress(
                        i,
                        progressInSpan(memberCollectStart, memberCollectSpan, fraction)
                    );
                };
                const source: ExportGeometrySource | null = load
                    ? {
                          ...(await load((fraction) =>
                              reportMeshProgress(
                                  i,
                                  progressInSpan(memberStart, memberLoadSpan, fraction)
                              )
                          )),
                          itemSize: 3,
                      }
                    : getKromacutExportGeometry(geom);
                if (load && !source?.indices) {
                    throw new Error('Export geometry loader returned no indices');
                }

                // Per-member welding map. Voxel surfaces retain their indexed fans
                // even when separate sheets touch at identical coordinates.
                const exportVertexMap = new Map<string, number>();

                const addCoordVertex = (
                    coordX: number, coordY: number, coordZ: number, sourceIndex?: number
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
                    const preserveVertexIndices =
                        typeof mesh.userData.nozzleIndex === 'number' ||
                        mesh.userData.kromacutPreserveVertexIndices === true;
                    const itemSize = source.itemSize ?? 3;
                    const matrixElements = mesh.matrixWorld.elements;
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
                            await new Promise((resolve) => setTimeout(resolve, 0));
                        }
                    }
                } else {
                    const getExportVertex = (vertexIndex: number) => {
                        v.fromBufferAttribute(pos, vertexIndex).applyMatrix4(mesh.matrixWorld);
                        return addCoordVertex(
                            toCoordUnits(v.x),
                            toCoordUnits(v.y),
                            toCoordUnits(v.z)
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
                        const elementCount = index.count;
                        for (let j = 0; j < elementCount; j += 3) {
                            addAttributeTriangle(
                                index.getX(j),
                                index.getX(j + 1),
                                index.getX(j + 2)
                            );
                            opsSinceYield++;
                            if (opsSinceYield > YIELD_EVERY) {
                                opsSinceYield = 0;
                                reportCollect((j + 3) / elementCount);
                                await new Promise((resolve) => setTimeout(resolve, 0));
                            }
                        }
                    } else {
                        const elementCount = pos.count;
                        for (let j = 0; j < elementCount; j += 3) {
                            addAttributeTriangle(j, j + 1, j + 2);
                            opsSinceYield++;
                            if (opsSinceYield > YIELD_EVERY) {
                                opsSinceYield = 0;
                                reportCollect((j + 3) / elementCount);
                                await new Promise((resolve) => setTimeout(resolve, 0));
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

            const exportVertexCount = exportVertexLength / 3;
            for (let j = 0; j < exportVertexLength; j += 3) {
                const vertexIndex = j / 3;
                write(`   <vertex x="${formatCoord(exportVertexCoords[j])}" y="${formatCoord(exportVertexCoords[j + 1])}" z="${formatCoord(exportVertexCoords[j + 2])}" />
`);

                opsSinceYield++;
                if (opsSinceYield > YIELD_EVERY) {
                    opsSinceYield = 0;
                    reportMeshProgress(
                        i,
                        progressInSpan(
                            COLLECT_END,
                            VERTEX_WRITE_END - COLLECT_END,
                            exportVertexCount > 0 ? (vertexIndex + 1) / exportVertexCount : 1
                        )
                    );
                    await new Promise((resolve) => setTimeout(resolve, 0));
                }
            }
            reportMeshProgress(i, VERTEX_WRITE_END);
            write(`  </vertices>
`);
            write(`  <triangles>
`);

            let trianglesWritten = 0;
            for (const chunk of triangleChunks) {
                for (let j = 0; j < chunk.length; j += 3) {
                    write(`   <triangle v1="${chunk.data[j]}" v2="${chunk.data[j + 1]}" v3="${chunk.data[j + 2]}" />
`);
                    trianglesWritten++;
                    opsSinceYield++;
                    if (opsSinceYield > YIELD_EVERY) {
                        opsSinceYield = 0;
                        reportMeshProgress(
                            i,
                            progressInSpan(
                                VERTEX_WRITE_END,
                                TRIANGLE_WRITE_END - VERTEX_WRITE_END,
                                exportTriangleCount > 0 ? trianglesWritten / exportTriangleCount : 1
                            )
                        );
                        await new Promise((resolve) => setTimeout(resolve, 0));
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
    const assemblyUuid = generateUUID();
    write(`<object id="${assemblyId}" p:UUID="${assemblyUuid}" type="model" name="Kromacut Model">
`);
    write(` <components>
`);
    for (const id of componentIds) {
        const compUuid = generateUUID();
        write(`  <component objectid="${id}" p:UUID="${compUuid}" />
`);
    }
    write(` </components>
`);
    write(`</object>
`);

    write(` </resources>
`);
    write(` <build p:UUID="${generateUUID()}">
`);
    write(`<item objectid="${assemblyId}" p:UUID="${generateUUID()}" />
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
    let modelSettings = `<?xml version="1.0" encoding="UTF-8"?>
<config>
 <object id="${assemblyId}">
  <metadata key="name" value="Kromacut Model"/>
  <metadata key="extruder" value="1"/>
`;
    for (const comp of componentMeta) {
        const safeName = escapeXmlAttribute(comp.name);
        modelSettings += `  <part id="${comp.id}" subtype="normal_part">
   <metadata key="name" value="${safeName}"/>
   <metadata key="extruder" value="${comp.colorIdx}"/>
  </part>
`;
    }
    modelSettings += ` </object>
 <plate>
  <metadata key="plater_id" value="1"/>
  <metadata key="plater_name" value=""/>
  <metadata key="locked" value="false"/>
${thumbnails ? `  <metadata key="thumbnail_file" value="${PLATE_THUMBNAIL_PATH}"/>\n` : ''}  <model_instance>
   <metadata key="object_id" value="${assemblyId}"/>
   <metadata key="instance_id" value="0"/>
  </model_instance>
 </plate>
 <assemble>
  <assemble_item object_id="${assemblyId}" instance_id="0" transform="1 0 0 0 1 0 0 0 1 110 110 0" offset="0 0 0" />
 </assemble>
</config>`;

    zip.addDirectory('Metadata/');
    zip.addFile('Metadata/model_settings.config', modelSettings);

    zip.addFile('Metadata/kromacut.config', KROMACUT_CONFIG);
    zip.addFile('Metadata/project_settings.config', JSON.stringify(projectSettings, null, 4));

    for (const file of metadataFiles) {
        zip.addFile(`Metadata/${file.name}`, file.content);
    }

    // Manual head-swap pauses (multi-head Head Schedule). Each swap layer becomes a
    // PausePrint (type=1) entry at the layer's print_z; OrcaSlicer inserts a pause
    // (machine_pause_gcode, e.g. M600) at the start of that layer. print_z matches the
    // slicer's layer Z: firstLayerHeight for layer 1, then +layerHeight per layer. The
    // gcode attribute is informational — Orca re-derives the real pause gcode from the
    // type at slice time.
    const swapLayers = (options?.swapLayers ?? []).filter((s) => s.layer >= 2);
    if (swapLayers.length > 0) {
        const lhVal = Number(projectSettings.layer_height) || 0.2;
        const flVal = Number(projectSettings.initial_layer_print_height) || lhVal;
        const layerLines = swapLayers
            .map((s) => {
                const topZ = Number((flVal + (s.layer - 1) * lhVal).toFixed(5));
                const hex = normalizeHex(s.color);
                const color = hex ? '#' + hex : '#888888';
                return `<layer top_z="${topZ}" type="1" extruder="1" color="${color}" extra="Swap heads (layer ${s.layer})" gcode="M600"/>`;
            })
            .join('\n');
        const customGcodeXml = `<?xml version="1.0" encoding="utf-8"?>
<custom_gcodes_per_layer>
<plate>
<plate_info id="1"/>
${layerLines}
<mode value="MultiExtruder"/>
</plate>
</custom_gcodes_per_layer>
`;
        zip.addFile('Metadata/custom_gcode_per_layer.xml', customGcodeXml);
    }

    if (thumbnails && imageRows) {
        // PNG data is already deflated, so it is stored as is.
        zip.addFile(THUMBNAIL_PATH, thumbnails.large, { store: true });
        zip.addFile(PLATE_THUMBNAIL_PATH, thumbnails.large, { store: true });
        zip.addFile(PLATE_SMALL_THUMBNAIL_PATH, thumbnails.small, { store: true });
        await writeSourceImage(zip, imageRows, thumbnails.opaque, (fraction) => {
            reportProgress(exportZipProgress(0.95 * fraction));
            options?.onZipProgress?.({ percent: 95 * fraction, currentFile: SOURCE_IMAGE_PATH });
        });
    }

    const blob = zip.finish();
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
    zip: StreamingZipWriter,
    source: RgbaRowSource,
    opaque: boolean,
    onProgress: (fraction: number) => void
) {
    const entry = zip.beginFile(SOURCE_IMAGE_PATH, { store: true });
    try {
        await writePng(source, (bytes) => entry.write(bytes), { opaque, onProgress });
        entry.close();
    } catch (err) {
        entry.abort();
        console.warn('3MF export: left out the full-size source image', err);
    }
}
