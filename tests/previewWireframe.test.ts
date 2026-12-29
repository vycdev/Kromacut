import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
    clearPreviewWireframeOverlay,
    rebuildPreviewWireframeOverlay,
    syncPreviewWireframeOverlayColors,
    syncPreviewWireframeOverlayVisibility,
} from '../src/lib/previewWireframe.ts';
import { featureEdgeSteps, type FeatureEdgeMesh } from '../src/lib/featureEdges.ts';
import { applyPreviewColorMode } from '../src/lib/previewColorMode.ts';
import { applyPreviewLayerRange } from '../src/lib/previewLayerRange.ts';
import { legacyFeatureEdges } from './helpers/legacyFeatureEdges.ts';

function createLayerMesh(color: number) {
    return new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color })
    );
}

function createIsolatedTriangleGeometry(triangleCount: number) {
    const positions = new Float32Array(triangleCount * 9);
    for (let triangle = 0; triangle < triangleCount; triangle++) {
        const offset = triangle * 9;
        const x = triangle * 2;
        positions[offset] = x;
        positions[offset + 3] = x + 1;
        positions[offset + 6] = x;
        positions[offset + 7] = 1;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geometry;
}

test('wireframe overlay uses thin unlit layer-colored lines outside the export group', async () => {
    const modelGroup = new THREE.Group();
    const redLayer = createLayerMesh(0xff0000);
    const darkLayer = createLayerMesh(0x080808);
    const purpleLayer = createLayerMesh(0x391182);
    darkLayer.position.set(0, 0, 1);
    purpleLayer.position.set(0, 0, 2);
    modelGroup.add(redLayer, darkLayer, purpleLayer);

    const overlay = new THREE.Group();
    assert.equal(await rebuildPreviewWireframeOverlay(modelGroup, overlay), 'overlay');
    assert.equal(modelGroup.children.length, 3);
    assert.equal(overlay.children.length, 3);

    const lines = overlay.children as THREE.LineSegments[];
    for (const line of lines) {
        assert.equal(line.isLineSegments, true);
        assert.ok(line.geometry.getAttribute('position').count > 0);
        const material = line.material as THREE.LineBasicMaterial;
        assert.equal(material.isLineBasicMaterial, true);
        assert.equal(material.linewidth, 1);
        assert.equal(material.toneMapped, false);
        assert.equal(material.depthTest, false);
        assert.equal(material.depthWrite, false);
    }
    assert.equal((lines[0].material as THREE.LineBasicMaterial).color.getHex(), 0xff0000);
    assert.equal((lines[1].material as THREE.LineBasicMaterial).color.getHex(), 0x080808);
    assert.equal((lines[2].material as THREE.LineBasicMaterial).color.getHex(), 0x391182);
    assert.equal(lines[1].matrix.elements[14], 1);

    darkLayer.visible = false;
    syncPreviewWireframeOverlayVisibility(overlay);
    assert.equal(lines[0].visible, true);
    assert.equal(lines[1].visible, false);

    clearPreviewWireframeOverlay(overlay);
    assert.equal(overlay.children.length, 0);
});

test('wireframe overlay welds split vertices before matching feature edges', async () => {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const modelGroup = new THREE.Group();
    modelGroup.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x2266aa })));
    const overlay = new THREE.Group();

    assert.equal(await rebuildPreviewWireframeOverlay(modelGroup, overlay), 'overlay');
    const actual = (overlay.children[0] as THREE.LineSegments).geometry.getAttribute(
        'position'
    ).count;
    const expectedGeometry = new THREE.EdgesGeometry(geometry, 15);
    const expected = expectedGeometry.getAttribute('position').count;
    assert.equal(actual, expected);

    expectedGeometry.dispose();
    clearPreviewWireframeOverlay(overlay);
    geometry.dispose();
});

test('wireframe overlay orders lines by physical layer height', async () => {
    const higherLayer = createLayerMesh(0xff0000);
    higherLayer.userData.baseZ = 0.4;
    const lowerLayer = createLayerMesh(0x0000ff);
    lowerLayer.userData.baseZ = 0.2;
    const modelGroup = new THREE.Group();
    modelGroup.add(higherLayer, lowerLayer);
    const overlay = new THREE.Group();

    assert.equal(await rebuildPreviewWireframeOverlay(modelGroup, overlay), 'overlay');
    const lines = overlay.children as THREE.LineSegments[];
    assert.equal((lines[0].material as THREE.LineBasicMaterial).color.getHex(), 0x0000ff);
    assert.equal((lines[1].material as THREE.LineBasicMaterial).color.getHex(), 0xff0000);
    assert.deepEqual(
        lines.map((line) => line.renderOrder),
        [2000, 2001]
    );

    clearPreviewWireframeOverlay(overlay);
});

test('wireframe overlay yields through large geometry instead of using dense material wireframes', async () => {
    const geometry = createIsolatedTriangleGeometry(50_001);
    const modelGroup = new THREE.Group();
    modelGroup.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x2266aa })));
    const overlay = new THREE.Group();
    let yieldCount = 0;

    assert.equal(
        await rebuildPreviewWireframeOverlay(modelGroup, overlay, {
            yieldIntervalMs: 0,
            onYield: async () => {
                yieldCount++;
            },
        }),
        'overlay'
    );
    assert.ok(yieldCount > 0);
    assert.equal(overlay.children.length, 1);

    clearPreviewWireframeOverlay(overlay);
    geometry.dispose();
});

test('wireframe overlay drops stale work without adding lines', async () => {
    const geometry = createIsolatedTriangleGeometry(600);
    const modelGroup = new THREE.Group();
    modelGroup.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x2266aa })));
    const overlay = new THREE.Group();
    let current = true;

    assert.equal(
        await rebuildPreviewWireframeOverlay(modelGroup, overlay, {
            yieldIntervalMs: 0,
            isCurrent: () => current,
            onYield: async () => {
                current = false;
            },
        }),
        'cancelled'
    );
    assert.equal(overlay.children.length, 0);

    geometry.dispose();
});

test('stale wireframe work cannot clear a newer overlay build', async () => {
    const staleGeometry = createIsolatedTriangleGeometry(600);
    const staleModel = new THREE.Group();
    staleModel.add(
        new THREE.Mesh(staleGeometry, new THREE.MeshStandardMaterial({ color: 0xff0000 }))
    );
    const currentModel = new THREE.Group();
    currentModel.add(createLayerMesh(0x00ff00));
    const overlay = new THREE.Group();
    let staleCurrent = true;
    let releaseStaleYield: () => void = () => {};
    let reportStaleYield: () => void = () => {};
    const staleYielded = new Promise<void>((resolve) => {
        reportStaleYield = () => resolve();
    });
    const staleYieldGate = new Promise<void>((resolve) => {
        releaseStaleYield = () => resolve();
    });

    const staleBuild = rebuildPreviewWireframeOverlay(staleModel, overlay, {
        yieldIntervalMs: 0,
        isCurrent: () => staleCurrent,
        onYield: async () => {
            reportStaleYield();
            await staleYieldGate;
        },
    });
    await staleYielded;

    staleCurrent = false;
    assert.equal(await rebuildPreviewWireframeOverlay(currentModel, overlay), 'overlay');
    releaseStaleYield();
    assert.equal(await staleBuild, 'cancelled');
    assert.equal(overlay.children.length, 1);
    assert.equal(
        (
            (overlay.children[0] as THREE.LineSegments).material as THREE.LineBasicMaterial
        ).color.getHex(),
        0x00ff00
    );

    clearPreviewWireframeOverlay(overlay);
    staleGeometry.dispose();
});

/** The whole search in one go, and how many times it offered to pause. */
function findFeatureEdges(mesh: FeatureEdgeMesh) {
    const steps = featureEdgeSteps(mesh);
    let pauses = 0;
    for (;;) {
        const step = steps.next();
        if (step.done) return { edges: step.value, pauses };
        pauses++;
    }
}

function lineColors(overlay: THREE.Group) {
    return overlay.children.map((lines) =>
        ((lines as THREE.LineSegments).material as THREE.LineBasicMaterial).color.getHex()
    );
}

/** Auto-paint-like layers. */
function createLayeredModel() {
    const model = new THREE.Group();
    for (let layer = 0; layer < 3; layer++) {
        const geometry = new THREE.BoxGeometry(1, 1, 0.1, 40, 40, 1);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x112233 }));
        Object.assign(mesh.userData, {
            baseZ: layer * 0.1,
            topZ: layer * 0.1 + 0.1,
            kromacutPreviewVirtualHex: '#112233',
            kromacutPreviewFilamentHex: '#ff8800',
        });
        geometry.translate(0, 0, layer * 0.1 + 0.05);
        model.add(mesh);
    }
    return model;
}

test('feature edges match the string-keyed reference on random and awkward meshes', () => {
    let seed = 7;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        return (seed >>> 0) / 2 ** 32;
    };
    const pick = (count: number) => Math.floor(random() * count);
    /** Few places, so vertices weld, sides repeat and triangles lose their area. */
    const coordinates = [
        () => pick(4) * 0.1,
        () => pick(3) - 1,
        () => (pick(2) ? 0 : -0),
        () => pick(4) * 0.1 + pick(3) * 0.00005,
        () => (random() - 0.5) * 1e-7,
        () => random() * 200,
        () => (pick(20) ? random() : [NaN, 1e30, -1e38][pick(3)]),
        () => pick(3) * 2 ** 32,
    ];
    let hardAndOpen = 0;
    for (let round = 0; round < 3000; round++) {
        const vertexCount = 3 + pick(round % 10 === 0 ? 400 : 20);
        const axes = [0, 1, 2].map(() => coordinates[pick(coordinates.length)]);
        const positions = Float32Array.from({ length: vertexCount * 3 }, (_, i) => axes[i % 3]());
        const values = Array.from({ length: pick(vertexCount * 12) }, () => pick(vertexCount));
        const indices = round % 2 ? Uint32Array.from(values) : Uint16Array.from(values);
        const { edges } = findFeatureEdges({ positions, indices });
        hardAndOpen += edges.length;
        assert.deepEqual(
            new Uint8Array(edges.buffer),
            new Uint8Array(legacyFeatureEdges(positions, indices).buffer),
            `round ${round}`
        );
    }
    assert.ok(hardAndOpen > 0);
});

test('feature edges match the reference around the 15 degree limit', () => {
    for (let step = -200; step <= 200; step++) {
        const angle = ((15 + (step * Math.abs(step)) / 1e7) * Math.PI) / 180;
        const positions = Float32Array.from(
            [0, 0, 0, 0, 10, 0, 10, 0, 0, -10 * Math.cos(angle), 0, 10 * Math.sin(angle)].flat()
        );
        const indices = Uint32Array.of(0, 2, 1, 0, 1, 3);
        assert.deepEqual(
            findFeatureEdges({ positions, indices }).edges,
            legacyFeatureEdges(positions, indices)
        );
    }
});

test('changing the colors keeps the wireframe lines and only recolors them', async () => {
    const model = createLayeredModel();
    const overlay = new THREE.Group();
    await rebuildPreviewWireframeOverlay(model, overlay);
    const lines = [...overlay.children] as THREE.LineSegments[];
    const geometries = lines.map((line) => line.geometry);
    assert.deepEqual(lineColors(overlay), [0x112233, 0x112233, 0x112233]);

    applyPreviewLayerRange(model, 0, 0.15);
    syncPreviewWireframeOverlayVisibility(overlay);
    for (const [mode, color] of [
        ['physical', 0xff8800],
        ['simulated', 0x112233],
    ] as const) {
        applyPreviewColorMode(model, mode);
        syncPreviewWireframeOverlayColors(overlay);
        assert.deepEqual(lineColors(overlay), [color, color, color]);
    }
    assert.deepEqual(overlay.children, lines);
    assert.deepEqual(
        lines.map((line) => line.geometry),
        geometries
    );
    assert.deepEqual(
        lines.map((line) => line.visible),
        [true, true, false]
    );
});

test('a color change while edges are still being found reaches every line, without a restart', async () => {
    const model = createLayeredModel();
    const overlay = new THREE.Group();
    let yields = 0;
    const change = (mode: 'physical' | 'simulated') => {
        applyPreviewColorMode(model, mode);
        syncPreviewWireframeOverlayColors(overlay);
    };
    const count = async (onYield: () => void) => {
        yields = 0;
        await rebuildPreviewWireframeOverlay(model, overlay, {
            yieldIntervalMs: 0,
            onYield: async () => {
                yields++;
                onYield();
            },
        });
        return yields;
    };
    const undisturbed = await count(() => {});
    assert.deepEqual(lineColors(overlay), [0x112233, 0x112233, 0x112233]);
    const disturbed = await count(() => {
        if (overlay.children.length === 1) change('physical');
    });
    assert.equal(disturbed, undisturbed);
    assert.deepEqual(lineColors(overlay), [0xff8800, 0xff8800, 0xff8800]);
});

test('the edge search offers a pause every few thousand vertices and triangles', () => {
    const geometry = createIsolatedTriangleGeometry(50_000);
    const positions = geometry.getAttribute('position').array as Float32Array;
    const indices = Uint32Array.from({ length: 150_000 }, (_, i) => i);
    const { edges, pauses } = findFeatureEdges({ positions, indices });
    assert.equal(edges.length, 150_000 * 6);
    // Once over the vertices and three times over the indices.
    assert.ok(pauses >= (4 * 150_000) / 8192, `${pauses} pauses`);
    geometry.dispose();
});

test('a model of many small layers pauses as often as one large layer', async (t) => {
    // A clock that moves 1 ms each time it is read.
    let now = 0;
    t.mock.method(performance, 'now', () => now++);
    const model = new THREE.Group();
    for (let layer = 0; layer < 40; layer++) model.add(createLayerMesh(0x112233));
    let yields = 0;
    await rebuildPreviewWireframeOverlay(model, new THREE.Group(), {
        yieldIntervalMs: 20,
        onYield: async () => {
            yields++;
        },
    });
    assert.ok(yields >= 5, `${yields} pauses`);
});
