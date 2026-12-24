/**
 * Frontlit calibration print generator.
 *
 * Each filament gets a tile: a base, a wedge of 1..N filament layers across the
 * base, and a continuous opaque reference rail along the edge. The user finds the
 * first wedge patch that looks identical to the rail and reports that layer count
 * (see calibration.ts -> computeFrontlitCalibration). A foot marks the 1-layer end
 * so orientation is unambiguous. The base color is chosen per filament (defaults
 * to the darkest filament; dark filaments use a lighter base for contrast).
 *
 * Two output formats:
 *  - STL: one tile per file, emitted as multiple independently watertight
 *    shells (base slab, orientation foot, each patch, the rail) that touch or
 *    overlap. Slicers union coincident/overlapping closed shells on import, so
 *    the tile prints as one part; this multi-shell contract is deliberate (a
 *    true CSG fusion of the rounded prisms is not worth the complexity and the
 *    output is print-validated). The base/wedge split is by height, so a single
 *    filament change (base -> color, above the base) prints it on any machine.
 *  - 3MF: one or more tiles, each as a base object + a color object, with parts
 *    assigned to real profile-filament slots (no invented base), for AMS printers.
 *    For a multi-head printer, one 3MF holds one batch that fits on the heads
 *    (see calibrationHeadPlan.ts): parts go to physical heads, and a reload pause
 *    at the top of the base swaps base filaments for wedge colors when needed.
 *
 * No Three.js dependency.
 */

import { STL_TRIANGLE_BYTES, writeStlHeader, writeStlTriangle } from './binaryStl.ts';
import {
    calibrationArchive,
    calibrationAssembly,
    calibrationPart,
    materialXml,
    meshXml,
    type IndexedMesh,
} from './calibration3mf.ts';
import {
    addPlatePoint,
    emptyPlateBounds,
    modelSettingsObjectXml,
    modelSettingsXml,
    modelStartTag,
    platePlacement,
    plateXml,
    translationTransform,
} from './package3mf.ts';
import { randomUuid } from './uuid.ts';
import { normalizeHexColor } from './colorUtils.ts';
import { headPauseLayers, planCalibrationTileHeads } from './calibrationHeadPlan.ts';
import {
    CALIBRATION_CORNER_RADIUS_MM,
    CALIBRATION_CORNER_SEGMENTS,
    type CornerRounding,
    roundedRectOutline,
} from './calibrationGeometry.ts';
import type { CalibrationPrintOptions } from '../types/index.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';

/** Defined in src/types so data and lib modules share it without an import cycle. */
export type { CalibrationPrintOptions };

export interface CalibrationTile {
    filamentId: string;
    /** Filament display color (hex). */
    color: string;
    /** Profile filament id used as this wedge's base. */
    baseFilamentId: string;
    /** Base filament display color (hex), for fallback. */
    baseColor: string;
    /** Human label for instructions / file names. */
    name: string;
}

/** Ordered profile filament, so 3MF slots line up with the user's AMS/machine. */
interface CalibrationProfileFilament {
    id: string;
    color: string;
    name: string;
}

export const DEFAULT_CALIBRATION_PRINT_OPTIONS: CalibrationPrintOptions = {
    layerHeight: 0.08,
    firstLayerHeight: 0.2,
    maxLayers: 12,
    baseLayers: 5,
    patchSize: 10,
    gap: 0.8,
};

interface Box {
    x0: number;
    y0: number;
    z0: number;
    w: number;
    d: number;
    h: number;
    round?: CornerRounding;
}

interface TileGeometry {
    baseBoxes: Box[];
    colorBoxes: Box[];
}

/**
 * Thickness of the base in mm. The first printed layer uses the slicer's first
 * layer height, then the remaining base layers use the regular layer height.
 * This keeps the base top and every wedge/rail top on the slicer's Z grid.
 */
export function calibrationBaseHeight(
    options: Pick<CalibrationPrintOptions, 'baseLayers' | 'layerHeight' | 'firstLayerHeight'>
): number {
    if (!Number.isFinite(options.baseLayers) || options.baseLayers <= 0) return 0;
    const firstLayer = printableFirstLayerHeight(options.layerHeight, options.firstLayerHeight);
    return firstLayer + Math.max(0, options.baseLayers - 1) * options.layerHeight;
}

/** Width of the opaque reference rail along the wedge edge (mm). */
const REFERENCE_RAIL_WIDTH = 2;
/** Layers the reference rail adds beyond the tallest patch so it reads as opaque. */
const REFERENCE_MARGIN_LAYERS = 4;

/**
 * Build the box list for one tile. The color wedge sits on
 * top of the black base, so every color layer is a regular layer. A continuous
 * opaque reference rail runs along the back edge and the patches butt directly
 * against it: each printed layer is then a single connected comb (rail spine +
 * the patches reaching that height) instead of many separate islands, which cuts
 * travel — and it puts each patch flush against the rail for easy comparison.
 */
function buildTileGeometry(options: CalibrationPrintOptions): TileGeometry {
    const { layerHeight, maxLayers, patchSize, gap } = options;
    const railLayers = maxLayers + REFERENCE_MARGIN_LAYERS;
    const baseH = calibrationBaseHeight(options);
    const pad = gap;
    const columnWidth = patchSize + gap;
    const wedgeSpan = maxLayers * columnWidth - gap; // first patch left to last patch right
    const railGap = 0; // patches touch the rail so each layer prints as one comb
    const baseWidth = wedgeSpan + 2 * pad;
    const baseDepth = patchSize + railGap + REFERENCE_RAIL_WIDTH + 2 * pad;

    const baseBoxes: Box[] = [{ x0: 0, y0: 0, z0: 0, w: baseWidth, d: baseDepth, h: baseH }];

    // Orientation foot: extends the front-left of the base forward to mark the
    // 1-layer end. It overlaps into the base (one fused solid, not a separate
    // bump) and only its front corners are rounded, so it reads as part of the
    // base outline and prints more cleanly.
    const tabDepth = pad * 1.5;
    baseBoxes.push({
        x0: 0,
        y0: -tabDepth,
        z0: 0,
        // Reach to the middle of the first inter-patch gap.
        w: pad + patchSize + gap / 2,
        d: tabDepth + CALIBRATION_CORNER_RADIUS_MM + 0.5, // overlap past the base's rounded corner
        h: baseH,
        round: { tr: false, tl: false }, // square the base-side corners
    });

    const colorBoxes: Box[] = [];
    for (let layers = 1; layers <= maxLayers; layers++) {
        colorBoxes.push({
            x0: pad + (layers - 1) * columnWidth,
            y0: pad,
            z0: baseH,
            w: patchSize,
            d: patchSize,
            h: layers * layerHeight,
            // Square the back corners (toward the rail) for a flush junction.
            round: { tr: false, tl: false },
        });
    }
    // Opaque reference rail along the back edge, spanning the full wedge length.
    colorBoxes.push({
        x0: pad,
        y0: pad + patchSize + railGap,
        z0: baseH,
        w: wedgeSpan,
        d: REFERENCE_RAIL_WIDTH,
        h: railLayers * layerHeight,
        // Square the front corners (toward the patches) to meet them cleanly.
        round: { bl: false, br: false },
    });

    return { baseBoxes, colorBoxes };
}

/** Footprint of one calibration strip in mm, its orientation tab included. */
export function calibrationStripSize(options: CalibrationPrintOptions): {
    width: number;
    height: number;
} {
    const { baseBoxes } = buildTileGeometry(options);
    const span = (start: 'x0' | 'y0', size: 'w' | 'd') =>
        Math.max(...baseBoxes.map((box) => box[start] + box[size])) -
        Math.min(...baseBoxes.map((box) => box[start]));
    return { width: span('x0', 'w'), height: span('y0', 'd') };
}

function appendSharpBox(mesh: IndexedMesh, box: Box) {
    const base = mesh.vertices.length / 3;
    const { x0, y0, z0, w, d, h } = box;
    const x1 = x0 + w;
    const y1 = y0 + d;
    const z1 = z0 + h;
    const corners = [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y1, z0],
        [x0, y1, z0],
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
    ];
    for (const c of corners) mesh.vertices.push(c[0], c[1], c[2]);
    const tris = [
        [0, 2, 1],
        [0, 3, 2],
        [4, 5, 6],
        [4, 6, 7],
        [0, 1, 5],
        [0, 5, 4],
        [2, 3, 7],
        [2, 7, 6],
        [0, 7, 3],
        [0, 4, 7],
        [1, 2, 6],
        [1, 6, 5],
    ];
    for (const [a, b, c] of tris) mesh.triangles.push(base + a, base + b, base + c);
}

/** Append a watertight prism with rounded vertical edges (or a sharp box if too thin). */
function appendPrism(mesh: IndexedMesh, box: Box) {
    const { x0, y0, z0, w, d, h, round } = box;
    const r = Math.min(CALIBRATION_CORNER_RADIUS_MM, w / 2 - 0.01, d / 2 - 0.01);
    if (r < 0.1) {
        appendSharpBox(mesh, box);
        return;
    }

    const x1 = x0 + w;
    const y1 = y0 + d;
    const z1 = z0 + h;
    const rounding: Required<CornerRounding> = {
        bl: round?.bl ?? true,
        br: round?.br ?? true,
        tr: round?.tr ?? true,
        tl: round?.tl ?? true,
    };
    const outline = roundedRectOutline(x0, y0, x1, y1, r, CALIBRATION_CORNER_SEGMENTS, rounding);
    const n = outline.length;
    const base = mesh.vertices.length / 3;

    for (const [px, py] of outline) mesh.vertices.push(px, py, z1); // top ring
    for (const [px, py] of outline) mesh.vertices.push(px, py, z0); // bottom ring
    let cx = 0;
    let cy = 0;
    for (const [px, py] of outline) {
        cx += px;
        cy += py;
    }
    cx /= n;
    cy /= n;
    const topCenter = base + 2 * n;
    const bottomCenter = base + 2 * n + 1;
    mesh.vertices.push(cx, cy, z1);
    mesh.vertices.push(cx, cy, z0);

    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const top = base + i;
        const topNext = base + j;
        const bottom = base + n + i;
        const bottomNext = base + n + j;
        mesh.triangles.push(topCenter, top, topNext); // top cap (+Z)
        mesh.triangles.push(bottomCenter, bottomNext, bottom); // bottom cap (-Z)
        mesh.triangles.push(top, bottom, topNext); // wall (outward)
        mesh.triangles.push(topNext, bottom, bottomNext);
    }
}

function buildMesh(boxes: Box[]): IndexedMesh {
    const mesh: IndexedMesh = { vertices: [], triangles: [] };
    for (const box of boxes) appendPrism(mesh, box);
    return mesh;
}

/** Single-filament calibration tile as a binary STL solid. */
export function generateCalibrationStl(options: CalibrationPrintOptions): Blob {
    const { baseBoxes, colorBoxes } = buildTileGeometry(options);
    const { vertices, triangles } = buildMesh([...baseBoxes, ...colorBoxes]);
    const count = triangles.length / 3;
    const buffer = new ArrayBuffer(84 + count * STL_TRIANGLE_BYTES);
    const view = new DataView(buffer);
    writeStlHeader(view, 'Kromacut Frontlit Calibration', count);
    for (let i = 0; i < count; i++) {
        const a = triangles[i * 3] * 3;
        const b = triangles[i * 3 + 1] * 3;
        const c = triangles[i * 3 + 2] * 3;
        writeStlTriangle(
            view,
            84 + i * STL_TRIANGLE_BYTES,
            vertices[a],
            vertices[a + 1],
            vertices[a + 2],
            vertices[b],
            vertices[b + 1],
            vertices[b + 2],
            vertices[c],
            vertices[c + 1],
            vertices[c + 2]
        );
    }
    return new Blob([buffer], { type: 'model/stl' });
}

/** Translate every mesh in XY so the combined layout is centered on the origin. */
function centerMeshesXY(meshes: IndexedMesh[]) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const mesh of meshes) {
        for (let i = 0; i < mesh.vertices.length; i += 3) {
            const x = mesh.vertices[i];
            const y = mesh.vertices[i + 1];
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    if (!Number.isFinite(minX)) return;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    for (const mesh of meshes) {
        for (let i = 0; i < mesh.vertices.length; i += 3) {
            mesh.vertices[i] -= cx;
            mesh.vertices[i + 1] -= cy;
        }
    }
}

/**
 * Combined multi-material 3MF for one or more tiles laid out along X.
 *
 * Each filament is its own independently-arrangeable object, with its black base
 * and colored wedge as two grouped parts inside it. Keeping base + color as parts
 * of one object (rather than separate objects) avoids the "objects at multiple
 * heights" merge prompt, while keeping the tiles as separate objects lets the
 * slicer auto-arrange them and print by color. An embedded Bambu/Orca project
 * (`model_settings.config` + `project_settings.config`) assigns the base to
 * extruder 1 and each filament to its own extruder with the matching colour — that
 * is what colours the parts rather than leaving them all white.
 */
export async function generateCalibration3mf(
    tiles: CalibrationTile[],
    options: CalibrationPrintOptions,
    profileFilaments: CalibrationProfileFilament[],
    multiHead?: { heads: number }
): Promise<Blob> {
    // Slots follow the profile order so they line up with the user's AMS/machine
    // (slot 1 = profile filament 1, etc.) — this keeps the base off slot 1, which
    // slicers reserve for the machine's active filament, and uses real filaments
    // rather than an invented phantom base.
    const slotForId = new Map<string, number>(); // filament id -> 1-based slot
    const slotColors: string[] = [];
    const slotNames: string[] = [];
    const ensureSlot = (id: string, hex: string, name: string): number => {
        let slot = slotForId.get(id);
        if (slot === undefined) {
            slot = slotColors.length + 1; // 1-based
            slotForId.set(id, slot);
            slotColors.push(normalizeHexColor(hex, '#808080'));
            slotNames.push(name);
        }
        return slot;
    };
    for (const f of profileFilaments) ensureSlot(f.id, f.color, f.name);
    // Defensive: register any tile filament missing from the profile list.
    for (const tile of tiles) {
        ensureSlot(tile.baseFilamentId, tile.baseColor, 'Base');
        ensureSlot(tile.filamentId, tile.color, tile.name);
    }

    const baseMaterialsXml = slotColors.map((hex, i) => materialXml(slotNames[i], hex)).join('');

    // Multi-head: the whole batch must fit on the heads; parts print on physical
    // heads instead of profile slots, and materials keep the real filament colors.
    const headPlan = multiHead ? planCalibrationTileHeads(tiles, multiHead.heads, options) : null;
    const basePhaseHeads = headPlan?.phaseHeads[0];
    const wedgePhaseHeads = headPlan?.phaseHeads[headPlan.phaseHeads.length - 1];
    const colorById = new Map<string, string>();
    for (const [id, slot] of slotForId) colorById.set(id, slotColors[slot - 1]);

    // Every filament uses the same geometry. Only materials and placement differ.
    const { baseBoxes, colorBoxes } = buildTileGeometry(options);
    const baseMesh = buildMesh(baseBoxes);
    const colorMesh = buildMesh(colorBoxes);
    centerMeshesXY([baseMesh, colorMesh]);
    const baseXml = await meshXml(baseMesh, 4);
    const colorXml = await meshXml(colorMesh, 4);

    // Initial Y spacing so the tile objects don't overlap before auto-arrange.
    const rowPitch = options.patchSize + options.gap * 3.5 + 4;
    // Place the whole column of tiles on the plate, since slicers keep project positions.
    const tileBounds = emptyPlateBounds();
    for (const mesh of [baseMesh, colorMesh]) {
        for (let i = 0; i < mesh.vertices.length; i += 3) {
            addPlatePoint(tileBounds, mesh.vertices[i], mesh.vertices[i + 1]);
        }
    }
    const placement = platePlacement({
        ...tileBounds,
        maxY: tileBounds.maxY + Math.max(0, tiles.length - 1) * rowPitch,
    });

    let nextId = 2; // 1 is the basematerials group
    const objects: string[] = [];
    const buildItems: string[] = [];
    const settingObjects: string[] = [];
    const tileIds: number[] = [];

    tiles.forEach((tile, index) => {
        const baseSlot = ensureSlot(tile.baseFilamentId, tile.baseColor, 'Base');
        const colorSlot = ensureSlot(tile.filamentId, tile.color, tile.name);
        const baseObjId = nextId++;
        const colorObjId = nextId++;
        const tileObjId = nextId++;

        const colorExtruder = wedgePhaseHeads?.get(tile.filamentId) ?? colorSlot;
        const baseExtruder =
            basePhaseHeads?.get(tile.baseFilamentId) ?? (headPlan ? colorExtruder : baseSlot);
        const base = calibrationPart(baseObjId, 'Base', baseExtruder, baseXml, baseSlot - 1);
        const color = calibrationPart(
            colorObjId,
            tile.name,
            colorExtruder,
            colorXml,
            colorSlot - 1
        );
        objects.push(
            base.object,
            color.object,
            calibrationAssembly(tileObjId, tile.name, [baseObjId, colorObjId])
        );
        const ty = Number((placement.y + index * rowPitch).toFixed(4));
        buildItems.push(
            `<item objectid="${tileObjId}" p:UUID="${randomUuid()}" transform="${translationTransform(placement.x, ty)}"/>`
        );

        settingObjects.push(
            modelSettingsObjectXml(
                tileObjId,
                tile.name,
                colorExtruder,
                base.settings + color.settings,
                // Kept when the user picks a printer, whose own process would replace it.
                { layer_height: options.layerHeight.toString() }
            )
        );
        tileIds.push(tileObjId);
    });

    const model =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        modelStartTag() +
        `<metadata name="BambuStudio:3mfVersion">1</metadata>` +
        `<resources>` +
        `<basematerials id="1">${baseMaterialsXml}</basematerials>` +
        objects.join('') +
        `</resources>` +
        `<build p:UUID="${randomUuid()}">${buildItems.join('')}</build>` +
        `</model>`;

    // Per-object/part extruder assignment (Bambu/Orca/Creality read this for
    // colors). No <assemble> block: the tiles stay independent, arrangeable objects.
    const modelSettings = modelSettingsXml(settingObjects.join(''), plateXml(tileIds));

    const firstLayerHeight = printableFirstLayerHeight(
        options.layerHeight,
        options.firstLayerHeight
    );
    if (headPlan) {
        // One extruder slot per head, showing the filament it starts with.
        const headColors = headPlan.events[0].loads.map((id) => colorById.get(id) ?? '#FFFFFF');
        return calibrationArchive(
            model,
            modelSettings,
            headColors,
            options.layerHeight,
            firstLayerHeight,
            undefined,
            {
                heads: headPlan.heads,
                pauses: headPauseLayers(headPlan, (id) => colorById.get(id)),
            }
        );
    }
    return calibrationArchive(
        model,
        modelSettings,
        slotColors,
        options.layerHeight,
        firstLayerHeight
    );
}
