/**
 * The 3MF package every Kromacut export writes: the OPC parts ([Content_Types].xml and the
 * package relationships), the model, and the Bambu/Orca metadata files, streamed into one ZIP.
 * The image export, the calibration prints, the Stack Matrix and the Palette Proof all use it,
 * so slicers see the same package layout, settings and plate setup from each of them.
 */
import { LAYER_CHANGE_RESET_GCODE, MINIMAL_PROJECT_SETTINGS } from './slicerDefaults.ts';
import { escapeXmlAttribute } from './xml.ts';
import {
    StreamingZipWriter,
    type StreamingZipWriterOptions,
    type ZipEntryOptions,
    type ZipEntryWriter,
} from './zipWriter.ts';

export const MODEL_PATH = '3D/3dmodel.model';
export const MODEL_SETTINGS_PATH = 'Metadata/model_settings.config';

const MODEL_RELATIONSHIP = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel';

/**
 * The `<model>` start tag: millimeters, the Slic3r/Bambu namespaces slicers read metadata
 * from, and the production extension for p:UUID. `extraNamespaces` adds more attributes.
 */
export function modelStartTag(extraNamespaces = ''): string {
    return (
        '<model unit="millimeter" xml:lang="en-US"' +
        ' xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"' +
        ' xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06"' +
        ' xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"' +
        ' xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"' +
        (extraNamespaces ? ` ${extraNamespaces}` : '') +
        ' requiredextensions="p">'
    );
}

/** The project settings every package starts from, with the print's layer heights. */
export function baseProjectSettings(
    layerHeight?: number,
    firstLayerHeight?: number
): Record<string, unknown> {
    const settings: Record<string, unknown> = { ...MINIMAL_PROJECT_SETTINGS };
    if (layerHeight) settings.layer_height = layerHeight.toString();
    if (firstLayerHeight) settings.initial_layer_print_height = firstLayerHeight.toString();
    return settings;
}

/**
 * Where a model's XY center lands on the plate, in mm. Slicers keep a project's build
 * positions instead of arranging it, so a model left at the origin can sit outside a
 * plate whose printable area starts above 0 (the Snapmaker U1's starts at 0.5, 1).
 * 110 is the assemble view's position; it lies on any common plate.
 */
const PLATE_CENTER_MM = 110;
/** Gap to the plate origin for a model too large to center at {@link PLATE_CENTER_MM}. */
const PLATE_MARGIN_MM = 10;
/** Snapmaker Orca's U1 profile has 270 mm of travel from (0.5, 1). */
const U1_SPAN_MM = 270;

/** XY extent of a model, in mm. */
export interface PlateBounds {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

/** Bounds that grow as points are added; empty until the first point. */
export function emptyPlateBounds(): PlateBounds {
    return { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
}

export function addPlatePoint(bounds: PlateBounds, x: number, y: number): void {
    if (x < bounds.minX) bounds.minX = x;
    if (x > bounds.maxX) bounds.maxX = x;
    if (y < bounds.minY) bounds.minY = y;
    if (y > bounds.maxY) bounds.maxY = y;
}

function plateAxisOffset(min: number, max: number, u1Start: number): number {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return 0;
    // Match the image mesh's five decimal places. At the exact bed limit a rounding
    // error in the span or translation can put one edge outside the printable area.
    const span = Number((max - min).toFixed(5));
    const clearance = (U1_SPAN_MM - span) / 2;
    if (clearance >= 0 && u1Start + clearance < PLATE_MARGIN_MM) {
        return Number((u1Start + clearance - min).toFixed(5));
    }
    const center = Math.max(PLATE_CENTER_MM, (max - min) / 2 + PLATE_MARGIN_MM);
    return Number((center - (min + max) / 2).toFixed(4));
}

/**
 * Build-item translation that puts the model on the plate: its XY center at
 * {@link PLATE_CENTER_MM}, or a margin from the origin for larger models, reduced
 * near the U1 bed limits. Z is unchanged, so layer heights stay on the print grid.
 */
export function platePlacement(bounds: PlateBounds): { x: number; y: number } {
    return {
        x: plateAxisOffset(bounds.minX, bounds.maxX, 0.5),
        y: plateAxisOffset(bounds.minY, bounds.maxY, 1),
    };
}

/** A 3MF `transform` attribute value that only translates. */
export function translationTransform(x: number, y: number, z = 0): string {
    return `1 0 0 0 1 0 0 0 1 ${x} ${y} ${z}`;
}

const expand = (value: string, count: number): string[] => Array(count).fill(value);

/**
 * Single-nozzle (AMS-style) filament slots, one per `colors` entry (#RRGGBB). Multi-head
 * files call applyMultiHeadProjectSettings afterwards, which redeclares them per head.
 */
export function applySingleHeadFilamentSettings(
    projectSettings: Record<string, unknown>,
    colors: readonly string[]
): void {
    projectSettings.filament_colour = [...colors];
    projectSettings.filament_type = expand('PLA', colors.length);
    projectSettings.filament_settings_id = expand(
        'Generic PLA @Kromacut 0.4 nozzle',
        colors.length
    );
    projectSettings.filament_vendor = expand('Generic', colors.length);
    // Keep filament_diameter length in step with the colour slots: Orca derives the filament
    // count from filament_diameter.length, and a short array crashes the slicer (see
    // applyMultiHeadProjectSettings).
    projectSettings.filament_diameter = expand('1.75', colors.length);
}

/**
 * What Orca-family slicers need from the made-up Kromacut printer, so a file slices as it is and
 * keeps its nozzle size when the user picks a real printer. Only for files without a linked
 * printer preset, which brings its own. Call it once the nozzle and filament slots are written.
 */
export function applyGenericPrinterSettings(projectSettings: Record<string, unknown>): void {
    const nozzles = projectSettings.nozzle_diameter as readonly string[];
    projectSettings.before_layer_change_gcode = LAYER_CHANGE_RESET_GCODE;
    // Without it the slicer picks the real printer's smallest nozzle.
    projectSettings.printer_variant = nozzles[0];
    if (nozzles.length === 1) {
        // The command line stops when this has fewer entries than there are colors.
        projectSettings.filament_is_support = expand(
            '0',
            (projectSettings.filament_colour as readonly string[]).length
        );
    }
}

export interface ModelSettingsPart {
    id: number;
    name: string;
    /** One-based extruder slot. */
    extruder: number;
}

/** One `<part>` of a model_settings.config object. */
export function modelSettingsPartXml({ id, name, extruder }: ModelSettingsPart): string {
    return (
        `  <part id="${id}" subtype="normal_part">\n` +
        `   <metadata key="name" value="${escapeXmlAttribute(name)}"/>\n` +
        `   <metadata key="extruder" value="${extruder}"/>\n` +
        `  </part>\n`
    );
}

/** One `<object>` of model_settings.config, with its already rendered parts. */
export function modelSettingsObjectXml(
    id: number,
    name: string,
    extruder: number | undefined,
    partsXml: string,
    /** Slicer settings that belong to this object. */
    settings: Readonly<Record<string, string>> = {}
): string {
    return (
        ` <object id="${id}">\n` +
        `  <metadata key="name" value="${escapeXmlAttribute(name)}"/>\n` +
        (extruder === undefined ? '' : `  <metadata key="extruder" value="${extruder}"/>\n`) +
        Object.entries(settings)
            .map(
                ([key, value]) =>
                    `  <metadata key="${key}" value="${escapeXmlAttribute(value)}"/>\n`
            )
            .join('') +
        partsXml +
        ` </object>\n`
    );
}

/** Plate 1 with one instance of each object, as Bambu Studio and Orca forks save it. */
export function plateXml(objectIds: readonly number[], thumbnailPath?: string): string {
    return (
        ` <plate>\n` +
        `  <metadata key="plater_id" value="1"/>\n` +
        `  <metadata key="plater_name" value=""/>\n` +
        `  <metadata key="locked" value="false"/>\n` +
        (thumbnailPath ? `  <metadata key="thumbnail_file" value="${thumbnailPath}"/>\n` : '') +
        objectIds
            .map(
                (id) =>
                    `  <model_instance>\n` +
                    `   <metadata key="object_id" value="${id}"/>\n` +
                    `   <metadata key="instance_id" value="0"/>\n` +
                    `  </model_instance>\n`
            )
            .join('') +
        ` </plate>\n`
    );
}

/**
 * Metadata/model_settings.config: per-object and per-part names and extruders, which
 * Bambu Studio, Orca and Creality Print read for colors and part names, then the plate.
 */
export function modelSettingsXml(
    objectsXml: string,
    plate: string,
    /** Optional `<assemble>` block after the plate. */
    assemble = ''
): string {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${objectsXml}${plate}${assemble}</config>`;
}

export interface Package3mfRelationship {
    target: string;
    type: string;
}

export interface Package3mfOptions {
    /** Files with their own content type, each declared by an Override. */
    overrides?: readonly { partName: string; contentType: string }[];
    /** Package relationships after the model and model_settings.config ones. */
    relationships?: readonly Package3mfRelationship[];
    /** The WebAssembly kernel that writes the model faster, and what to do if it fails. */
    wasm?: StreamingZipWriterOptions['wasm'];
    onWasmFailure?: StreamingZipWriterOptions['onWasmFailure'];
}

/**
 * Writes a 3MF package part by part: the OPC parts first, then the model, then Metadata/.
 * Each part is compressed as it is written, so the model never has to exist whole in memory,
 * and Zip64 keeps a model over 4 GB readable.
 */
export class Package3mfWriter {
    private readonly zip: StreamingZipWriter;
    private modelWritten = false;
    private metadataStarted = false;

    constructor(options: Package3mfOptions = {}) {
        const { wasm, onWasmFailure } = options;
        this.zip = new StreamingZipWriter({ level: 1, wasm, onWasmFailure });
        const overrides = (options.overrides ?? [])
            .map(
                ({ partName, contentType }) =>
                    ` <Override PartName="${partName}" ContentType="${contentType}"/>\n`
            )
            .join('');
        this.zip.addFile(
            '[Content_Types].xml',
            `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="config" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="xml" ContentType="application/xml"/>
${overrides}</Types>`
        );
        const relationships = [
            { target: `/${MODEL_PATH}`, type: MODEL_RELATIONSHIP },
            { target: `/${MODEL_SETTINGS_PATH}`, type: MODEL_RELATIONSHIP },
            ...(options.relationships ?? []),
        ]
            .map(
                ({ target, type }, index) =>
                    ` <Relationship Target="${target}" Id="rel${index}" Type="${type}"/>\n`
            )
            .join('');
        this.zip.addDirectory('_rels/');
        this.zip.addFile(
            '_rels/.rels',
            `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${relationships}</Relationships>`
        );
    }

    /** Starts 3D/3dmodel.model, to be written in pieces. */
    beginModel(): ZipEntryWriter {
        if (this.modelWritten) throw new Error('3MF model already written');
        if (this.metadataStarted) throw new Error('3MF model must come before Metadata/');
        this.modelWritten = true;
        this.zip.addDirectory('3D/');
        return this.zip.beginFile(MODEL_PATH, { large: true });
    }

    addModel(xml: string): void {
        const entry = this.beginModel();
        entry.write(new TextEncoder().encode(xml));
        entry.close();
    }

    /** Starts Metadata/`name`, to be written in pieces. */
    beginMetadata(name: string, options?: ZipEntryOptions): ZipEntryWriter {
        if (!this.metadataStarted) {
            this.metadataStarted = true;
            this.zip.addDirectory('Metadata/');
        }
        return this.zip.beginFile(`Metadata/${name}`, options);
    }

    addMetadata(name: string, data: string | Uint8Array, options?: ZipEntryOptions): void {
        const entry = this.beginMetadata(name, options);
        entry.write(typeof data === 'string' ? new TextEncoder().encode(data) : data);
        entry.close();
    }

    /** Ends the package. The writer can't be used afterwards. */
    finish(type?: string): Blob {
        if (!this.modelWritten) throw new Error('3MF package has no model');
        return this.zip.finish(type);
    }
}
