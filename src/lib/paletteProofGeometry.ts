import * as THREE from 'three';

import type { FinalPrintableStackSnapshot } from '../types/appearance';
import { CALIBRATION_CORNER_SEGMENTS, roundedRectOutline } from './calibrationGeometry.ts';
import type { PaletteProofCell, PaletteProofSpec } from './paletteProof';
import { validatePaletteProofSpec } from './paletteProof.ts';
import { messageList } from './messageCode.ts';
import { MessageError } from './messageError.ts';

interface PaletteProofCellBounds {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

interface PaletteProofGeometryResult {
    object: THREE.Group;
    usedLayerCount: number;
    reinforcementLayerCount: number;
    activeCellIdsByLayer: readonly (readonly string[])[];
}

interface IndexedMeshData {
    positions: number[];
    indices: number[];
}

type Point2 = readonly [number, number];

function appendPolygonPrism(
    target: IndexedMeshData,
    inputContour: readonly Point2[],
    z0: number,
    z1: number,
    inputHoles: readonly (readonly Point2[])[] = []
): void {
    if (inputContour.length < 3 || z1 <= z0) return;

    const outerVectors = inputContour.map(([x, y]) => new THREE.Vector2(x, y));
    const contour = THREE.ShapeUtils.isClockWise(outerVectors)
        ? [...inputContour].reverse()
        : [...inputContour];
    const holes = inputHoles.map((inputHole) => {
        const vectors = inputHole.map(([x, y]) => new THREE.Vector2(x, y));
        return THREE.ShapeUtils.isClockWise(vectors) ? [...inputHole] : [...inputHole].reverse();
    });
    const rings = [contour, ...holes];
    const flattened = rings.flat();
    const triangles = THREE.ShapeUtils.triangulateShape(
        contour.map(([x, y]) => new THREE.Vector2(x, y)),
        holes.map((hole) => hole.map(([x, y]) => new THREE.Vector2(x, y)))
    );
    const vertexOffset = target.positions.length / 3;

    for (const [x, y] of flattened) target.positions.push(x, y, z0);
    for (const [x, y] of flattened) target.positions.push(x, y, z1);

    const topOffset = vertexOffset + flattened.length;
    for (const triangle of triangles) {
        const a = triangle[0];
        let b = triangle[1];
        let c = triangle[2];
        const [ax, ay] = flattened[a];
        const [bx, by] = flattened[b];
        const [cx, cy] = flattened[c];
        if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0) {
            [b, c] = [c, b];
        }

        target.indices.push(topOffset + a, topOffset + b, topOffset + c);
        target.indices.push(vertexOffset + a, vertexOffset + c, vertexOffset + b);
    }

    let ringOffset = 0;
    for (const ring of rings) {
        for (let index = 0; index < ring.length; index++) {
            const next = (index + 1) % ring.length;
            const bottomA = vertexOffset + ringOffset + index;
            const bottomB = vertexOffset + ringOffset + next;
            const topA = topOffset + ringOffset + index;
            const topB = topOffset + ringOffset + next;
            target.indices.push(bottomA, bottomB, topB, bottomA, topB, topA);
        }
        ringOffset += ring.length;
    }
}

function appendRoundedBox(
    target: IndexedMeshData,
    bounds: PaletteProofCellBounds,
    z0: number,
    z1: number,
    radius: number
) {
    const resolvedRadius = Math.min(
        radius,
        (bounds.x1 - bounds.x0) / 2 - 0.01,
        (bounds.y1 - bounds.y0) / 2 - 0.01
    );
    appendPolygonPrism(
        target,
        roundedRectOutline(
            bounds.x0,
            bounds.y0,
            bounds.x1,
            bounds.y1,
            resolvedRadius,
            CALIBRATION_CORNER_SEGMENTS,
            { bl: true, br: true, tr: true, tl: true }
        ),
        z0,
        z1
    );
}

function appendTouchingCellUnionPrism(
    target: IndexedMeshData,
    spec: PaletteProofSpec,
    cells: readonly PaletteProofCell[],
    z0: number,
    z1: number
): void {
    if (cells.length === 0 || z1 <= z0) return;

    type Point = readonly [number, number];
    const boundaryEdges = new Map<string, readonly [Point, Point]>();
    const vertexIndices = new Map<string, number>();
    const vertexIndex = (x: number, y: number, z: number): number => {
        const key = `${x.toFixed(9)}:${y.toFixed(9)}:${z.toFixed(9)}`;
        const existing = vertexIndices.get(key);
        if (existing !== undefined) return existing;
        const index = target.positions.length / 3;
        target.positions.push(x, y, z);
        vertexIndices.set(key, index);
        return index;
    };
    const edgeKey = (left: Point, right: Point): string => {
        const leftKey = `${left[0].toFixed(9)}:${left[1].toFixed(9)}`;
        const rightKey = `${right[0].toFixed(9)}:${right[1].toFixed(9)}`;
        return leftKey < rightKey ? `${leftKey}|${rightKey}` : `${rightKey}|${leftKey}`;
    };

    for (const cell of cells) {
        const bounds = paletteProofCellBounds(spec, cell.row, cell.column);
        const bl: Point = [bounds.x0, bounds.y0];
        const br: Point = [bounds.x1, bounds.y0];
        const tr: Point = [bounds.x1, bounds.y1];
        const tl: Point = [bounds.x0, bounds.y1];
        const bottom = [
            vertexIndex(bl[0], bl[1], z0),
            vertexIndex(br[0], br[1], z0),
            vertexIndex(tr[0], tr[1], z0),
            vertexIndex(tl[0], tl[1], z0),
        ];
        const top = [
            vertexIndex(bl[0], bl[1], z1),
            vertexIndex(br[0], br[1], z1),
            vertexIndex(tr[0], tr[1], z1),
            vertexIndex(tl[0], tl[1], z1),
        ];
        target.indices.push(top[0], top[1], top[2], top[0], top[2], top[3]);
        target.indices.push(bottom[0], bottom[2], bottom[1], bottom[0], bottom[3], bottom[2]);

        for (const edge of [
            [bl, br],
            [br, tr],
            [tr, tl],
            [tl, bl],
        ] as const) {
            const key = edgeKey(edge[0], edge[1]);
            if (boundaryEdges.has(key)) boundaryEdges.delete(key);
            else boundaryEdges.set(key, edge);
        }
    }

    for (const [start, end] of boundaryEdges.values()) {
        const bottomStart = vertexIndex(start[0], start[1], z0);
        const bottomEnd = vertexIndex(end[0], end[1], z0);
        const topStart = vertexIndex(start[0], start[1], z1);
        const topEnd = vertexIndex(end[0], end[1], z1);
        target.indices.push(
            bottomStart,
            bottomEnd,
            topEnd,
            bottomStart,
            topEnd,
            topStart
        );
    }
}

function createBufferGeometry(data: IndexedMeshData): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
    geometry.setIndex(data.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
}

export function paletteProofCellBounds(
    spec: PaletteProofSpec,
    row: number,
    column: number
): PaletteProofCellBounds {
    if (
        row < 0 ||
        row >= spec.layout.rowCount ||
        column < 0 ||
        column >= spec.layout.columnCount
    ) {
        throw new MessageError('messages:proof.outOfBounds', { row, column });
    }

    const pitch = spec.layout.patchSizeMm + spec.layout.gapMm;
    const left = -spec.layout.widthMm / 2 + spec.layout.marginMm;
    const bottom = -spec.layout.heightMm / 2 + spec.layout.marginMm;
    const targetRows = spec.layout.matrixOrientation === 'target-rows';
    const x0 = left + (targetRows ? row : column) * pitch;
    const y0 =
        bottom +
        (targetRows
            ? spec.layout.columnCount - 1 - column
            : spec.layout.rowCount - 1 - row) *
            pitch;
    return {
        x0,
        y0,
        x1: x0 + spec.layout.patchSizeMm,
        y1: y0 + spec.layout.patchSizeMm,
    };
}

function foundationContour(spec: PaletteProofSpec): Point2[] {
    const x0 = -spec.layout.widthMm / 2;
    const y0 = -spec.layout.heightMm / 2;
    const x1 = spec.layout.widthMm / 2;
    const y1 = spec.layout.heightMm / 2;
    const notch = spec.layout.notchSizeMm;
    const radius = spec.layout.cornerRadiusMm;
    const contour = roundedRectOutline(
        x0,
        y0,
        x1,
        y1,
        radius,
        CALIBRATION_CORNER_SEGMENTS,
        { bl: true, br: true, tr: true, tl: false }
    );
    const sharpTopLeft = contour.findIndex(([x, y]) => x === x0 && y === y1);
    if (sharpTopLeft < 0) throw new MessageError('messages:proof.notchFailed');
    contour.splice(
        sharpTopLeft,
        1,
        [x0 + notch, y1],
        [x0 + notch, y1 - notch],
        [x0, y1 - notch]
    );
    return contour;
}

function reinforcementHoles(spec: PaletteProofSpec): Point2[][] {
    const clearance = spec.layout.reinforcementClearanceMm ?? 0;
    const holes: Point2[][] = [];
    for (let row = 0; row < spec.layout.rowCount; row++) {
        for (let column = 0; column < spec.layout.columnCount; column++) {
            const bounds = paletteProofCellBounds(spec, row, column);
            holes.push(
                roundedRectOutline(
                    bounds.x0 - clearance,
                    bounds.y0 - clearance,
                    bounds.x1 + clearance,
                    bounds.y1 + clearance,
                    spec.layout.cornerRadiusMm + clearance,
                    CALIBRATION_CORNER_SEGMENTS,
                    { bl: true, br: true, tr: true, tl: true }
                )
            );
        }
    }
    return holes;
}

function createLayerMesh(
    snapshot: FinalPrintableStackSnapshot,
    layerIndex: number,
    data: IndexedMeshData,
    activeCells: readonly PaletteProofCell[]
): THREE.Mesh {
    const layer = snapshot.layers[layerIndex];
    const material = new THREE.MeshStandardMaterial({ color: layer.filamentColor });
    const mesh = new THREE.Mesh(createBufferGeometry(data), material);
    mesh.name = `Palette Proof Layer ${layerIndex + 1}`;
    mesh.userData.kromacutExportGroup = `palette-proof-layer-${layerIndex + 1}`;
    mesh.userData.kromacutFilamentHex = layer.filamentColor;
    mesh.userData.kromacutMaterialKey = `filament:${layer.filamentId}`;
    mesh.userData.kromacutPartName = mesh.name;
    mesh.userData.paletteProofLayerIndex = layerIndex;
    mesh.userData.paletteProofCellIds = activeCells.map((cell) => cell.id);
    return mesh;
}

export function buildPaletteProofGeometry(
    snapshot: FinalPrintableStackSnapshot,
    spec: PaletteProofSpec
): PaletteProofGeometryResult {
    const validationErrors = validatePaletteProofSpec(snapshot, spec);
    if (validationErrors.length > 0) {
        throw new MessageError('messages:proof.invalidSpecification', {
            details: messageList(validationErrors, '; '),
        });
    }
    if (!spec.comparisonEnabled || spec.cells.length === 0) {
        throw new MessageError('messages:proof.prefixesRequired');
    }

    const maxPrefixIndex = Math.max(...spec.cells.map((cell) => cell.prefixIndex));
    if (maxPrefixIndex >= snapshot.layers.length) {
        throw new MessageError('messages:proof.layerOutsideStack');
    }

    const object = new THREE.Group();
    object.name = `Palette Proof ${spec.id}`;
    object.userData.paletteProofId = spec.id;
    object.userData.paletteProofSnapshotFingerprint = snapshot.fingerprint;
    const activeCellIdsByLayer: string[][] = [];
    const reinforcementLayerCount = spec.layout.reinforcementLayers ?? 0;

    for (let layerIndex = 0; layerIndex <= maxPrefixIndex; layerIndex++) {
        const layer = snapshot.layers[layerIndex];
        const data: IndexedMeshData = { positions: [], indices: [] };
        const activeCells =
            layerIndex === 0
                ? []
                : spec.cells.filter((cell) => cell.prefixIndex >= layerIndex);

        if (layerIndex === 0) {
            appendPolygonPrism(data, foundationContour(spec), layer.startHeight, layer.endHeight);
        } else {
            if (layerIndex <= reinforcementLayerCount) {
                appendPolygonPrism(
                    data,
                    foundationContour(spec),
                    layer.startHeight,
                    layer.endHeight,
                    reinforcementHoles(spec)
                );
            }
            if (spec.layout.gapMm === 0) {
                appendTouchingCellUnionPrism(
                    data,
                    spec,
                    activeCells,
                    layer.startHeight,
                    layer.endHeight
                );
            } else {
                for (const cell of activeCells) {
                    appendRoundedBox(
                        data,
                        paletteProofCellBounds(spec, cell.row, cell.column),
                        layer.startHeight,
                        layer.endHeight,
                        spec.layout.cornerRadiusMm
                    );
                }
            }
        }

        if (data.indices.length === 0) {
            throw new MessageError('messages:proof.emptyLayer', { layer: layerIndex + 1 });
        }
        object.add(createLayerMesh(snapshot, layerIndex, data, activeCells));
        activeCellIdsByLayer.push(activeCells.map((cell) => cell.id));
    }

    return {
        object,
        usedLayerCount: maxPrefixIndex + 1,
        reinforcementLayerCount,
        activeCellIdsByLayer,
    };
}

export function disposePaletteProofGeometry(object: THREE.Object3D): void {
    object.traverse((child) => {
        if (!(child as THREE.Mesh).isMesh) return;
        const mesh = child as THREE.Mesh;
        mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material.dispose();
    });
}
