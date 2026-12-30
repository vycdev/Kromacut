import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { MultiHeadMeshPart } from '../src/lib/multiHeadGeometry.ts';
import { buildMultiHeadSchedule } from '../src/lib/multiHeadSchedule.ts';
import { applyPreviewColorMode } from '../src/lib/previewColorMode.ts';
import type { MeshData } from '../src/lib/meshing.ts';
import { inspectMeshIntegrity } from './meshDiagnostics.ts';
import { multiHeadFixture } from './helpers/multiHeadFixture.ts';
import { createFlatPaintMesher } from '../src/lib/flatPaintMeshing.ts';
import {
    getMultiHeadRoutingPlan,
    multiHeadBuildSnapshot,
    multiHeadExportOptions,
    resolveNozzleIndex,
} from '../src/lib/multiHeadBuild.ts';
import {
    generateMultiHeadMeshes,
    generateMultiHeadParts,
    MAX_COLORS_WITH_OWN_PARTS,
    type MultiHeadModelPart,
} from '../src/lib/multiHeadGeometry.ts';
import {
    export3mfArchive,
    parseBaseMaterialNames,
    parseMeshObjects,
    parseModelSettingsPartExtruders,
} from './helpers/archive3mf.ts';
import { assertHealthyMesh, NO_YIELD_OPTIONS as noYield } from './helpers/meshAssertions.ts';
import { seededRandom } from './helpers/randomShapes.ts';

function inputPixels(colors: string[], rows: string[]) {
    const data = new Uint8ClampedArray(rows.length * rows[0].length * 4);
    for (const [i, value] of [...rows.join('')].entries()) {
        if (value === '.') continue;
        const hex = parseInt(colors[Number(value)].slice(1), 16);
        data.set([hex >> 16, (hex >> 8) & 255, hex & 255, 255], i * 4);
    }
    return data;
}

function sourceMesh(mesh: THREE.Mesh): MeshData {
    return mesh.geometry.userData.kromacutExportGeometry as MeshData;
}

function trianglesAtPrintPrecision(mesh: MeshData) {
    const vertices = Array.from({ length: mesh.positions.length / 3 }, (_, i) =>
        [0, 1, 2].map((axis) => Math.round(mesh.positions[i * 3 + axis] * 100_000)).join(',')
    );
    return Array.from({ length: mesh.indices.length / 3 }, (_, i) =>
        Array.from(mesh.indices.slice(i * 3, i * 3 + 3))
            .map((index) => vertices[index])
            .sort()
            .join('|')
    ).sort();
}

function topBoundaryEdges(mesh: MeshData) {
    let top = -Infinity;
    for (let i = 2; i < mesh.positions.length; i += 3) top = Math.max(top, mesh.positions[i]);
    const edges = new Map<string, number>();
    for (let i = 0; i < mesh.indices.length; i += 3) {
        const vertices = Array.from(mesh.indices.slice(i, i + 3));
        if (vertices.some((index) => mesh.positions[index * 3 + 2] !== top)) continue;
        const keys = vertices.map((index) =>
            [0, 1].map((axis) => Math.round(mesh.positions[index * 3 + axis] * 100_000)).join(',')
        );
        for (let edge = 0; edge < 3; edge++) {
            const key = [keys[edge], keys[(edge + 1) % 3]].sort().join('|');
            edges.set(key, (edges.get(key) ?? 0) + 1);
        }
    }
    return new Set([...edges].filter(([, count]) => count === 1).map(([edge]) => edge));
}

/** Which closed extrusions own a source pixel's center on a particular layer? */
function coversPixel(mesh: MeshData, x: number, y: number) {
    const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;
    for (let i = 0; i < mesh.indices.length; i += 3) {
        const [a, b, c] = mesh.indices.slice(i, i + 3).map((index) => index * 3);
        if (
            mesh.positions[a + 2] !== mesh.positions[b + 2] ||
            mesh.positions[a + 2] !== mesh.positions[c + 2]
        )
            continue;
        const ax = mesh.positions[a],
            ay = mesh.positions[a + 1];
        const bx = mesh.positions[b],
            by = mesh.positions[b + 1];
        const cx = mesh.positions[c],
            cy = mesh.positions[c + 1];
        const winding = Math.sign(cross(bx - ax, by - ay, cx - ax, cy - ay));
        if (winding === 0) continue;
        if (
            winding * cross(bx - ax, by - ay, x - ax, y - ay) >= -1e-9 &&
            winding * cross(cx - bx, cy - by, x - bx, y - by) >= -1e-9 &&
            winding * cross(ax - cx, ay - cy, x - cx, y - cy) >= -1e-9
        )
            return true;
    }
    return false;
}

test('multi-head snapshot routes successful analysis and falls back only for missing or unusable plans', () => {
    const { state, result } = multiHeadFixture();
    const built = multiHeadBuildSnapshot(state, result);
    const plan = getMultiHeadRoutingPlan(built);
    assert.ok(plan);
    assert.equal(built.multiHeadMode, true);
    assert.equal(resolveNozzleIndex(plan, 0, 0), 1, 'pre-window range');
    assert.equal(resolveNozzleIndex(plan, 0, 1), 2, 'window A on head 2');
    assert.equal(resolveNozzleIndex(plan, 1, 1), 1, 'window B on head 1');
    assert.equal(resolveNozzleIndex(plan, 2, 4), 1, 'gap range');
    assert.equal(resolveNozzleIndex(plan, 2, 5), 2, 'later window C on head 2');
    assert.equal(resolveNozzleIndex(plan, 3, 5), 1, 'later window D on head 1');
    assert.equal(resolveNozzleIndex(plan, 0, 7), 1, 'post-window range');
    assert.equal(
        resolveNozzleIndex(plan, 3, 0),
        undefined,
        'no guessed head for an unloaded filament'
    );
    for (const invalid of [
        null,
        { ...result, windows: [] },
        { ...result, nozzleAssignments: [] },
        { ...result, nonWindowedRanges: [] },
    ]) {
        const fallback = multiHeadBuildSnapshot(state, invalid);
        assert.equal(fallback.multiHeadMode, false);
        assert.equal(fallback.autoPaintResult, state.autoPaintResult);
        assert.equal(fallback.autoPaintFilamentSwatches, state.autoPaintFilamentSwatches);
        assert.equal(fallback.patchedSliceData, undefined);
        assert.deepEqual(multiHeadExportOptions(getMultiHeadRoutingPlan(fallback)), {});
    }
    assert.equal(
        multiHeadBuildSnapshot({ ...state, flatPaint: true }, result).multiHeadMode,
        false
    );
});

for (const strength of ['none', 'minimal', 'medium', 'aggressive'] as const) {
    for (const pixelSize of [0.01, 0.4]) {
        test(`multi-head ${strength}, ${pixelSize} mm: preview regions, physical export, heads, pauses, and topology agree`, async () => {
            const { state, result, colors, layers } = multiHeadFixture();
            const built = multiHeadBuildSnapshot(state, result);
            const plan = getMultiHeadRoutingPlan(built)!;
            const rows = ['0101', '1010', '01.1', '10.0'];
            const width = rows[0].length,
                height = rows.length;
            const data = inputPixels(colors, rows);
            const pixelHeights = Float32Array.from([...rows.join('')], (value, i) =>
                value === '.'
                    ? 0
                    : layers[i % 5 === 0 ? 2 : 7].startZ + layers[i % 5 === 0 ? 2 : 7].thickness
            );
            const parts: MultiHeadMeshPart[] = [];
            for await (const part of generateMultiHeadMeshes({
                plan,
                data,
                imageWidth: width,
                minX: 0,
                minY: 0,
                width,
                height,
                pixelHeights,
                pixelSize,
                heightScale: 1,
                strength,
                yieldIntervalMs: Infinity,
                onYield: async () => {},
            }))
                parts.push(part);
            const root = new THREE.Group();
            root.add(...parts.map((part) => part.mesh));
            const schedule = buildMultiHeadSchedule(plan)!;
            const activeEvent = (layer: number) =>
                schedule.findLast((event) => event.startLayer <= layer + 1)!;
            for (const part of parts) {
                assertHealthyMesh(`preview layer ${part.layerIndex}`, sourceMesh(part.mesh));
                const nozzle = part.mesh.userData.nozzleIndex as number;
                assert.equal(
                    part.mesh.userData.kromacutFilamentHex,
                    activeEvent(part.layerIndex).nozzles[nozzle - 1].filamentHex
                );
                assert.equal(
                    (part.mesh.material as THREE.MeshStandardMaterial).color
                        .getHexString()
                        .toUpperCase(),
                    part.mesh.userData.kromacutPreviewVirtualHex.slice(1).toUpperCase()
                );
            }
            const options = {
                ...multiHeadExportOptions(plan),
                layerHeight: built.layerHeight,
                firstLayerHeight: built.slicerFirstLayerHeight,
                smoothMeshingStrength: strength,
                layerFilamentColors: built.autoPaintFilamentSwatches?.map((swatch) => swatch.hex),
            };
            const archive = await export3mfArchive(root, options);
            const {
                modelXml: model,
                modelSettingsXml: settings,
                projectSettings: project,
            } = archive;
            const objects = parseMeshObjects(model);
            assert.equal(
                objects.length,
                parts.length,
                'retain every physical layer/region and its smoothed geometry'
            );
            const materials = parseBaseMaterialNames(model).map((hex) => '#' + hex);
            const extruders = parseModelSettingsPartExtruders(settings);
            assert.equal((project.nozzle_diameter as unknown[]).length, state.multiHeadCount);
            assert.deepEqual(project.filament_map, ['1', '2', '3']);
            assert.equal(project.filament_map_mode, 'Manual');
            const pauses = await archive.readRequiredText('Metadata/custom_gcode_per_layer.xml');
            const pauseLayers = [
                ...pauses.matchAll(
                    /<layer top_z="([^"]+)"[^>]*extra="Swap heads \(layer (\d+)\)" gcode="M600"/g
                ),
            ];
            const expectedSwaps = schedule.filter(
                (event) => !event.isPrePrint && event.swapCount > 0
            );
            assert.deepEqual(
                pauseLayers.map((match) => Number(match[2])),
                expectedSwaps.map((event) => event.startLayer)
            );
            assert.deepEqual(
                pauseLayers.map((match) => Number(match[1])),
                expectedSwaps.map((event) =>
                    Number(
                        (
                            built.slicerFirstLayerHeight +
                            (event.startLayer - 1) * built.layerHeight
                        ).toFixed(5)
                    )
                )
            );
            for (const [i, object] of objects.entries()) {
                const part = parts[i];
                assertHealthyMesh(`export layer ${part.layerIndex}`, object.mesh);
                assert.equal(extruders.get(object.id), part.mesh.userData.nozzleIndex);
                assert.equal(
                    materials[object.materialIndex],
                    part.mesh.userData.kromacutFilamentHex
                );
                assert.deepEqual(
                    trianglesAtPrintPrecision(object.mesh),
                    trianglesAtPrintPrecision(sourceMesh(part.mesh)),
                    'export must preserve every preview triangle at print precision'
                );
            }
            // Check actual occupied cells in both preview and the re-read
            // archive, not just agreement between two metadata fields.
            for (let layer = 0; layer < layers.length; layer++) {
                for (let y = 0; y < height; y++)
                    for (let x = 0; x < width; x++) {
                        const source = y * width + x;
                        const px = (x + 0.5) * pixelSize,
                            py = (height - y - 0.5) * pixelSize;
                        const expected =
                            data[source * 4 + 3] > 0 &&
                            pixelHeights[source] >=
                                layers[layer].startZ + layers[layer].thickness - 1e-6;
                        const indices = parts.flatMap((part, i) =>
                            part.layerIndex === layer && coversPixel(sourceMesh(part.mesh), px, py)
                                ? [i]
                                : []
                        );
                        assert.equal(
                            indices.length,
                            expected ? 1 : 0,
                            `pixel (${x},${y}), layer ${layer}`
                        );
                        if (!expected) continue;
                        const hex = colors[Number(rows[y][x])];
                        const filament =
                            state.filaments[result.colorLayerFilaments.get(hex)![layer]];
                        const i = indices[0];
                        assert.equal(parts[i].mesh.userData.kromacutFilamentHex, filament.color);
                        assert.equal(
                            parts[i].mesh.userData.kromacutPreviewVirtualHex,
                            plan.perColorLayerColors.get(hex)![layer]
                        );
                        assert.ok(coversPixel(objects[i].mesh, px, py));
                        assert.equal(materials[objects[i].materialIndex], filament.color);
                        assert.equal(
                            activeEvent(layer).nozzles[extruders.get(objects[i].id)! - 1]
                                .filamentId,
                            filament.id
                        );
                    }
            }
            applyPreviewColorMode(root, 'physical');
            const physicalModel = (await export3mfArchive(root, options)).modelXml;
            const stable = (xml: string) =>
                xml.replace(/p:UUID="[0-9a-f-]+"/g, 'p:UUID="generated"');
            assert.equal(
                stable(physicalModel),
                stable(model),
                'preview color mode never changes physical export'
            );
        });
    }
}

test('multi-head regions share every internal seam and tile the full layer with all smoothing strengths', async () => {
    const { state, result, colors } = multiHeadFixture();
    const plan = getMultiHeadRoutingPlan(multiHeadBuildSnapshot(state, result))!;
    const rows = ['0101', '1010', '0101', '1010'];
    const labels = new Uint8Array(16);
    for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) labels[(3 - y) * 4 + x] = Number(rows[y][x]) + 1;
    for (const strength of ['none', 'minimal', 'medium', 'aggressive'] as const) {
        const mesher = await createFlatPaintMesher(labels, 4, 4, 0.1, strength, noYield);
        const entireLayer = await mesher(new Uint8Array(16).fill(1), noYield);
        const outside = topBoundaryEdges(entireLayer);
        const uses = new Map<string, number>();
        let volume = 0;
        for await (const part of generateMultiHeadMeshes({
            plan,
            data: inputPixels(colors, rows),
            imageWidth: 4,
            minX: 0,
            minY: 0,
            width: 4,
            height: 4,
            pixelHeights: new Float32Array(16).fill(state.autoPaintResult!.totalHeight),
            pixelSize: 0.1,
            heightScale: 1,
            strength,
            ...noYield,
        })) {
            if (part.layerIndex > 0) {
                part.mesh.geometry.dispose();
                break;
            }
            const mesh = sourceMesh(part.mesh);
            volume += inspectMeshIntegrity(mesh).signedVolume;
            for (const edge of topBoundaryEdges(mesh)) uses.set(edge, (uses.get(edge) ?? 0) + 1);
        }
        const expected =
            inspectMeshIntegrity(entireLayer).signedVolume * state.slicerFirstLayerHeight;
        assert.ok(
            Math.abs(volume - expected) < 1e-7,
            `${strength}: regions must tile the occupied layer`
        );
        for (const [edge, count] of uses)
            assert.equal(count, outside.has(edge) ? 1 : 2, `${strength}: seam ${edge}`);
        for (const edge of outside) assert.equal(uses.get(edge), 1, `${strength}: outside ${edge}`);
    }
});

test('multi-head geometry yields and stops publishing when an image build is invalidated', async () => {
    const { state, result, colors } = multiHeadFixture(0.08);
    const built = multiHeadBuildSnapshot(state, result);
    assert.equal(
        built.slicerFirstLayerHeight,
        0.12,
        'first layer cannot be thinner than a regular layer'
    );
    const plan = getMultiHeadRoutingPlan(built)!;
    let current = true,
        yields = 0,
        published = 0;
    for await (const part of generateMultiHeadMeshes({
        plan,
        data: inputPixels(colors, ['01', '10']),
        imageWidth: 2,
        minX: 0,
        minY: 0,
        width: 2,
        height: 2,
        pixelHeights: new Float32Array(4).fill(built.autoPaintResult!.totalHeight),
        pixelSize: 0.1,
        heightScale: 1,
        strength: 'medium',
        yieldIntervalMs: 0,
        onYield: async () => {
            yields++;
            current = false;
        },
        isCurrent: () => current,
    })) {
        published++;
        part.mesh.geometry.dispose();
    }
    assert.ok(yields > 0);
    assert.equal(published, 0);
});

test('multi-head 3MF parts are named by print layer, head, and filament like the Head Schedule (#201)', async () => {
    const { state, result, colors, layers } = multiHeadFixture();
    // One XML-hostile name, one plain name, and unnamed filaments that fall back to hex.
    const names = ['PLA <Black> & "Matte"', 'Red'];
    state.filaments = state.filaments.map((filament, i) =>
        names[i] ? { ...filament, name: names[i] } : filament
    );
    const built = multiHeadBuildSnapshot(state, result);
    const plan = getMultiHeadRoutingPlan(built)!;
    const rows = ['0101', '1010', '01.1', '10.0'];
    const pixelHeights = Float32Array.from([...rows.join('')], (value, i) =>
        value === '.'
            ? 0
            : layers[i % 5 === 0 ? 2 : 7].startZ + layers[i % 5 === 0 ? 2 : 7].thickness
    );
    const parts: MultiHeadMeshPart[] = [];
    for await (const part of generateMultiHeadMeshes({
        plan,
        data: inputPixels(colors, rows),
        imageWidth: 4,
        minX: 0,
        minY: 0,
        width: 4,
        height: 4,
        pixelHeights,
        pixelSize: 0.1,
        heightScale: 1,
        strength: 'medium',
        yieldIntervalMs: Infinity,
        onYield: async () => {},
    }))
        parts.push(part);
    assert.ok(parts.length > layers.length, 'several regions share each print layer');
    const root = new THREE.Group();
    root.add(...parts.map((part) => part.mesh));
    const schedule = buildMultiHeadSchedule(plan)!;
    const activeEvent = (layer: number) =>
        schedule.findLast((event) => event.startLayer <= layer + 1)!;
    const expected = parts.map((part) => {
        const head = part.mesh.userData.nozzleIndex as number;
        const entry = activeEvent(part.layerIndex).nozzles[head - 1];
        assert.equal(entry.filamentHex, part.mesh.userData.kromacutFilamentHex);
        return `Layer ${part.layerIndex + 1} · Head ${head} · ${entry.filamentName}`;
    });
    assert.ok(expected.some((name) => name.endsWith(` · ${names[0]}`)));
    assert.ok(expected.some((name) => name.endsWith(` · ${names[1]}`)));
    assert.ok(
        expected.some((name) => / · #[0-9A-F]{6}$/.test(name)),
        'hex fallback'
    );

    const options = {
        ...multiHeadExportOptions(plan),
        layerHeight: built.layerHeight,
        firstLayerHeight: built.slicerFirstLayerHeight,
        smoothMeshingStrength: 'medium' as const,
    };
    const exportFiles = async () => {
        const { zip } = await export3mfArchive(root, options);
        const files = new Map<string, string>();
        for (const path of Object.keys(zip.files).sort()) {
            if (!zip.files[path].dir) files.set(path, await zip.file(path)!.async('string'));
        }
        return files;
    };
    const unescape = (value: string) =>
        value
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&amp;/g, '&');
    const partNames = (files: Map<string, string>) => ({
        model: [
            ...files.get('3D/3dmodel.model')!.matchAll(/<object\b[^>]*\bname="([^"]*)">\s*<mesh>/g),
        ].map(([, name]) => unescape(name)),
        settings: [
            ...files
                .get('Metadata/model_settings.config')!
                .matchAll(/<part id="\d+"[^>]*>\s*<metadata key="name" value="([^"]*)"\/>/g),
        ].map(([, name]) => unescape(name)),
    });
    // Names are the only difference from an export without them.
    const withoutNames = (files: Map<string, string>) =>
        new Map(
            [...files].map(([path, text]) => [
                path,
                text
                    .replace(/p:UUID="[0-9a-f-]+"/g, 'p:UUID="generated"')
                    .replace(/(<object\b[^>]*\bname=")[^"]*(">\s*<mesh>)/g, '$1$2')
                    .replace(/(<part id="\d+"[^>]*>\s*<metadata key="name" value=")[^"]*/g, '$1'),
            ])
        );

    const named = await exportFiles();
    assert.deepEqual(partNames(named), { model: expected, settings: expected });
    const escapedName = 'PLA &lt;Black&gt; &amp; &quot;Matte&quot;';
    assert.ok(named.get('3D/3dmodel.model')!.includes(escapedName));
    assert.ok(named.get('Metadata/model_settings.config')!.includes(escapedName));

    // Before #201, multi-head parts fell back to the exported group index.
    for (const part of parts) delete part.mesh.userData.kromacutPartName;
    const unnamed = await exportFiles();
    assert.deepEqual(
        partNames(unnamed).model,
        parts.map((part, i) => `Layer ${i + 1} (${part.mesh.userData.kromacutFilamentHex})`)
    );
    assert.deepEqual(
        withoutNames(named),
        withoutNames(unnamed),
        'geometry, materials, extruders, object order, and pauses are unchanged'
    );
});

test('multi-head regions visit only their own pixels, not the whole image (#191)', async () => {
    // Every color on one shared filament path: the case that used to scan the
    // whole image once per color. Compact colors are one pixel; scattered ones
    // are two pixels at opposite corners of the image.
    for (const scattered of [false, true]) {
        const { state, result, colors } = multiHeadFixture();
        const plan = getMultiHeadRoutingPlan(multiHeadBuildSnapshot(state, result))!;
        const side = 48;
        const count = side * side;
        const data = new Uint8ClampedArray(count * 4);
        for (let i = 0; i < count; i++) {
            const color = scattered ? Math.min(i, count - 1 - i) : i;
            const hex = `#${(0x400000 + color).toString(16).toUpperCase()}`;
            plan.colorLayerFilaments.set(hex, plan.colorLayerFilaments.get(colors[0])!);
            plan.perColorLayerColors.set(hex, plan.perColorLayerColors.get(colors[0])!);
            data.set([0x40, color >> 8, color & 255, 255], i * 4);
        }
        let scannedRows = 0;
        let meshes = 0;
        for await (const part of generateMultiHeadMeshes({
            plan,
            data,
            imageWidth: side,
            minX: 0,
            minY: 0,
            width: side,
            height: side,
            pixelHeights: new Float32Array(count).fill(state.autoPaintResult!.totalHeight),
            pixelSize: 0.1,
            heightScale: 1,
            strength: 'medium',
            yieldIntervalMs: Infinity,
            onYield: async () => {},
            // The cap pass reports once when it starts and once per visited row.
            onLayerProgress: (_layer, progress) => {
                if (progress.phase === 'caps') scannedRows++;
            },
        })) {
            part.mesh.geometry.dispose();
            if (part.layerIndex > 0) break;
            meshes++;
            assertHealthyMesh(`region ${meshes}`, sourceMesh(part.mesh));
        }
        const regions = scattered ? count / 2 : count;
        assert.equal(meshes, regions);
        // One or two rows per region, not the image's 48 rows per region.
        assert.equal(scannedRows, regions * (scattered ? 3 : 2));
    }
});

/**
 * A picture whose first `colorCount` pixels each have a color of their own, and the same picture
 * with one color per stack. The colors follow two filament paths, some with a filler.
 */
function manyColorPicture(colorCount: number) {
    const { state, result, colors, layers } = multiHeadFixture();
    const plan = getMultiHeadRoutingPlan(multiHeadBuildSnapshot(state, result))!;
    const [filaments, faces] = [plan.colorLayerFilaments, plan.perColorLayerColors];
    plan.colorLayerFilaments = new Map();
    plan.perColorLayerColors = new Map();
    const tops = layers.map((layer) => layer.startZ + layer.thickness);
    const random = seededRandom(7);
    const [width, height] = [72, 60];
    const pictures = [0, 1].map(() => new Uint8ClampedArray(width * height * 4));
    const pixelHeights = new Float32Array(width * height);
    const fillerLayers: Record<string, number> = {};
    const firstOfStack = new Map<string, number>();
    const partsPerLayer = tops.map(() => new Set<string>());
    for (let i = 0; i < colorCount; i++) {
        // Blocks with noise, so equal stacks meet along edges and at corners.
        const block = Math.floor((i % width) / 7) + 3 * Math.floor(i / width / 7);
        const kind = random.next() < 0.7 ? block % 8 : random.below(8);
        // Kinds 6 and 7 differ from 0 and 1 in one layer's filament or preview color alone.
        const path = colors[kind % 2];
        const hex = `#${(0x400000 + i).toString(16)}`;
        // Equal arrays, not the same ones: what they hold decides.
        plan.colorLayerFilaments.set(
            hex,
            filaments
                .get(path)!
                .map((filament, l) =>
                    kind === 6 && l === 2 ? filaments.get(colors[1])![l] : filament
                )
        );
        plan.perColorLayerColors.set(
            hex,
            faces.get(path)!.map((face, l) => (kind === 7 && l === 3 ? '#123456' : face))
        );
        // Ends in the base layer, which is as good as none, or above it.
        fillerLayers[hex] = [0, 1, 3][kind % 3];
        if (random.next() < 0.03) continue;
        const top = 5 + random.below(3);
        pixelHeights[i] = tops[top];
        const stack = `${kind < 6 ? kind % 2 : kind} ${kind % 3 === 2} ${top}`;
        if (!firstOfStack.has(stack)) firstOfStack.set(stack, i);
        for (const [p, color] of [i, firstOfStack.get(stack)!].entries())
            pictures[p].set([0x40, color >> 8, color & 255, 255], i * 4);
        for (let l = 0; l <= top; l++) partsPerLayer[l].add(stack);
    }
    const build = async (
        data: Uint8ClampedArray,
        strength: 'none' | 'minimal' | 'medium' | 'aggressive',
        hexes = [...plan.colorLayerFilaments.keys()],
        layerCount = Infinity
    ) => {
        const only = <T>(all: Map<string, T>) =>
            new Map(hexes.map((hex) => [hex, all.get(hex)!] as const));
        const parts: MultiHeadModelPart[] = [];
        for await (const part of generateMultiHeadParts({
            plan: {
                ...plan,
                colorLayerFilaments: only(plan.colorLayerFilaments),
                perColorLayerColors: only(plan.perColorLayerColors),
            },
            data,
            imageWidth: width,
            minX: 0,
            minY: 0,
            width,
            height,
            pixelHeights,
            pixelSize: 0.1,
            heightScale: 1,
            strength,
            fillerLayers,
            fillerStartLayer: 1,
            ...noYield,
        })) {
            if (part.layerIndex >= layerCount) break;
            delete part.metrics;
            parts.push(part);
        }
        return parts;
    };
    const stackHexes = [...firstOfStack.values()].map(
        (color) => `#${(0x400000 + color).toString(16)}`
    );
    return { pictures, stackHexes, build, partsPerLayer: partsPerLayer.map((set) => set.size) };
}

test('a multi-head picture nobody reduced builds like the same picture with one color per stack', async () => {
    const { pictures, stackHexes, build, partsPerLayer } = manyColorPicture(
        MAX_COLORS_WITH_OWN_PARTS + 1
    );
    for (const strength of ['none', 'minimal', 'medium', 'aggressive'] as const) {
        const parts = await build(pictures[0], strength);
        assert.deepEqual(
            partsPerLayer.map((_, layer) => parts.filter((p) => p.layerIndex === layer).length),
            partsPerLayer,
            `${strength}: a part per stack on each layer`
        );
        assert.deepEqual(parts, await build(pictures[1], strength, stackHexes), strength);
        for (const [i, { part }] of parts.entries())
            assertHealthyMesh(`${strength} part ${i}`, part);
    }
});

test('a multi-head picture with as many colors as one palette can have keeps parts per color', async () => {
    const { pictures, build } = manyColorPicture(MAX_COLORS_WITH_OWN_PARTS);
    const parts = await build(pictures[0], 'none', undefined, 1);
    const printed = new Set<number>();
    for (let i = 0; i < pictures[0].length; i += 4)
        if (pictures[0][i + 3]) printed.add((pictures[0][i + 1] << 8) | pictures[0][i + 2]);
    assert.equal(parts.length, printed.size);
});
