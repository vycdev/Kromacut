import assert from 'node:assert/strict';
import { generateGreedyMesh, generateSmoothMesh, type MeshData } from '../../src/lib/meshing.ts';
import type { RasterMask } from '../imageFixtures.ts';
import { inspectMeshIntegrity, type MeshIntegrityReport } from '../meshDiagnostics.ts';

export type MeshGenerator = typeof generateSmoothMesh;

export const NO_YIELD_OPTIONS = {
    yieldIntervalMs: Infinity,
    onYield: async () => undefined,
};

export const EXPORT_MESHERS: Array<{ name: string; generate: MeshGenerator }> = [
    { name: 'greedy', generate: generateGreedyMesh },
    { name: 'smooth', generate: generateSmoothMesh },
    ...(['minimal', 'aggressive'] as const).map((strength) => ({
        name: `smooth ${strength}`,
        generate: (...args: Parameters<typeof generateSmoothMesh>) => {
            const [pixels, width, height, thickness, zOffset, pixelSize, heightScale, options] =
                args;
            return generateSmoothMesh(
                pixels,
                width,
                height,
                thickness,
                zOffset,
                pixelSize,
                heightScale,
                { ...options, strength }
            );
        },
    })),
];

export function maskFromRows(rows: string[]): RasterMask {
    const width = rows[0]?.length ?? 0;
    const height = rows.length;
    const activePixels = new Uint8Array(width * height);
    let activeCount = 0;

    for (let y = 0; y < height; y++) {
        assert.equal(rows[y].length, width, 'All mask rows must be the same width');
        for (let x = 0; x < width; x++) {
            if (rows[y][x] === '#') {
                activePixels[y * width + x] = 1;
                activeCount++;
            }
        }
    }

    return { activePixels, width, height, activeCount };
}

export function hasFractionalXY(mesh: MeshData, pixelSize: number): boolean {
    for (let i = 0; i + 2 < mesh.positions.length; i += 3) {
        const x = mesh.positions[i] / pixelSize;
        const y = mesh.positions[i + 1] / pixelSize;

        if (Math.abs(x - Math.round(x)) > 1e-4 || Math.abs(y - Math.round(y)) > 1e-4) {
            return true;
        }
    }

    return false;
}

/** The integrity counts and bounds that explain a failed mesh assertion. */
export function reportForMessage(report: MeshIntegrityReport) {
    return JSON.stringify(
        {
            vertexCount: report.vertexCount,
            triangleCount: report.triangleCount,
            invalidPositionCount: report.invalidPositionCount,
            invalidIndexCount: report.invalidIndexCount,
            degenerateTriangleCount: report.degenerateTriangleCount,
            duplicateTriangleCount: report.duplicateTriangleCount,
            boundaryEdgeCount: report.boundaryEdgeCount,
            nonManifoldEdgeCount: report.nonManifoldEdgeCount,
            inconsistentWindingEdgeCount: report.inconsistentWindingEdgeCount,
            signedVolume: report.signedVolume,
            bounds: report.bounds,
        },
        null,
        2
    );
}

/**
 * Counts cap triangles at the mesh's lowest and highest Z that face the wrong
 * way: top caps must wind counter-clockwise seen from above, bottom caps
 * clockwise.
 */
function inspectCapWinding(mesh: MeshData) {
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let offset = 2; offset < mesh.positions.length; offset += 3) {
        minZ = Math.min(minZ, mesh.positions[offset]);
        maxZ = Math.max(maxZ, mesh.positions[offset]);
    }

    let reversedTopCount = 0;
    let reversedBottomCount = 0;
    for (let offset = 0; offset + 2 < mesh.indices.length; offset += 3) {
        const a = mesh.indices[offset] * 3;
        const b = mesh.indices[offset + 1] * 3;
        const c = mesh.indices[offset + 2] * 3;
        const za = mesh.positions[a + 2];
        const zb = mesh.positions[b + 2];
        const zc = mesh.positions[c + 2];
        const area2 =
            (mesh.positions[b] - mesh.positions[a]) *
                (mesh.positions[c + 1] - mesh.positions[a + 1]) -
            (mesh.positions[b + 1] - mesh.positions[a + 1]) *
                (mesh.positions[c] - mesh.positions[a]);
        const isTop =
            Math.abs(za - maxZ) <= 1e-7 &&
            Math.abs(zb - maxZ) <= 1e-7 &&
            Math.abs(zc - maxZ) <= 1e-7;
        const isBottom =
            Math.abs(za - minZ) <= 1e-7 &&
            Math.abs(zb - minZ) <= 1e-7 &&
            Math.abs(zc - minZ) <= 1e-7;

        if (isTop && area2 < -1e-10) reversedTopCount++;
        if (isBottom && area2 > 1e-10) reversedBottomCount++;
    }

    return { reversedTopCount, reversedBottomCount };
}

/**
 * Asserts that a mesh is non-empty and passes every integrity check: closed,
 * manifold, consistently and outwardly wound, with no invalid, degenerate, or
 * duplicate triangles. With `capWinding`, also asserts that its top and bottom
 * caps face up and down. Returns the integrity report.
 */
export function assertHealthyMesh(
    label: string,
    mesh: MeshData,
    options: { capWinding?: boolean } = {}
): MeshIntegrityReport {
    const report = inspectMeshIntegrity(mesh);

    assert.ok(report.vertexCount > 0, `${label} should contain vertices`);
    assert.ok(report.triangleCount > 0, `${label} should contain triangles`);
    assert.equal(report.isValid, true, `${label} integrity failed:\n${reportForMessage(report)}`);
    if (options.capWinding) {
        assert.deepEqual(inspectCapWinding(mesh), {
            reversedTopCount: 0,
            reversedBottomCount: 0,
        });
    }

    return report;
}

export function assertExportLayerIsManifold(
    mesh: MeshData,
    label: string,
    edgeEpsilon = 1e-5
): MeshIntegrityReport {
    const report = inspectMeshIntegrity(mesh, { edgeEpsilon });

    assert.ok(report.vertexCount > 0, `${label} should contain vertices`);
    assert.ok(report.triangleCount > 0, `${label} should contain triangles`);
    const details = reportForMessage(report);
    assert.equal(report.invalidPositionCount, 0, `${label} invalid positions:\n${details}`);
    assert.equal(report.invalidIndexCount, 0, `${label} invalid indices:\n${details}`);
    assert.equal(report.degenerateTriangleCount, 0, `${label} degenerate triangles:\n${details}`);
    assert.equal(report.boundaryEdgeCount, 0, `${label} boundary edges:\n${details}`);
    assert.equal(report.nonManifoldEdgeCount, 0, `${label} non-manifold edges:\n${details}`);
    assert.equal(
        report.inconsistentWindingEdgeCount,
        0,
        `${label} inconsistent winding:\n${details}`
    );
    return report;
}

export function assertExportLayerHasOutwardNormals(
    mesh: MeshData,
    label: string,
    edgeEpsilon = 1e-5
): MeshIntegrityReport {
    const report = inspectMeshIntegrity(mesh, { edgeEpsilon });

    assert.equal(
        report.inconsistentWindingEdgeCount,
        0,
        `${label} should have consistently wound normals:\n${reportForMessage(report)}`
    );
    assert.equal(
        report.isOutwardFacing,
        true,
        `${label} should have outward-facing normals:\n${reportForMessage(report)}`
    );
    assert.ok(
        report.signedVolume > 0,
        `${label} should have positive signed volume:\n${reportForMessage(report)}`
    );

    return report;
}
