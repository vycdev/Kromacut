/**
 * Reads exported 3MF and STL files back and checks the topology slicers care about: every edge
 * shared by exactly two triangles in opposite directions (closed, consistently wound), no
 * degenerate or duplicate triangles. Used by `inspect` and by the export self-check.
 */
import { CliError } from './errors.ts';
import {
    readZipDirectory,
    readZipEntry,
    readZipEntryBytes,
    ZipFormatError,
    type ZipEntry,
} from './zipReader.ts';

export interface TopologyReport {
    vertexCount: number;
    triangleCount: number;
    /** Edges used by one triangle: holes in the surface. */
    boundaryEdges: number;
    /** Edges used by three or more triangles. */
    nonManifoldEdges: number;
    /** Directed edges used twice: neighbouring triangles wound the same way. */
    inconsistentWindingEdges: number;
    degenerateTriangles: number;
    duplicateTriangles: number;
    /** True when the mesh is closed, manifold and consistently wound. */
    watertight: boolean;
    bounds: { min: [number, number, number]; max: [number, number, number] } | null;
}

/** Count keys in a sorted array that occur once, and more than `limit` times. */
function countRuns(sorted: Float64Array, limit: number): { single: number; over: number } {
    let single = 0;
    let over = 0;
    for (let i = 0; i < sorted.length; ) {
        let j = i + 1;
        while (j < sorted.length && sorted[j] === sorted[i]) j++;
        const run = j - i;
        if (run === 1) single++;
        if (run > limit) over++;
        i = j;
    }
    return { single, over };
}

export function inspectTopology(
    positions: ArrayLike<number>,
    indices: ArrayLike<number>
): TopologyReport {
    const vertexCount = positions.length / 3;
    const triangleCount = Math.floor(indices.length / 3);
    // Edges become numeric keys from*V+to (exact below 2^53, i.e. up to ~94M vertices) and are
    // counted by sorting, which is far faster than string-keyed maps on million-triangle models.
    const V = Math.max(1, vertexCount);
    const undirected = new Float64Array(triangleCount * 3);
    const directed = new Float64Array(triangleCount * 3);
    const triangles = new Map<number, number | number[]>();
    let edgeCount = 0;
    let degenerateTriangles = 0;
    let duplicateTriangles = 0;
    for (let t = 0; t < triangleCount; t++) {
        const a = indices[t * 3];
        const b = indices[t * 3 + 1];
        const c = indices[t * 3 + 2];
        if (a === b || b === c || a === c) {
            degenerateTriangles++;
            continue;
        }
        const lo = Math.min(a, b, c);
        const hi = Math.max(a, b, c);
        const mid = a + b + c - lo - hi;
        const key = lo * V + mid;
        const seen = triangles.get(key);
        if (seen === undefined) triangles.set(key, hi);
        else if (seen === hi || (Array.isArray(seen) && seen.includes(hi))) duplicateTriangles++;
        else if (Array.isArray(seen)) seen.push(hi);
        else triangles.set(key, [seen, hi]);
        directed[edgeCount] = a * V + b;
        undirected[edgeCount++] = a < b ? a * V + b : b * V + a;
        directed[edgeCount] = b * V + c;
        undirected[edgeCount++] = b < c ? b * V + c : c * V + b;
        directed[edgeCount] = c * V + a;
        undirected[edgeCount++] = c < a ? c * V + a : a * V + c;
    }
    const undirectedRuns = countRuns(undirected.subarray(0, edgeCount).sort(), 2);
    const directedRuns = countRuns(directed.subarray(0, edgeCount).sort(), 1);
    const boundaryEdges = undirectedRuns.single;
    const nonManifoldEdges = undirectedRuns.over;
    const inconsistentWindingEdges = directedRuns.over;

    let bounds: TopologyReport['bounds'] = null;
    if (vertexCount > 0) {
        const min: [number, number, number] = [Infinity, Infinity, Infinity];
        const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < positions.length; i += 3) {
            for (let axis = 0; axis < 3; axis++) {
                const value = positions[i + axis];
                if (value < min[axis]) min[axis] = value;
                if (value > max[axis]) max[axis] = value;
            }
        }
        bounds = { min, max };
    }
    return {
        vertexCount,
        triangleCount,
        boundaryEdges,
        nonManifoldEdges,
        inconsistentWindingEdges,
        degenerateTriangles,
        duplicateTriangles,
        watertight:
            triangleCount > 0 &&
            boundaryEdges === 0 &&
            nonManifoldEdges === 0 &&
            inconsistentWindingEdges === 0 &&
            degenerateTriangles === 0 &&
            duplicateTriangles === 0,
        bounds,
    };
}

const attributePatterns = new Map<string, RegExp>();

function attribute(source: string, name: string): string | undefined {
    let pattern = attributePatterns.get(name);
    if (!pattern) {
        pattern = new RegExp(`\\b${name}="([^"]*)"`);
        attributePatterns.set(name, pattern);
    }
    return pattern.exec(source)?.[1];
}

export interface ThreeMfObjectReport extends TopologyReport {
    id: string;
    name: string;
    color?: string;
    extruder?: number;
}

export interface ThreeMfReport {
    objects: ThreeMfObjectReport[];
    materials: Array<{ name: string; color: string }>;
    buildItems: number;
    layerHeight?: number;
    firstLayerHeight?: number;
    extruderCount?: number;
    filamentColors?: string[];
    /** Print heights (mm) of pause markers for head or filament swaps. */
    pauseHeights: number[];
    metadataFiles: string[];
    allWatertight: boolean;
    totalTriangles: number;
}

/** Longest single tag the model scanner holds while waiting for its end. */
const MAX_TAG_LENGTH = 16 * 1024 * 1024;
/** Metadata entries are read whole; anything larger is not a Kromacut-shaped 3MF. */
const MAX_METADATA_BYTES = 64 * 1024 * 1024;

/** A growable typed array, so million-vertex meshes do not sit in plain JS number arrays. */
class NumberBuffer {
    data = new Float64Array(1024);
    length = 0;
    push3(a: number, b: number, c: number) {
        if (this.length + 3 > this.data.length) {
            const next = new Float64Array(this.data.length * 2);
            next.set(this.data);
            this.data = next;
        }
        this.data[this.length++] = a;
        this.data[this.length++] = b;
        this.data[this.length++] = c;
    }
    view() {
        return this.data.subarray(0, this.length);
    }
}

function tagName(inner: string): string {
    let end = 0;
    while (end < inner.length) {
        const code = inner.charCodeAt(end);
        // Whitespace or "/" ends the element name.
        if (code <= 32 || code === 47) break;
        end++;
    }
    return inner.slice(0, end);
}

function hasOddQuotes(source: string, from: number, to: number): boolean {
    let odd = false;
    for (let at = source.indexOf('"', from); at >= 0 && at < to; at = source.indexOf('"', at + 1)) {
        odd = !odd;
    }
    return odd;
}

interface ModelScan {
    objects: ThreeMfObjectReport[];
    materials: Array<{ name: string; color: string }>;
    buildItems: number;
}

/**
 * Scans 3D/3dmodel.model as a stream of text chunks: tags may be split anywhere between
 * chunks, and only one partial tag is held at a time.
 */
export class ModelXmlScanner {
    private carry = '';
    private object: { attributes: string; hasMesh: boolean } | null = null;
    private positions = new NumberBuffer();
    private indices = new NumberBuffer();
    readonly scan: ModelScan = { objects: [], materials: [], buildItems: 0 };
    private extruders: Map<string, number>;

    constructor(extruders: Map<string, number> = new Map()) {
        this.extruders = extruders;
    }

    push(text: string) {
        const source = this.carry ? this.carry + text : text;
        let at = 0;
        for (;;) {
            const open = source.indexOf('<', at);
            if (open < 0) {
                at = source.length;
                break;
            }
            let close: number;
            if (source.startsWith('<!--', open)) {
                close = source.indexOf('-->', open + 4);
                if (close < 0) {
                    at = open;
                    break;
                }
                at = close + 3;
                continue;
            }
            if (source.startsWith('<![CDATA[', open)) {
                close = source.indexOf(']]>', open + 9);
                if (close < 0) {
                    at = open;
                    break;
                }
                at = close + 3;
                continue;
            }
            close = source.indexOf('>', open + 1);
            while (close >= 0 && hasOddQuotes(source, open, close)) {
                close = source.indexOf('>', close + 1);
            }
            if (close < 0) {
                at = open;
                break;
            }
            this.tag(source.slice(open + 1, close));
            at = close + 1;
        }
        this.carry = at < source.length ? source.slice(at) : '';
        if (this.carry.length > MAX_TAG_LENGTH) {
            throw new ZipFormatError('3D/3dmodel.model has a tag longer than 16 MiB');
        }
    }

    finish(): ModelScan {
        if (this.carry.includes('<')) throw new ZipFormatError('3D/3dmodel.model ends mid-tag');
        if (this.object) throw new ZipFormatError('3D/3dmodel.model ends inside an object');
        return this.scan;
    }

    private tag(inner: string) {
        const first = inner.charCodeAt(0);
        if (first === 47 /* / */) {
            if (tagName(inner.slice(1)) === 'object' && this.object) this.endObject();
            return;
        }
        if (first === 63 /* ? */ || first === 33 /* ! */) return;
        const name = tagName(inner);
        const attributes = inner.slice(name.length);
        if (name === 'vertex') {
            if (!this.object) return;
            const fast = /^\s*x="([^"]*)"\s+y="([^"]*)"\s+z="([^"]*)"\s*\/?\s*$/.exec(attributes);
            this.positions.push3(
                Number(fast ? fast[1] : attribute(attributes, 'x')),
                Number(fast ? fast[2] : attribute(attributes, 'y')),
                Number(fast ? fast[3] : attribute(attributes, 'z'))
            );
        } else if (name === 'triangle') {
            if (!this.object) return;
            const fast = /^\s*v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"/.exec(attributes);
            this.indices.push3(
                Number(fast ? fast[1] : attribute(attributes, 'v1')),
                Number(fast ? fast[2] : attribute(attributes, 'v2')),
                Number(fast ? fast[3] : attribute(attributes, 'v3'))
            );
        } else if (name === 'mesh') {
            if (this.object) this.object.hasMesh = true;
        } else if (name === 'object') {
            if (this.object) throw new ZipFormatError('3D/3dmodel.model nests objects');
            if (/\/\s*$/.test(attributes)) return;
            this.object = { attributes, hasMesh: false };
            this.positions = new NumberBuffer();
            this.indices = new NumberBuffer();
        } else if (name === 'base') {
            this.scan.materials.push({
                name: attribute(attributes, 'name') ?? '',
                color: (attribute(attributes, 'displaycolor') ?? '').slice(0, 7).toUpperCase(),
            });
        } else if (name === 'item') {
            this.scan.buildItems++;
        }
    }

    private endObject() {
        const object = this.object!;
        this.object = null;
        if (!object.hasMesh) return;
        const id = attribute(object.attributes, 'id') ?? '';
        const pindex = attribute(object.attributes, 'pindex');
        this.scan.objects.push({
            id,
            name: attribute(object.attributes, 'name') ?? '',
            color: pindex !== undefined ? this.scan.materials[Number(pindex)]?.color : undefined,
            extruder: this.extruders.get(id),
            ...inspectTopology(this.positions.view(), this.indices.view()),
        });
        this.positions = new NumberBuffer();
        this.indices = new NumberBuffer();
    }
}

export interface Inspect3mfOptions {
    /** Compressed bytes inflated per step; small values exercise tags split across chunks. */
    chunkSize?: number;
}

/**
 * Read a 3MF back without holding its model XML as one string: entries are inflated in
 * chunks and the model is scanned tag by tag. A file that is not a readable 3MF is
 * INVALID_INPUT.
 */
export async function inspect3mf(
    bytes: Uint8Array,
    label: string,
    options: Inspect3mfOptions = {}
): Promise<ThreeMfReport> {
    try {
        return read3mf(bytes, options.chunkSize);
    } catch (error) {
        if (error instanceof CliError) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        throw new CliError('INVALID_INPUT', `${label}: not a readable 3MF (${reason})`);
    }
}

function read3mf(bytes: Uint8Array, chunkSize?: number): ThreeMfReport {
    let entries: ZipEntry[];
    try {
        entries = readZipDirectory(bytes);
    } catch (error) {
        throw new ZipFormatError(
            `not a ZIP archive: ${error instanceof Error ? error.message : String(error)}`
        );
    }
    const byName = new Map(entries.map((entry) => [entry.name, entry]));
    const text = (name: string): string | undefined => {
        const entry = byName.get(name);
        return entry
            ? new TextDecoder().decode(readZipEntryBytes(bytes, entry, MAX_METADATA_BYTES))
            : undefined;
    };
    const modelEntry = byName.get('3D/3dmodel.model');
    if (!modelEntry) throw new ZipFormatError('no 3D/3dmodel.model');
    const settingsXml = text('Metadata/model_settings.config') ?? '';
    const projectText = text('Metadata/project_settings.config');
    const gcodeXml = text('Metadata/custom_gcode_per_layer.xml') ?? '';
    let project: Record<string, unknown> = {};
    try {
        project = projectText ? (JSON.parse(projectText) as Record<string, unknown>) : {};
    } catch {
        project = {};
    }

    const extruders = new Map<string, number>();
    for (const match of settingsXml.matchAll(/<part\b[^>]*\bid="(\d+)"[^>]*>([\s\S]*?)<\/part>/g)) {
        const extruder = /<metadata key="extruder" value="(\d+)"/.exec(match[2]);
        if (extruder) extruders.set(match[1], Number(extruder[1]));
    }
    const scanner = new ModelXmlScanner(extruders);
    const decoder = new TextDecoder();
    readZipEntry(
        bytes,
        modelEntry,
        (chunk) => scanner.push(decoder.decode(chunk, { stream: true })),
        chunkSize
    );
    scanner.push(decoder.decode());
    const { objects, materials, buildItems } = scanner.finish();

    const numberSetting = (key: string) => {
        const value = project[key];
        const raw = Array.isArray(value) ? value[0] : value;
        const number = Number(raw);
        return raw !== undefined && Number.isFinite(number) ? number : undefined;
    };
    const filamentColors = Array.isArray(project.filament_colour)
        ? (project.filament_colour as string[])
        : undefined;
    const nozzles = Array.isArray(project.nozzle_diameter)
        ? (project.nozzle_diameter as unknown[]).length
        : undefined;
    return {
        objects,
        materials,
        buildItems,
        layerHeight: numberSetting('layer_height'),
        firstLayerHeight: numberSetting('initial_layer_print_height'),
        extruderCount: nozzles,
        filamentColors,
        pauseHeights: Array.from(gcodeXml.matchAll(/<layer\b([^>]*)\/>/g))
            .map((layer) => Number(attribute(layer[1], 'top_z')))
            .filter((value) => Number.isFinite(value)),
        metadataFiles: entries
            .map((entry) => entry.name)
            .filter((name) => !name.endsWith('/'))
            .sort(),
        allWatertight: objects.length > 0 && objects.every((object) => object.watertight),
        totalTriangles: objects.reduce((sum, object) => sum + object.triangleCount, 0),
    };
}

export interface StlReport extends TopologyReport {
    format: 'binary' | 'ascii';
    header?: string;
}

/** Welds corners with exactly equal float32 coordinates (−0 equals 0) into shared vertices. */
function createWelder(cornerCapacity: number) {
    let size = 1;
    while (size < cornerCapacity * 2) size <<= 1;
    const mask = size - 1;
    const slots = new Int32Array(size).fill(-1);
    const bits = new Uint32Array(cornerCapacity * 3);
    const positions: number[] = [];
    const indices: number[] = [];
    const scratch = new Float32Array(3);
    const scratchBits = new Uint32Array(scratch.buffer);
    return {
        positions,
        indices,
        corner(x: number, y: number, z: number) {
            scratch[0] = x;
            scratch[1] = y;
            scratch[2] = z;
            for (let k = 0; k < 3; k++) if (scratchBits[k] === 0x80000000) scratchBits[k] = 0;
            const bx = scratchBits[0];
            const by = scratchBits[1];
            const bz = scratchBits[2];
            let slot =
                (Math.imul(bx, 73856093) ^ Math.imul(by, 19349663) ^ Math.imul(bz, 83492791)) &
                mask;
            for (;;) {
                const id = slots[slot];
                if (id < 0) {
                    const next = positions.length / 3;
                    slots[slot] = next;
                    bits[next * 3] = bx;
                    bits[next * 3 + 1] = by;
                    bits[next * 3 + 2] = bz;
                    positions.push(scratch[0], scratch[1], scratch[2]);
                    indices.push(next);
                    return;
                }
                if (bits[id * 3] === bx && bits[id * 3 + 1] === by && bits[id * 3 + 2] === bz) {
                    indices.push(id);
                    return;
                }
                slot = (slot + 1) & mask;
            }
        },
    };
}

/** Weld STL corners by exact coordinates, then check the closed surface. */
export function inspectStl(bytes: Uint8Array, label: string): StlReport {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const binaryCount = bytes.length >= 84 ? view.getUint32(80, true) : -1;
    if (binaryCount >= 0 && 84 + binaryCount * 50 === bytes.length) {
        const welder = createWelder(binaryCount * 3);
        for (let t = 0; t < binaryCount; t++) {
            const base = 84 + t * 50 + 12;
            for (let v = 0; v < 3; v++) {
                const at = base + v * 12;
                welder.corner(
                    view.getFloat32(at, true),
                    view.getFloat32(at + 4, true),
                    view.getFloat32(at + 8, true)
                );
            }
        }
        const header = new TextDecoder().decode(bytes.subarray(0, 80)).replace(/\0+$/, '').trim();
        return { format: 'binary', header, ...inspectTopology(welder.positions, welder.indices) };
    }
    const text = new TextDecoder().decode(bytes);
    if (!/^\s*solid\b/.test(text)) {
        throw new CliError('INVALID_INPUT', `${label}: not a binary or ASCII STL file`);
    }
    const corners = Array.from(text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g));
    if (corners.length % 3 !== 0) {
        throw new CliError('INVALID_INPUT', `${label}: STL facets must have three vertices`);
    }
    const welder = createWelder(corners.length);
    for (const match of corners) {
        welder.corner(Number(match[1]), Number(match[2]), Number(match[3]));
    }
    return { format: 'ascii', ...inspectTopology(welder.positions, welder.indices) };
}
