import * as THREE from 'three';
import { startFeatureEdgeJobs } from './featureEdgeClient.ts';
import { featureEdgeSteps, type FeatureEdgeMesh } from './featureEdges.ts';
import { previewSourcePosition, syncPreviewGeometryRange } from './previewLayerRange.ts';
import type { WorkerPort } from './workerClient.ts';

const FALLBACK_WIREFRAME_COLOR = 0xffffff;
/** Smaller models take the page less time than workers take to start. */
const MIN_WORKER_INDICES = 300_000;
const DEFAULT_YIELD_INTERVAL_MS = 8;
const WIRE_SOURCE_MESH_KEY = 'kromacutPreviewSourceMesh';

type PreviewWireframeStyle = 'overlay' | 'empty' | 'cancelled';

interface PreviewWireframeBuildOptions {
    /** Stops stale work after a mode change, rebuild, or unmount. */
    signal?: AbortSignal;
    /** Starts a `featureEdges.worker.ts` for a large model. Without it the page does the work. */
    createWorker?: () => WorkerPort;
    /** Gives the browser a frame between long feature-edge scans. */
    onYield?: () => Promise<void>;
    /** Lets the caller render completed layers progressively. */
    onLayerBuilt?: () => void;
    yieldIntervalMs?: number;
}

interface OrderedMesh {
    mesh: THREE.Mesh;
    baseZ: number;
    traversalIndex: number;
}

type ColorMaterial = THREE.Material & { color: THREE.Color };

function isColorMaterial(material: THREE.Material): material is ColorMaterial {
    return 'color' in material && material.color instanceof THREE.Color;
}

function wireframeColorForMesh(mesh: THREE.Mesh): THREE.Color {
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    return isColorMaterial(material)
        ? material.color.clone()
        : new THREE.Color(FALLBACK_WIREFRAME_COLOR);
}

function collectMeshes(modelGroup: THREE.Object3D): THREE.Mesh[] {
    const meshes: OrderedMesh[] = [];
    modelGroup.traverse((child) => {
        if (!(child as THREE.Mesh).isMesh) return;

        const mesh = child as THREE.Mesh;
        meshes.push({
            mesh,
            baseZ: Number(mesh.userData.baseZ),
            traversalIndex: meshes.length,
        });
    });

    meshes.sort((left, right) => {
        const leftHasBaseZ = Number.isFinite(left.baseZ);
        const rightHasBaseZ = Number.isFinite(right.baseZ);
        if (leftHasBaseZ && rightHasBaseZ && left.baseZ !== right.baseZ) {
            return left.baseZ - right.baseZ;
        }
        if (leftHasBaseZ !== rightHasBaseZ) return leftHasBaseZ ? -1 : 1;
        return left.traversalIndex - right.traversalIndex;
    });

    return meshes.map(({ mesh }) => mesh);
}

/** What the edges are built from: the model's own arrays, which are only read. */
function featureEdgeMesh(geometry: THREE.BufferGeometry): FeatureEdgeMesh | null {
    const position = previewSourcePosition(geometry);
    if (!position || position.itemSize < 3) return null;

    const index = geometry.getIndex();
    let positions: FeatureEdgeMesh['positions'];
    if (
        position instanceof THREE.BufferAttribute &&
        position.array instanceof Float32Array &&
        position.itemSize === 3
    ) {
        positions = position.array;
    } else {
        positions = new Float64Array(position.count * 3);
        for (let i = 0; i < position.count; i++) {
            positions[i * 3] = position.getX(i);
            positions[i * 3 + 1] = position.getY(i);
            positions[i * 3 + 2] = position.getZ(i);
        }
    }
    const indices =
        index?.array instanceof Uint32Array || index?.array instanceof Uint16Array
            ? index.array
            : Uint32Array.from({ length: index?.count ?? position.count }, (_, i) =>
                  index ? index.getX(i) : i
              );
    return { positions, indices };
}

/** Finds the edges here, giving the browser a frame between short stretches of work. */
async function findEdgesOnPage(
    mesh: FeatureEdgeMesh,
    { signal, onYield, yieldIntervalMs = DEFAULT_YIELD_INTERVAL_MS }: PreviewWireframeBuildOptions
): Promise<Float32Array | null> {
    const steps = featureEdgeSteps(mesh);
    let lastYieldAt = performance.now();
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
        if (performance.now() - lastYieldAt < yieldIntervalMs) continue;
        await onYield?.();
        if (signal?.aborted) return null;
        lastYieldAt = performance.now();
    }
}

export function clearPreviewWireframeOverlay(overlay: THREE.Group): void {
    for (const child of overlay.children) {
        if (!(child as THREE.LineSegments).isLineSegments) continue;

        const lines = child as THREE.LineSegments;
        lines.geometry.dispose();
        const materials = Array.isArray(lines.material) ? lines.material : [lines.material];
        for (const material of materials) material.dispose();
    }
    overlay.clear();
}

function clearOwnedWireframeLines(
    overlay: THREE.Group,
    linesBuiltByThisRun: THREE.LineSegments[]
): void {
    for (const lines of linesBuiltByThisRun) {
        if (lines.parent !== overlay) continue;
        overlay.remove(lines);
        lines.geometry.dispose();
        const materials = Array.isArray(lines.material) ? lines.material : [lines.material];
        for (const material of materials) material.dispose();
    }
}

/**
 * Builds thin, unlit, per-layer feature edges in a scene-only overlay. The
 * source meshes retain their real layer colors and are never changed for export.
 */
export async function rebuildPreviewWireframeOverlay(
    modelGroup: THREE.Object3D,
    overlay: THREE.Group,
    options: PreviewWireframeBuildOptions = {}
): Promise<PreviewWireframeStyle> {
    clearPreviewWireframeOverlay(overlay);
    modelGroup.updateMatrixWorld(true);
    const parts = collectMeshes(modelGroup).flatMap((mesh) => {
        const source = featureEdgeMesh(mesh.geometry);
        return source ? [{ mesh, source }] : [];
    });
    const { signal, createWorker } = options;
    const linesBuiltByThisRun: THREE.LineSegments[] = [];
    const cancelled = () => {
        clearOwnedWireframeLines(overlay, linesBuiltByThisRun);
        return 'cancelled' as const;
    };
    if (signal?.aborted) return cancelled();

    const indexCount = parts.reduce((sum, { source }) => sum + source.indices.length, 0);
    const jobs =
        createWorker && indexCount >= MIN_WORKER_INDICES
            ? startFeatureEdgeJobs(
                  parts.map(({ source }) => source),
                  createWorker
              )
            : null;
    signal?.addEventListener('abort', stopJobs, { once: true });
    function stopJobs() {
        jobs?.stop();
    }

    try {
        let layerIndex = 0;
        for (const [partIndex, { mesh, source }] of parts.entries()) {
            let edges: Float32Array | null = null;
            try {
                edges = (await jobs?.edges[partIndex]) ?? null;
            } catch (error) {
                // Even out of memory the page can go on: it needs no copies and takes one mesh
                // at a time, and the workers are gone by now.
                if (!signal?.aborted) console.warn('Wireframe worker unavailable:', error);
            }
            if (!signal?.aborted) edges ??= await findEdgesOnPage(source, options);
            if (!edges || signal?.aborted) return cancelled();
            if (edges.length === 0) continue;

            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(edges, 3));
            const material = new THREE.LineBasicMaterial({
                color: wireframeColorForMesh(mesh),
                transparent: true,
                opacity: 0.95,
                depthTest: false,
                depthWrite: false,
                linewidth: 1,
                toneMapped: false,
            });
            const lines = new THREE.LineSegments(geometry, material);
            lines.matrixAutoUpdate = false;
            lines.matrix.copy(mesh.matrixWorld);
            lines.matrixWorldNeedsUpdate = true;
            lines.visible = mesh.visible;
            syncPreviewGeometryRange(mesh.geometry, geometry);
            lines.renderOrder = 2000 + layerIndex++;
            lines.userData[WIRE_SOURCE_MESH_KEY] = mesh;
            overlay.add(lines);
            linesBuiltByThisRun.push(lines);
            options.onLayerBuilt?.();
        }
        return layerIndex > 0 ? 'overlay' : 'empty';
    } finally {
        signal?.removeEventListener('abort', stopJobs);
        stopJobs();
    }
}

/** Gives the lines the colors their meshes have now. Lines still to come read them as they arrive. */
export function syncPreviewWireframeOverlayColors(overlay: THREE.Group): void {
    for (const child of overlay.children) {
        const sourceMesh = child.userData[WIRE_SOURCE_MESH_KEY] as THREE.Mesh | undefined;
        if (!sourceMesh) continue;
        const { material } = child as THREE.LineSegments<
            THREE.BufferGeometry,
            THREE.LineBasicMaterial
        >;
        material.color.copy(wireframeColorForMesh(sourceMesh));
    }
}

export function syncPreviewWireframeOverlayVisibility(overlay: THREE.Group): void {
    for (const child of overlay.children) {
        const sourceMesh = child.userData[WIRE_SOURCE_MESH_KEY] as THREE.Mesh | undefined;
        if (sourceMesh?.isMesh) {
            child.visible = sourceMesh.visible;
            if ((child as THREE.LineSegments).isLineSegments) {
                syncPreviewGeometryRange(
                    sourceMesh.geometry,
                    (child as THREE.LineSegments).geometry
                );
            }
        }
    }
}
