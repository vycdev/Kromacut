import JSZip from 'jszip';
import type { StackMatrixCalibrationV1 } from './appearanceProfile';
import { normalizeHexColor } from './colorUtils.ts';
import { MINIMAL_PROJECT_SETTINGS, KROMACUT_CONFIG } from './slicerDefaults.ts';
import { escapeXmlAttribute } from './xml.ts';
import {
    applyMultiHeadProjectSettings,
    customGcodePerLayerXml,
    type HeadSwapLayer,
} from './multiHeadSlicerSettings.ts';

export interface IndexedMesh {
    vertices: number[];
    triangles: number[];
}

function materialColor(hex: string): string {
    return `${normalizeHexColor(hex, '#808080').toUpperCase()}FF`;
}

export function uuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
        const random = (Math.random() * 16) | 0;
        return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
    });
}

export async function meshXml(
    mesh: IndexedMesh,
    precision: 4 | 6,
    yieldIfNeeded?: () => Promise<void>
): Promise<string> {
    const vertices: string[] = ['<vertices>'];
    for (let index = 0; index < mesh.vertices.length; index += 3) {
        if (yieldIfNeeded && index > 0 && index % 24_576 === 0) await yieldIfNeeded();
        vertices.push(
            `<vertex x="${mesh.vertices[index].toFixed(precision)}" y="${mesh.vertices[index + 1].toFixed(precision)}" z="${mesh.vertices[index + 2].toFixed(precision)}"/>`
        );
    }
    vertices.push('</vertices>');
    const triangles: string[] = ['<triangles>'];
    for (let index = 0; index < mesh.triangles.length; index += 3) {
        if (yieldIfNeeded && index > 0 && index % 24_576 === 0) await yieldIfNeeded();
        triangles.push(
            `<triangle v1="${mesh.triangles[index]}" v2="${mesh.triangles[index + 1]}" v3="${mesh.triangles[index + 2]}"/>`
        );
    }
    triangles.push('</triangles>');
    return `<mesh>${vertices.join('')}${triangles.join('')}</mesh>`;
}

export function materialXml(name: string, color: string) {
    return `<base name="${escapeXmlAttribute(name)}" displaycolor="${materialColor(color)}"/>`;
}

// Model XML uses zero-based material indices. Slicers use one-based extruder slots.
// The material defaults to the slot's; multi-head files pass it separately because
// a head can print different filaments before and after a reload pause.
export function calibrationPart(
    id: number,
    name: string,
    slot: number,
    geometryXml: string,
    materialIndex = slot - 1
) {
    const escaped = escapeXmlAttribute(name);
    return {
        object: `<object id="${id}" p:UUID="${uuid()}" type="model" pid="1" pindex="${materialIndex}" name="${escaped}">${geometryXml}</object>`,
        settings:
            `  <part id="${id}" subtype="normal_part">\n` +
            `   <metadata key="name" value="${escaped}"/>\n` +
            `   <metadata key="extruder" value="${slot}"/>\n` +
            `  </part>\n`,
    };
}

export function calibrationAssembly(id: number, name: string, partIds: number[]) {
    return (
        `<object id="${id}" p:UUID="${uuid()}" type="model" name="${escapeXmlAttribute(name)}"><components>` +
        partIds.map((part) => `<component objectid="${part}" p:UUID="${uuid()}"/>`).join('') +
        `</components></object>`
    );
}

/** Multi-head (toolchanger) setup for a calibration archive. */
export interface CalibrationArchiveHeads {
    /** Physical head count; the file declares exactly this many extruders. */
    heads: number;
    /** Reload pauses, by the 1-based layer each one precedes. */
    pauses?: readonly HeadSwapLayer[];
}

/**
 * Package a calibration 3MF. `colors` are the extruder slots in order. With
 * `multiHead`, there is one slot per head (its starting filament) and the
 * project declares that many heads, plus an M600 pause marker per reload.
 */
export function calibrationArchive(
    model: string,
    modelSettings: string,
    colors: string[],
    layerHeight: number,
    firstLayerHeight: number,
    matrix?: StackMatrixCalibrationV1,
    multiHead?: CalibrationArchiveHeads
): Promise<Blob> {
    const expand = <T>(value: T): T[] => Array(colors.length).fill(value);
    const projectSettings: Record<string, unknown> = {
        ...MINIMAL_PROJECT_SETTINGS,
        layer_height: String(layerHeight),
        initial_layer_print_height: String(firstLayerHeight),
        filament_colour: colors,
        filament_type: expand('PLA'),
        filament_settings_id: expand('Generic PLA @Kromacut 0.4 nozzle'),
        filament_vendor: expand('Generic'),
        // One entry per slot, as the main export writes it: Orca derives the
        // filament count from this array's length, and a short one crashes it.
        filament_diameter: expand('1.75'),
    };
    let customGcodeXml: string | null = null;
    if (multiHead) {
        if (colors.length !== multiHead.heads) {
            throw new RangeError(
                `A ${multiHead.heads}-head calibration needs one slot per head, got ${colors.length}`
            );
        }
        applyMultiHeadProjectSettings(
            projectSettings,
            multiHead.heads,
            colors.map((hex) => normalizeHexColor(hex, '').slice(1) || undefined)
        );
        customGcodeXml = customGcodePerLayerXml(
            multiHead.pauses ?? [],
            layerHeight,
            firstLayerHeight
        );
    }

    const zip = new JSZip();
    zip.file(
        '[Content_Types].xml',
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
            `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
            `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
            `<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>` +
            `<Default Extension="config" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>` +
            (customGcodeXml ? `<Default Extension="xml" ContentType="application/xml"/>` : '') +
            (matrix ? `<Default Extension="json" ContentType="application/json"/>` : '') +
            `</Types>`
    );
    zip.file(
        '_rels/.rels',
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
            `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
            `<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>` +
            `<Relationship Target="/Metadata/model_settings.config" Id="rel1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>` +
            `</Relationships>`
    );
    zip.file('3D/3dmodel.model', model);
    zip.file('Metadata/model_settings.config', modelSettings);
    zip.file('Metadata/project_settings.config', JSON.stringify(projectSettings, null, 4));
    if (customGcodeXml) zip.file('Metadata/custom_gcode_per_layer.xml', customGcodeXml);
    if (matrix) zip.file('Metadata/kromacut-stack-matrix.json', JSON.stringify(matrix, null, 2));
    zip.file('Metadata/kromacut.config', KROMACUT_CONFIG);
    return zip.generateAsync({ type: 'blob', mimeType: 'model/3mf' });
}
