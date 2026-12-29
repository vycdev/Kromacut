/**
 * Writes one object of a 3MF model, from its meshes to its XML. Every object is written on its own,
 * so a worker can write some of them while others write the rest (`objectWriters.ts`).
 */
import type { ExportMesh } from '../types/modelMesh.ts';
import { ExportGeometry } from './exportGeometry.ts';
import { applyMatrix4ToPoint, meshMatrix } from './exportMesh.ts';
import { COORD_SCALE, meshRowsXml, type MeshRows } from './meshRows.ts';
import { addPlatePoint, type PlateBounds } from './package3mf.ts';
import { progressInSpan } from './progress.ts';
import { VertexWelder } from './vertexWelder.ts';

/** Where the XML goes: a ZIP entry, or a compressed piece of one. */
export interface XmlOutput {
    write(bytes: Uint8Array): void;
    writeRows(rows: MeshRows): void;
}

const XML_CHUNK_SIZE = 8 * 1024 * 1024;
// A long run of mesh rows goes to the package as numbers; a short one joins the text around it.
const ROWS_PER_WRITE = 16384;
const MIN_ROWS = 256;

/** Collects text into chunks: each is encoded and compressed as soon as it fills, then dropped. */
export class XmlWriter {
    private readonly output: XmlOutput;
    private readonly encoder = new TextEncoder();
    private parts: string[] = [];
    private length = 0;

    constructor(output: XmlOutput) {
        this.output = output;
    }

    write(text: string) {
        this.parts.push(text);
        this.length += text.length;
        if (this.length >= XML_CHUNK_SIZE) this.flush();
    }

    writeRows(rows: MeshRows) {
        if (rows.values.length < 3 * MIN_ROWS) {
            this.write(meshRowsXml(rows));
            return;
        }
        this.flush();
        this.output.writeRows(rows);
    }

    flush() {
        if (this.length === 0) return;
        this.output.write(this.encoder.encode(this.parts.join('')));
        this.parts = [];
        this.length = 0;
    }
}

/** Vertices and triangles between two yields, for garbage collection and UI updates. */
const YIELD_EVERY = 100000;

/** Counts work across objects, and says when to give the event loop a turn. */
export class WorkPace {
    private sinceYield = 0;

    /** The most that can be added before a yield is due. */
    get room(): number {
        return YIELD_EVERY + 1 - this.sinceYield;
    }

    /** Adds work done; true when a yield is due. */
    add(count: number): boolean {
        this.sinceYield += count;
        if (this.sinceYield <= YIELD_EVERY) return false;
        this.sinceYield = 0;
        return true;
    }
}

export interface ExportObject {
    /** The object's opening tag. */
    startTag: string;
    meshes: ExportMesh[];
}

/** What the rest of the package needs to know about the written objects. */
export interface ExportObjectTotals {
    /** XY extent of every written vertex, in coordinate units, to place the model on the plate. */
    plateBounds: PlateBounds;
    /** The model's top, in coordinate units. */
    top: number;
    triangles: number;
}

export interface WriteObjectOptions {
    pace: WorkPace;
    yieldNow: () => Promise<void>;
    /** How much of the object is written, from 0 to 1. */
    onProgress: (fraction: number) => void;
    /** Called with each mesh once it is read. */
    onMeshRead?: (mesh: ExportMesh) => void;
}

/** Writes an object's XML and adds it to `totals`. */
export async function writeExportObject(
    { startTag, meshes }: ExportObject,
    xml: XmlWriter,
    totals: ExportObjectTotals,
    { pace, yieldNow, onProgress, onMeshRead }: WriteObjectOptions
): Promise<void> {
    xml.write(startTag);
    xml.write(` <mesh>
`);
    // Geometry made at export takes about as long as writing it.
    const loadShare = meshes.some((mesh) => mesh.loadGeometry) ? 0.5 : 0;
    const writePhase = (value: number) => loadShare + (1 - loadShare) * value;
    const collectEnd = writePhase(0.42);
    const vertexWriteEnd = writePhase(0.68);

    // Shared by the whole object. Vertex welding is reset per member
    // mesh so each member stays an independent closed shell inside
    // the exported object.
    const geometry = new ExportGeometry(toCoordUnits);
    for (let member = 0; member < meshes.length; member++) {
        const start = (collectEnd * member) / meshes.length;
        // A member made at export loads in the first part of its span.
        const loadSpan = meshes[member].loadGeometry ? loadShare / meshes.length : 0;
        const collectSpan = collectEnd / meshes.length - loadSpan;
        await collectMesh(geometry, meshes[member], {
            pace,
            yieldNow,
            onLoad: (fraction) => onProgress(progressInSpan(start, loadSpan, fraction)),
            onCollect: (fraction) =>
                onProgress(progressInSpan(start + loadSpan, collectSpan, fraction)),
        });
        onMeshRead?.(meshes[member]);
    }

    const { coords, length: coordCount, triangleCount } = geometry;
    onProgress(collectEnd);

    xml.write(`  <vertices>
`);
    for (let j = 0; j < coordCount; j += 3) {
        addPlatePoint(totals.plateBounds, coords[j], coords[j + 1]);
        if (coords[j + 2] > totals.top) totals.top = coords[j + 2];
    }
    for (let j = 0; j < coordCount; j += 3 * ROWS_PER_WRITE) {
        const end = Math.min(coordCount, j + 3 * ROWS_PER_WRITE);
        xml.writeRows({ kind: 'vertices', values: coords.subarray(j, end) });
        if (pace.add((end - j) / 3)) {
            onProgress(progressInSpan(collectEnd, vertexWriteEnd - collectEnd, end / coordCount));
            await yieldNow();
        }
    }
    onProgress(vertexWriteEnd);
    xml.write(`  </vertices>
`);
    xml.write(`  <triangles>
`);
    totals.triangles += triangleCount;

    let trianglesWritten = 0;
    for (const chunk of geometry.triangleChunks()) {
        for (let j = 0; j < chunk.length; j += 3 * ROWS_PER_WRITE) {
            const end = Math.min(chunk.length, j + 3 * ROWS_PER_WRITE);
            xml.writeRows({ kind: 'triangles', values: chunk.subarray(j, end) });
            trianglesWritten += (end - j) / 3;
            if (pace.add((end - j) / 3)) {
                onProgress(
                    progressInSpan(
                        vertexWriteEnd,
                        1 - vertexWriteEnd,
                        trianglesWritten / triangleCount
                    )
                );
                await yieldNow();
            }
        }
    }
    geometry.free();
    onProgress(1);

    xml.write(`  </triangles>
`);
    xml.write(` </mesh>
`);
    xml.write(`</object>
`);
}

function toCoordUnits(value: number): number {
    return Math.round(value * COORD_SCALE);
}

interface CollectOptions {
    pace: WorkPace;
    yieldNow: () => Promise<void>;
    onLoad: (fraction: number) => void;
    onCollect: (fraction: number) => void;
}

async function collectMesh(
    geometry: ExportGeometry,
    mesh: ExportMesh,
    { pace, yieldNow, onLoad, onCollect }: CollectOptions
) {
    const load = mesh.loadGeometry;
    const source: {
        positions: ArrayLike<number>;
        indices?: ArrayLike<number>;
        itemSize?: number;
    } | null = load
        ? { ...(await load(onLoad)), itemSize: 3 }
        : mesh.attribute || !mesh.positions
          ? null
          : { positions: mesh.positions, indices: mesh.indices, itemSize: mesh.itemSize };
    const matrix = meshMatrix(mesh.matrix);
    if (load && !source?.indices) {
        throw new Error('Export geometry loader returned no indices');
    }

    if (source?.indices) {
        const triangleCount = Math.floor(source.indices.length / 3);
        // Multi-head and merged slab meshes keep their mesher's vertex
        // indexing: voxel surfaces retain their indexed fans even when
        // separate sheets touch at identical coordinates.
        const indexed = geometry.source(
            source.positions,
            source.indices,
            source.itemSize ?? 3,
            matrix,
            mesh.preserveVertexIndices === true
        );
        for (let j = 0; j < triangleCount; ) {
            const end = Math.min(triangleCount, j + pace.room);
            geometry.addIndexed(indexed, j, end);
            const due = pace.add(end - j);
            j = end;
            if (due) {
                onCollect(j / triangleCount);
                await yieldNow();
            }
        }
        geometry.closeSource(indexed);
        return;
    }

    // A plain geometry, read through its attributes as three.js would.
    const positions = mesh.positions ?? [];
    const index = mesh.indices;
    const welder = new VertexWelder();
    const point = new Float64Array(3);
    const exportVertex = (vertex: number) => {
        const offset = vertex * 3;
        applyMatrix4ToPoint(
            matrix,
            positions[offset],
            positions[offset + 1],
            positions[offset + 2],
            point
        );
        return geometry.addPoint(
            welder,
            toCoordUnits(point[0]),
            toCoordUnits(point[1]),
            toCoordUnits(point[2])
        );
    };
    const elementCount = index ? index.length : Math.floor(positions.length / 3);
    for (let j = 0; j < elementCount; j += 3) {
        geometry.addTriangle(
            exportVertex(index ? index[j] : j),
            exportVertex(index ? index[j + 1] : j + 1),
            exportVertex(index ? index[j + 2] : j + 2)
        );
        if (pace.add(1)) {
            onCollect((j + 3) / elementCount);
            await yieldNow();
        }
    }
}
