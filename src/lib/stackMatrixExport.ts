import type { StackMatrixCalibrationV1 } from './appearanceProfile';
import { stackMatrixPhysicalSize } from './stackMatrixCalibration.ts';
import {
    calibrationArchive,
    calibrationAssembly,
    calibrationPart,
    materialXml,
    meshXml,
    type IndexedMesh as Mesh,
} from './calibration3mf.ts';
import {
    modelSettingsObjectXml,
    modelSettingsXml,
    modelStartTag,
    platePlacement,
    plateXml,
    translationTransform,
} from './package3mf.ts';
import { randomUuid } from './uuid.ts';
import { yieldToEventLoop } from './yield.ts';

interface MeshPart {
    filamentIndex: number;
    mesh: Mesh;
    name: string;
}

const RECIPE_MESH_GROUP_COUNT = 8;

function emptyMesh(): Mesh {
    return { vertices: [], triangles: [] };
}

function appendBox(
    mesh: Mesh,
    x0: number,
    y0: number,
    z0: number,
    w: number,
    d: number,
    h: number
) {
    const base = mesh.vertices.length / 3;
    const x1 = x0 + w;
    const y1 = y0 + d;
    const z1 = z0 + h;
    mesh.vertices.push(
        x0,
        y0,
        z0,
        x1,
        y0,
        z0,
        x1,
        y1,
        z0,
        x0,
        y1,
        z0,
        x0,
        y0,
        z1,
        x1,
        y0,
        z1,
        x1,
        y1,
        z1,
        x0,
        y1,
        z1
    );
    const faces = [
        0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3,
        0, 4, 3, 4, 7,
    ];
    for (const index of faces) mesh.triangles.push(base + index);
}

function cellOrigin(
    record: StackMatrixCalibrationV1,
    row: number,
    column: number
): { x: number; y: number } {
    const pitch = record.grid.patchSize + record.grid.gap;
    const size = stackMatrixPhysicalSize(record);
    const physicalRow = record.grid.rows + 1 - row;
    return {
        x: column * pitch - size.width / 2,
        y: physicalRow * pitch - size.height / 2,
    };
}

function appendRecipe(
    meshes: Mesh[][],
    record: StackMatrixCalibrationV1,
    stack: readonly number[],
    row: number,
    column: number,
    foundationHeight: number
) {
    const { x, y } = cellOrigin(record, row, column);
    if (record.schemaVersion === 2) {
        // Adaptive boards can be much deeper than legacy wedges. In particular,
        // backing padding is one contiguous run, not dozens of separate cubes.
        // X/Y parity still separates every neighboring cell in a mesh object;
        // repeated runs of the same material in one cell have another material
        // between them. Coalescing only vertical runs therefore keeps each shell
        // closed and prevents coincident faces within a mesh object.
        for (let start = 0; start < stack.length; ) {
            const filamentIndex = stack[start];
            let end = start + 1;
            while (end < stack.length && stack[end] === filamentIndex) end++;
            const group = ((column & 1) << 2) | ((row & 1) << 1) | (start & 1);
            appendBox(
                meshes[filamentIndex][group],
                x,
                y,
                foundationHeight + start * record.process.layerHeight,
                record.grid.patchSize,
                record.grid.patchSize,
                (end - start) * record.process.layerHeight
            );
            start = end;
        }
        return;
    }
    stack.forEach((filamentIndex, layerIndex) => {
        // Cubes in one parity group are separated by at least one complete voxel in
        // x, y, or z. This keeps every mesh object closed and manifold while the
        // parent assembly can still group all pieces by their physical material.
        const group = ((column & 1) << 2) | ((row & 1) << 1) | (layerIndex & 1);
        appendBox(
            meshes[filamentIndex][group],
            x,
            y,
            foundationHeight + layerIndex * record.process.layerHeight,
            record.grid.patchSize,
            record.grid.patchSize,
            record.process.layerHeight
        );
    });
}

/** Whether a matrix fits a multi-head printer: one head per matrix filament. */
export function stackMatrixFitsHeads(
    record: Pick<StackMatrixCalibrationV1, 'filaments'>,
    heads: number | undefined
): heads is number {
    return heads !== undefined && heads >= 2 && record.filaments.length <= heads;
}

/**
 * Stack Matrix 3MF. Every matrix layer can need every filament at once, so
 * a multi-head printer can't reload mid-print: with `heads`, a matrix that
 * fits pins filament k to head k (no pauses) and declares exactly that many
 * heads. A matrix with more filaments than heads keeps the single-nozzle/AMS
 * layout.
 */
export async function generateStackMatrix3mf(
    record: StackMatrixCalibrationV1,
    options: { heads?: number } = {}
): Promise<Blob> {
    let lastYield = performance.now();
    const yieldIfNeeded =
        record.schemaVersion === 2
            ? async () => {
                  if (performance.now() - lastYield < 12) return;
                  await yieldToEventLoop();
                  lastYield = performance.now();
              }
            : undefined;
    const recipeMeshes = record.filaments.map(() =>
        Array.from({ length: RECIPE_MESH_GROUP_COUNT }, emptyMesh)
    );
    const foundationMesh = emptyMesh();
    const size = stackMatrixPhysicalSize(record);
    const foundationHeight = record.foundationLayerThicknesses.reduce(
        (sum, thickness) => sum + thickness,
        0
    );
    appendBox(
        foundationMesh,
        -size.width / 2,
        -size.height / 2,
        0,
        size.width,
        size.height,
        foundationHeight
    );

    for (const sample of record.samples) {
        appendRecipe(
            recipeMeshes,
            record,
            sample.stack,
            sample.row + 1,
            sample.column + 1,
            foundationHeight
        );
        if (yieldIfNeeded && sample.index % 32 === 0) await yieldIfNeeded();
    }
    const markerPositions = [
        [0, 0],
        [0, record.grid.columns + 1],
        [record.grid.rows + 1, record.grid.columns + 1],
        [record.grid.rows + 1, 0],
    ] as const;
    record.cornerStacks.forEach((stack, index) => {
        const [row, column] = markerPositions[index];
        appendRecipe(recipeMeshes, record, stack, row, column, foundationHeight);
    });

    const meshParts: MeshPart[] = [
        {
            filamentIndex: record.backingFilamentIndex,
            mesh: foundationMesh,
            name: `${record.filaments[record.backingFilamentIndex].name} foundation`,
        },
    ];
    recipeMeshes.forEach((groups, filamentIndex) => {
        groups.forEach((mesh, group) => {
            if (mesh.triangles.length === 0) return;
            meshParts.push({
                filamentIndex,
                mesh,
                name: `${record.filaments[filamentIndex].name} matrix group ${group + 1}`,
            });
        });
    });

    const objects: string[] = [];
    const partSettings: string[] = [];
    const partIds: number[] = [];
    for (const { mesh, filamentIndex, name } of meshParts) {
        if (yieldIfNeeded) await yieldIfNeeded();
        const id = partIds.length + 2;
        partIds.push(id);
        const part = calibrationPart(
            id,
            name,
            filamentIndex + 1,
            await meshXml(mesh, 6, yieldIfNeeded)
        );
        objects.push(part.object);
        partSettings.push(part.settings);
    }
    const parentId = partIds.length + 2;
    objects.push(calibrationAssembly(parentId, 'Kromacut Stack Matrix', partIds));
    // The board is centered on the origin; slicers keep project positions, so move it onto the plate.
    const placement = platePlacement({
        minX: -size.width / 2,
        maxX: size.width / 2,
        minY: -size.height / 2,
        maxY: size.height / 2,
    });
    const materials = record.filaments.map((f) => materialXml(f.name, f.color)).join('');
    const model =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        modelStartTag() +
        `<metadata name="BambuStudio:3mfVersion">1</metadata>` +
        `<resources><basematerials id="1">${materials}</basematerials>${objects.join('')}</resources>` +
        `<build p:UUID="${randomUuid()}"><item objectid="${parentId}" p:UUID="${randomUuid()}" transform="${translationTransform(placement.x, placement.y)}"/></build>` +
        `</model>`;
    const modelSettings = modelSettingsXml(
        modelSettingsObjectXml(
            parentId,
            'Kromacut Stack Matrix',
            undefined,
            partSettings.join(''),
            // Kept when the user picks a printer, whose own process would replace it.
            { layer_height: record.process.layerHeight.toString() }
        ),
        plateXml([parentId])
    );
    const colors = record.filaments.map((f) => f.color);
    if (stackMatrixFitsHeads(record, options.heads)) {
        const heads = options.heads;
        return calibrationArchive(
            model,
            modelSettings,
            Array.from({ length: heads }, (_, head) => colors[head] ?? '#FFFFFF'),
            record.process.layerHeight,
            record.process.firstLayerHeight,
            record,
            { heads }
        );
    }
    return calibrationArchive(
        model,
        modelSettings,
        colors,
        record.process.layerHeight,
        record.process.firstLayerHeight,
        record
    );
}
