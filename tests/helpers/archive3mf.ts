import assert from 'node:assert/strict';
import JSZip from 'jszip';
import * as THREE from 'three';
import { exportObjectTo3MFBlob, type Export3MFOptions } from '../../src/lib/export3mf.ts';
import type { MeshData } from '../../src/lib/meshing.ts';

interface RawTopologyReport {
    boundaryEdgeCount: number;
    overusedEdgeCount: number;
    badEdgeCount: number;
}

interface ExportedResourceObject {
    attributes: string;
    id: string;
    name: string;
    body: string;
}

export interface ExportedMeshObject {
    id: string;
    name: string;
    materialIndex: number;
    mesh: MeshData;
    vertexCount: number;
    triangleCount: number;
    topology: RawTopologyReport;
}

export interface ExportedArchiveXml {
    zip: JSZip;
    modelXml: string;
    modelSettingsXml: string;
    projectSettings: Record<string, unknown>;
    readText: (path: string) => Promise<string | null>;
    readRequiredText: (path: string) => Promise<string>;
}

export async function load3mfZip(
    source: Blob | ArrayBuffer | Uint8Array,
    options?: JSZip.JSZipLoadOptions
): Promise<JSZip> {
    const data = source instanceof Blob ? await source.arrayBuffer() : source;
    return JSZip.loadAsync(data, options);
}

export async function read3mfArchive(
    source: Blob | ArrayBuffer | Uint8Array,
    options?: JSZip.JSZipLoadOptions
): Promise<ExportedArchiveXml> {
    const zip = await load3mfZip(source, options);
    const readText = async (path: string) => {
        const file = zip.file(path);
        return file ? file.async('string') : null;
    };
    const readRequiredText = async (path: string) => {
        const text = await readText(path);
        assert.ok(text, `3MF archive should contain ${path}`);
        return text;
    };
    const modelXml = await readRequiredText('3D/3dmodel.model');
    const modelSettingsXml = await readRequiredText('Metadata/model_settings.config');
    const projectSettings = JSON.parse(
        await readRequiredText('Metadata/project_settings.config')
    ) as Record<string, unknown>;
    return { zip, modelXml, modelSettingsXml, projectSettings, readText, readRequiredText };
}

export async function export3mfArchive(
    root: THREE.Object3D,
    options?: Export3MFOptions
): Promise<ExportedArchiveXml> {
    return read3mfArchive(await exportObjectTo3MFBlob(root, options));
}

function getXmlAttribute(source: string, name: string): string {
    const match = new RegExp(`${name}="([^"]*)"`).exec(source);
    return match?.[1] ?? '';
}

function inspectRawTopology(triangles: Array<[number, number, number]>): RawTopologyReport {
    const edges = new Map<string, number>();
    const addEdge = (a: number, b: number) => {
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
    };

    for (const [a, b, c] of triangles) {
        addEdge(a, b);
        addEdge(b, c);
        addEdge(c, a);
    }

    let boundaryEdgeCount = 0;
    let overusedEdgeCount = 0;
    let badEdgeCount = 0;

    for (const count of edges.values()) {
        if (count !== 2) badEdgeCount++;
        if (count === 1) boundaryEdgeCount++;
        else if (count > 2) overusedEdgeCount++;
    }

    return { boundaryEdgeCount, overusedEdgeCount, badEdgeCount };
}

export function parseResourceObjects(modelXml: string): ExportedResourceObject[] {
    const objects: ExportedResourceObject[] = [];
    for (const match of modelXml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
        objects.push({
            attributes: match[1],
            id: getXmlAttribute(match[1], 'id'),
            name: getXmlAttribute(match[1], 'name'),
            body: match[2],
        });
    }
    return objects;
}

export function parseMeshObjects(modelXml: string): ExportedMeshObject[] {
    const objects: ExportedMeshObject[] = [];

    for (const resourceObject of parseResourceObjects(modelXml)) {
        const body = resourceObject.body;
        if (!body.includes('<mesh>')) continue;

        const vertices: number[] = [];
        for (const match of body.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\s*\/>/g)) {
            vertices.push(Number(match[1]), Number(match[2]), Number(match[3]));
        }

        const triangles: Array<[number, number, number]> = [];
        const indices: number[] = [];
        for (const match of body.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\s*\/>/g)) {
            const triangle: [number, number, number] = [
                Number(match[1]),
                Number(match[2]),
                Number(match[3]),
            ];
            triangles.push(triangle);
            indices.push(...triangle);
        }

        objects.push({
            id: resourceObject.id,
            name: resourceObject.name,
            materialIndex: Number(getXmlAttribute(resourceObject.attributes, 'pindex')),
            mesh: {
                positions: Float32Array.from(vertices),
                indices,
            },
            vertexCount: vertices.length / 3,
            triangleCount: triangles.length,
            topology: inspectRawTopology(triangles),
        });
    }

    return objects;
}

export function parseBaseMaterialColors(modelXml: string): string[] {
    return Array.from(modelXml.matchAll(/<base\b[^>]*displaycolor="#([0-9A-Fa-f]{6})/g)).map(
        (match) => match[1].toUpperCase()
    );
}

export function parseBaseMaterialNames(modelXml: string): string[] {
    return Array.from(modelXml.matchAll(/<base name="([0-9A-F]{6})"/g), (match) => match[1]);
}

export function parseAssemblyComponentIds(assemblyBody: string): string[] {
    return Array.from(assemblyBody.matchAll(/<component\b[^>]*objectid="(\d+)"/g)).map(
        (match) => match[1]
    );
}

export function parseBuildItemObjectIds(modelXml: string): string[] {
    return Array.from(modelXml.matchAll(/<item\b[^>]*objectid="(\d+)"/g)).map((match) => match[1]);
}

export function parseModelSettingsPartIds(modelSettingsXml: string): string[] {
    return Array.from(modelSettingsXml.matchAll(/<part\b[^>]*id="(\d+)"/g)).map(
        (match) => match[1]
    );
}

export function parseModelSettingsPartExtruders(modelSettingsXml: string): Map<string, number> {
    const extruders = new Map<string, number>();
    const partPattern =
        /<part\b[^>]*id="(\d+)"[^>]*>[\s\S]*?<metadata key="extruder" value="(\d+)"/g;

    for (const match of modelSettingsXml.matchAll(partPattern)) {
        extruders.set(match[1], Number(match[2]));
    }

    return extruders;
}

export function assertRawExportObjectIsManifold(object: ExportedMeshObject, label: string): void {
    const topologyMessage = `${label} topology: ${JSON.stringify(object.topology)}`;
    assert.ok(object.vertexCount > 0, `${label} should contain vertices`);
    assert.ok(object.triangleCount > 0, `${label} should contain triangles`);
    assert.equal(object.topology.badEdgeCount, 0, topologyMessage);
    assert.equal(object.topology.boundaryEdgeCount, 0, topologyMessage);
    assert.equal(object.topology.overusedEdgeCount, 0, topologyMessage);
}

export function createBufferGeometryFromMeshData(
    mesh: MeshData,
    attachExportGeometry = false
): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    geometry.setIndex(Array.from(mesh.indices));
    if (attachExportGeometry) {
        geometry.userData.kromacutExportGeometry = {
            positions: mesh.positions,
            indices: mesh.indices,
        };
    }
    return geometry;
}

export function createMeshDataLayer(mesh: MeshData, color: number): THREE.Mesh {
    return new THREE.Mesh(
        createBufferGeometryFromMeshData(mesh),
        new THREE.MeshBasicMaterial({ color })
    );
}

export function tagPartExportUserData(
    mesh: THREE.Mesh,
    part: {
        exportGroup: string;
        filamentHex: string;
        partName: string;
        materialKey?: string;
    },
    options: { preserveVertexIndices?: boolean } = {}
): THREE.Mesh {
    mesh.userData.kromacutExportGroup = part.exportGroup;
    mesh.userData.kromacutFilamentHex = part.filamentHex;
    mesh.userData.kromacutMaterialKey = part.materialKey ?? part.exportGroup;
    mesh.userData.kromacutPartName = part.partName;
    if (options.preserveVertexIndices !== undefined) {
        mesh.userData.kromacutPreserveVertexIndices = options.preserveVertexIndices;
    }
    return mesh;
}

export function collectVisibleMeshTriangleCounts(root: THREE.Object3D): number[] {
    const triangleCounts: number[] = [];
    root.updateMatrixWorld(true);

    root.traverse((object) => {
        if (!(object as THREE.Mesh).isMesh) return;
        const mesh = object as THREE.Mesh;
        if (!mesh.visible || !mesh.geometry) return;

        const position = mesh.geometry.getAttribute('position');
        const index = mesh.geometry.getIndex();
        const elementCount = index ? index.count : position.count;

        assert.equal(elementCount % 3, 0, 'exported layer geometry should contain whole triangles');
        triangleCounts.push(elementCount / 3);
    });

    return triangleCounts;
}

export function parseBinaryStlLayers(buffer: ArrayBuffer, triangleCounts: number[]): MeshData[] {
    const view = new DataView(buffer);
    const totalTriangles = view.getUint32(80, true);
    const expectedTriangles = triangleCounts.reduce((sum, count) => sum + count, 0);

    assert.equal(totalTriangles, expectedTriangles, 'STL triangle count should match layer meshes');

    const layerMeshes: MeshData[] = [];
    let offset = 84;

    for (const triangleCount of triangleCounts) {
        const positions = new Float32Array(triangleCount * 9);
        const indices: number[] = new Array(triangleCount * 3);
        let positionOffset = 0;

        for (let triangle = 0; triangle < triangleCount; triangle++) {
            offset += 12;

            for (let vertex = 0; vertex < 3; vertex++) {
                const vertexIndex = triangle * 3 + vertex;
                positions[positionOffset++] = view.getFloat32(offset, true);
                positions[positionOffset++] = view.getFloat32(offset + 4, true);
                positions[positionOffset++] = view.getFloat32(offset + 8, true);
                indices[vertexIndex] = vertexIndex;
                offset += 12;
            }

            offset += 2;
        }

        layerMeshes.push({ positions, indices });
    }

    assert.equal(offset, buffer.byteLength, 'STL parser should consume the whole binary file');
    return layerMeshes;
}

export async function parseSingleBinaryStlMesh(
    blob: Blob
): Promise<{ mesh: MeshData; triangleCount: number }> {
    const buffer = await blob.arrayBuffer();
    const totalTriangles = new DataView(buffer).getUint32(80, true);
    const [mesh] = parseBinaryStlLayers(buffer, [totalTriangles]);
    return { mesh, triangleCount: totalTriangles };
}
