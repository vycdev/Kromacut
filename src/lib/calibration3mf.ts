import type { StackMatrixCalibrationV1 } from './appearanceProfile';
import { normalizeHexColor } from './colorUtils.ts';
import { KROMACUT_CONFIG } from './slicerDefaults.ts';
import { escapeXmlAttribute } from './xml.ts';
import {
    applyMultiHeadProjectSettings,
    customGcodePerLayerXml,
    type HeadSwapLayer,
} from './multiHeadSlicerSettings.ts';
import {
    applyGenericPrinterSettings,
    applySingleHeadFilamentSettings,
    baseProjectSettings,
    modelSettingsPartXml,
    Package3mfWriter,
} from './package3mf.ts';
import { randomUuid } from './uuid.ts';

export interface IndexedMesh {
    vertices: number[];
    triangles: number[];
}

function materialColor(hex: string): string {
    return `${normalizeHexColor(hex, '#808080').toUpperCase()}FF`;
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
        object: `<object id="${id}" p:UUID="${randomUuid()}" type="model" pid="1" pindex="${materialIndex}" name="${escaped}">${geometryXml}</object>`,
        settings: modelSettingsPartXml({ id, name, extruder: slot }),
    };
}

export function calibrationAssembly(id: number, name: string, partIds: number[]) {
    return (
        `<object id="${id}" p:UUID="${randomUuid()}" type="model" name="${escapeXmlAttribute(name)}"><components>` +
        partIds.map((part) => `<component objectid="${part}" p:UUID="${randomUuid()}"/>`).join('') +
        `</components></object>`
    );
}

/** The Stack Matrix record a matrix archive carries, in Metadata/. */
const STACK_MATRIX_PATH = 'kromacut-stack-matrix.json';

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
export async function calibrationArchive(
    model: string,
    modelSettings: string,
    colors: string[],
    layerHeight: number,
    firstLayerHeight: number,
    matrix?: StackMatrixCalibrationV1,
    multiHead?: CalibrationArchiveHeads
): Promise<Blob> {
    const projectSettings = baseProjectSettings(layerHeight, firstLayerHeight);
    applySingleHeadFilamentSettings(projectSettings, colors);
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
    applyGenericPrinterSettings(projectSettings);

    const pkg = new Package3mfWriter({
        overrides: matrix
            ? [{ partName: `/Metadata/${STACK_MATRIX_PATH}`, contentType: 'application/json' }]
            : [],
    });
    pkg.addModel(model);
    pkg.addMetadata('model_settings.config', modelSettings);
    pkg.addMetadata('kromacut.config', KROMACUT_CONFIG);
    pkg.addMetadata('project_settings.config', JSON.stringify(projectSettings, null, 4));
    if (matrix) pkg.addMetadata(STACK_MATRIX_PATH, JSON.stringify(matrix, null, 2));
    if (customGcodeXml) pkg.addMetadata('custom_gcode_per_layer.xml', customGcodeXml);
    return pkg.finish('model/3mf');
}
