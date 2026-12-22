import * as THREE from 'three';

/** Grid line spacings in mm with the longest model side each suits; most prints get 10 mm. */
const CELL_SIZES = [
    [10, 400],
    [100, 4000],
    [1000, 40000],
] as const;
/** Empty cells left around the model on every side. */
const MARGIN_CELLS = 3;
export const PRINT_BED_NAME = 'KromacutPrintBed';
const LINE_COLORS = { dark: 0x3a3f47, light: 0xc5ccd6 };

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

/**
 * The grid shown under the 3D preview. It belongs to the scene, never to the model group, so
 * exports and mesh checks do not see it.
 */
export function createPrintBed(dark: boolean) {
    const material = new THREE.LineBasicMaterial({ toneMapped: false });
    const lines = new THREE.LineSegments(new THREE.BufferGeometry(), material);
    lines.name = PRINT_BED_NAME;
    lines.visible = false;
    const setDark = (value: boolean) => {
        material.color.setHex(value ? LINE_COLORS.dark : LINE_COLORS.light);
    };
    setDark(dark);
    return {
        object: lines,
        setDark,
        place(model: THREE.Box3) {
            lines.geometry.dispose();
            lines.geometry = new THREE.BufferGeometry();
            lines.geometry.setAttribute(
                'position',
                new THREE.Float32BufferAttribute(printBedLines(model), 3)
            );
        },
        dispose() {
            lines.geometry.dispose();
            material.dispose();
        },
    };
}
