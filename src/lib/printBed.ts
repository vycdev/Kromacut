import * as THREE from 'three';
import { placeOnBed, type PrinterBed } from './printerBed.ts';

/** Grid line spacings in mm with the longest model side each suits; most prints get 10 mm. */
const CELL_SIZES = [
    [10, 400],
    [100, 4000],
    [1000, 40000],
] as const;
/** Grid spacing in mm on the user's bed, which is at most 1000 mm wide. */
const BED_CELL = 10;
/** Empty cells left around the model on every side. */
const MARGIN_CELLS = 3;
export const PRINT_BED_NAME = 'KromacutPrintBed';
const LINE_COLORS = { dark: 0x3a3f47, light: 0xc5ccd6 };
const EDGE_COLORS = { dark: 0x8b939f, light: 0x7f8996 };

/** Grid spacing in mm for a model whose longer side is `size` mm. */
export function printBedCellSize(size: number): number {
    const fitting = CELL_SIZES.find(([, longest]) => size <= longest);
    return fitting ? fitting[0] : 10 ** Math.ceil(Math.log10(size / 40));
}

/** Line end points (x, y, z triples) of a grid centered under `model`. */
export function printBedLines(model: THREE.Box3): number[] {
    const size = model.getSize(new THREE.Vector3());
    const center = model.getCenter(new THREE.Vector3());
    const longest = Math.max(size.x, size.y);
    const cell = printBedCellSize(longest);
    const halfX = (Math.ceil(size.x / 2 / cell) + MARGIN_CELLS) * cell;
    const halfY = (Math.ceil(size.y / 2 / cell) + MARGIN_CELLS) * cell;
    // Just below the first layer, so the two never flicker through each other.
    const z = model.min.z - longest * 0.0005;
    const points: number[] = [];
    for (let x = -halfX; x <= halfX + cell / 2; x += cell) {
        points.push(center.x + x, center.y - halfY, z, center.x + x, center.y + halfY, z);
    }
    for (let y = -halfY; y <= halfY + cell / 2; y += cell) {
        points.push(center.x - halfX, center.y + y, z, center.x + halfX, center.y + y, z);
    }
    return points;
}

/** The outline of the user's bed with `model` in its middle, and the grid inside it. */
export function printerBedLines(model: THREE.Box3, bed: PrinterBed) {
    const size = model.getSize(new THREE.Vector3());
    const center = model.getCenter(new THREE.Vector3());
    const { width, depth } = placeOnBed(size.x, size.y, bed);
    const z = model.min.z - Math.max(width, depth, size.x, size.y) * 0.0005;
    const [left, right] = [center.x - width / 2, center.x + width / 2];
    const [front, back] = [center.y - depth / 2, center.y + depth / 2];
    const across = (y: number) => [left, y, z, right, y, z];
    const along = (x: number) => [x, front, z, x, back, z];
    const grid: number[] = [];
    for (let x = left + BED_CELL; x < right; x += BED_CELL) grid.push(...along(x));
    for (let y = front + BED_CELL; y < back; y += BED_CELL) grid.push(...across(y));
    return { grid, edge: [...along(left), ...along(right), ...across(front), ...across(back)] };
}

/**
 * The grid shown under the 3D preview. It belongs to the scene, never to the model group, so
 * exports and mesh checks do not see it.
 */
export function createPrintBed(dark: boolean) {
    const material = new THREE.LineBasicMaterial({ toneMapped: false });
    const lines = new THREE.LineSegments(new THREE.BufferGeometry(), material);
    lines.name = PRINT_BED_NAME;
    lines.visible = false;
    const edgeMaterial = new THREE.LineBasicMaterial({ toneMapped: false });
    const edge = new THREE.LineSegments(new THREE.BufferGeometry(), edgeMaterial);
    lines.add(edge);
    const setDark = (value: boolean) => {
        material.color.setHex(value ? LINE_COLORS.dark : LINE_COLORS.light);
        edgeMaterial.color.setHex(value ? EDGE_COLORS.dark : EDGE_COLORS.light);
    };
    const setLines = (object: THREE.LineSegments, points: number[]) => {
        object.geometry.dispose();
        object.geometry = new THREE.BufferGeometry();
        object.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    };
    setDark(dark);
    return {
        object: lines,
        setDark,
        /** Draws the user's bed under `model`, or a grid that follows it when none is known. */
        place(model: THREE.Box3, bed: PrinterBed | null = null) {
            const drawn = bed
                ? printerBedLines(model, bed)
                : { grid: printBedLines(model), edge: [] };
            setLines(lines, drawn.grid);
            setLines(edge, drawn.edge);
        },
        dispose() {
            lines.geometry.dispose();
            edge.geometry.dispose();
            material.dispose();
            edgeMaterial.dispose();
        },
    };
}
