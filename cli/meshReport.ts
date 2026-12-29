/**
 * Reads exported 3MF and STL files back and checks the topology slicers care about: every edge
 * shared by exactly two triangles in opposite directions (closed, consistently wound), no
 * degenerate or duplicate triangles. Used by `inspect` and by the export self-check.
 */
import { CliError } from './errors.ts';
import { countTopologyByVertex, type TopologyCounts } from './topologyCounts.ts';
import {
    readZipDirectory,
    readZipEntry,
    readZipEntryBytes,
    readZipEntryNative,
    ZipFormatError,
    type ZipEntry,
    type ZipEntryReader,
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

/**
 * Counts by sorting every edge. Slow and large on big models, but it also takes indices that are
 * not the number of a vertex, as damaged files have; `countTopologyByVertex` counts the others.
 */
function countTopologyOfAnyIndices(
    indices: ArrayLike<number>,
    vertexCount: number,
    triangleCount: number
): TopologyCounts {
    // Edges become numeric keys from*V+to (exact below 2^53, i.e. up to ~94M vertices).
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
    return {
        boundaryEdges: undirectedRuns.single,
        nonManifoldEdges: undirectedRuns.over,
        inconsistentWindingEdges: directedRuns.over,
        degenerateTriangles,
        duplicateTriangles,
    };
}

export function inspectTopology(
    positions: ArrayLike<number>,
    indices: ArrayLike<number>
): TopologyReport {
    const vertexCount = positions.length / 3;
    const triangleCount = Math.floor(indices.length / 3);
    const counts =
        countTopologyByVertex(indices, vertexCount, triangleCount) ??
        countTopologyOfAnyIndices(indices, vertexCount, triangleCount);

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
        ...counts,
        watertight: triangleCount > 0 && Object.values(counts).every((count) => count === 0),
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

const LESS = 60;
const GREATER = 62;
const QUOTE = 34;
const SLASH = 47;
const SPACE = 32;

/** The first ">" outside quotes at or after `at`, which is outside quotes itself; or -1. */
function tagEnd(bytes: Uint8Array, at: number): number {
    let quoted = false;
    for (; at < bytes.length; at++) {
        const code = bytes[at];
        if (code === QUOTE) quoted = !quoted;
        else if (code === GREATER && !quoted) return at;
    }
    return -1;
}

const ascii = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

function startsWith(bytes: Uint8Array, at: number, text: Uint8Array): boolean {
    for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text[i]) return false;
    return true;
}

const COMMENT = ascii('<!--');
const CDATA = ascii('<![CDATA[');
const VERTEX_ROW = ['<vertex x="', '" y="', '" z="'].map(ascii);
const TRIANGLE_ROW = ['<triangle v1="', '" v2="', '" v3="'].map(ascii);

/** More bytes than a row the row reader takes can have, up to its last quote and "/>". */
const ROW_BYTES = 128;
/** Integers of this many digits, and powers of ten up to it, are exact: so is their quotient. */
const MAX_DIGITS = 15;
const POWERS_OF_TEN = Float64Array.from({ length: MAX_DIGITS + 1 }, (_, power) => 10 ** power);

interface ModelScan {
    objects: ThreeMfObjectReport[];
    materials: Array<{ name: string; color: string }>;
    buildItems: number;
}

/**
 * Scans 3D/3dmodel.model as a stream of UTF-8 chunks: tags may be split anywhere between
 * chunks, and only one partial tag is held at a time. Vertex and triangle rows written the usual
 * way are read straight from their bytes; every other tag is read as text.
 */
export class ModelXmlScanner {
    private carry = new Uint8Array(0);
    /** Where the row reader stopped. */
    private cursor = 0;
    private object: { attributes: string; hasMesh: boolean } | null = null;
    private positions = new NumberBuffer();
    private indices = new NumberBuffer();
    readonly scan: ModelScan = { objects: [], materials: [], buildItems: 0 };
    private extruders: Map<string, number>;

    constructor(extruders: Map<string, number> = new Map()) {
        this.extruders = extruders;
    }

    push(chunk: Uint8Array) {
        let bytes = chunk;
        if (this.carry.length > 0) {
            bytes = new Uint8Array(this.carry.length + chunk.length);
            bytes.set(this.carry);
            bytes.set(chunk, this.carry.length);
        }
        const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
        const lastRow = bytes.length - ROW_BYTES;
        let at = 0;
        for (;;) {
            while (at < bytes.length && bytes[at] !== LESS) at++;
            if (at === bytes.length) break;
            if (this.object && at <= lastRow && this.row(bytes, at)) {
                at = this.cursor;
                continue;
            }
            const comment = startsWith(bytes, at, COMMENT);
            if (comment || startsWith(bytes, at, CDATA)) {
                const close = comment ? text.indexOf('-->', at + 4) : text.indexOf(']]>', at + 9);
                if (close < 0) break;
                at = close + 3;
                continue;
            }
            const close = tagEnd(bytes, at + 1);
            if (close < 0) break;
            this.tag(text.toString('utf8', at + 1, close));
            at = close + 1;
        }
        this.carry = bytes.slice(at);
        if (this.carry.length > MAX_TAG_LENGTH) {
            throw new ZipFormatError('3D/3dmodel.model has a tag longer than 16 MiB');
        }
    }

    finish(): ModelScan {
        if (this.carry.length > 0) throw new ZipFormatError('3D/3dmodel.model ends mid-tag');
        if (this.object) throw new ZipFormatError('3D/3dmodel.model ends inside an object');
        return this.scan;
    }

    /**
     * Reads the vertex or triangle row at `at`, if it is one with plain numbers in the usual
     * order, and moves the cursor past it. Anything else is left to `tag`.
     */
    private row(bytes: Uint8Array, at: number): boolean {
        const vertex = bytes[at + 1] === 118; /* v */
        const parts = vertex ? VERTEX_ROW : TRIANGLE_ROW;
        this.cursor = at;
        const a = this.number(bytes, parts[0], vertex);
        if (a !== a) return false;
        const b = this.number(bytes, parts[1], vertex);
        if (b !== b) return false;
        const c = this.number(bytes, parts[2], vertex);
        if (c !== c || bytes[this.cursor] !== QUOTE) return false;
        let end = this.cursor + 1;
        if (bytes[end] === SPACE) end++;
        if (bytes[end] === SLASH) end++;
        if (bytes[end] !== GREATER) {
            // Triangles may have more attributes, such as materials, which the check ignores.
            end = vertex ? -1 : tagEnd(bytes, this.cursor + 1);
            if (end < 0) return false;
        }
        this.cursor = end + 1;
        (vertex ? this.positions : this.indices).push3(a, b, c);
        return true;
    }

    /** The number after `prefix` at the cursor, which it moves past both; NaN if it is not plain. */
    private number(bytes: Uint8Array, prefix: Uint8Array, signed: boolean): number {
        if (!startsWith(bytes, this.cursor, prefix)) return NaN;
        let at = this.cursor + prefix.length;
        const negative = signed && bytes[at] === 45; /* - */
        if (negative) at++;
        const limit = at + MAX_DIGITS;
        let value = 0;
        let digits = at;
        let digit: number;
        while (at < limit && (digit = bytes[at] - 48) >= 0 && digit <= 9) {
            value = value * 10 + digit;
            at++;
        }
        if (at === digits) return NaN;
        if (signed && bytes[at] === 46 /* . */) {
            digits = ++at;
            // The point took a place, so this many digits or fewer in all.
            while (at < limit && (digit = bytes[at] - 48) >= 0 && digit <= 9) {
                value = value * 10 + digit;
                at++;
            }
            if (at === digits) return NaN;
            value /= POWERS_OF_TEN[at - digits];
        }
        // A number with more digits stops here before its closing quote, so its row is no match.
        this.cursor = at;
        return negative ? -value : value;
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
    /** Bytes read per step; small values exercise tags split across chunks. */
    chunkSize?: number;
}

/**
 * Read a 3MF back without holding its model XML at once: entries are inflated in chunks and the
 * model is scanned tag by tag. A file that is not a readable 3MF is INVALID_INPUT.
 */
export async function inspect3mf(
    bytes: Uint8Array,
    label: string,
    options: Inspect3mfOptions = {}
): Promise<ThreeMfReport> {
    try {
        return await read3mf(bytes, readZipEntryNative, options.chunkSize);
    } catch {
        // zlib and fflate word damage differently, and may not agree on what is damaged. fflate
        // reads the file again to say what is wrong.
    }
    try {
        return await read3mf(bytes, readZipEntry, options.chunkSize);
    } catch (error) {
        if (error instanceof CliError) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        throw new CliError('INVALID_INPUT', `${label}: not a readable 3MF (${reason})`);
    }
}

async function read3mf(
    bytes: Uint8Array,
    readModel: ZipEntryReader,
    chunkSize?: number
): Promise<ThreeMfReport> {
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
    await readModel(bytes, modelEntry, (chunk) => scanner.push(chunk), chunkSize);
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
class CornerWelder {
    private count = 0;
    private corners = 0;
    private readonly indices: Uint32Array;
    /** Coordinates of the vertices so far, and the same as bits. */
    private coordinates = new Float32Array(3 * 1024);
    private bits = new Uint32Array(this.coordinates.buffer);
    /** Vertices plus one by the hash of their coordinates, at most half full; 0 is free. */
    private slots = new Uint32Array(2 * 1024);

    constructor(cornerCount: number) {
        this.indices = new Uint32Array(cornerCount);
    }

    private slot(x: number, y: number, z: number): number {
        // Round coordinates end in zero bits, so the high bits have to reach the low ones.
        let hash = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d);
        hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
        return (hash ^ (hash >>> 13)) & (this.slots.length - 1);
    }

    private grow() {
        const coordinates = new Float32Array(2 * this.coordinates.length);
        const bits = new Uint32Array(coordinates.buffer);
        bits.set(this.bits);
        this.coordinates = coordinates;
        this.bits = bits;
        this.slots = new Uint32Array(2 * this.slots.length);
        const { slots } = this;
        for (let id = 0; id < this.count; id++) {
            let slot = this.slot(bits[id * 3], bits[id * 3 + 1], bits[id * 3 + 2]);
            while (slots[slot] !== 0) slot = (slot + 1) & (slots.length - 1);
            slots[slot] = id + 1;
        }
    }

    /** Adds a corner by the bits of its float32 coordinates. */
    corner(x: number, y: number, z: number) {
        if (x === 0x80000000) x = 0;
        if (y === 0x80000000) y = 0;
        if (z === 0x80000000) z = 0;
        if (2 * this.count >= this.slots.length) this.grow();
        const { slots, bits } = this;
        let slot = this.slot(x, y, z);
        for (;;) {
            const id = slots[slot] - 1;
            if (id < 0) break;
            if (bits[id * 3] === x && bits[id * 3 + 1] === y && bits[id * 3 + 2] === z) {
                this.indices[this.corners++] = id;
                return;
            }
            slot = (slot + 1) & (slots.length - 1);
        }
        bits[this.count * 3] = x;
        bits[this.count * 3 + 1] = y;
        bits[this.count * 3 + 2] = z;
        this.indices[this.corners++] = this.count;
        slots[slot] = ++this.count;
    }

    inspect(): TopologyReport {
        // The table is not needed any more, and counting needs room.
        this.slots = new Uint32Array(0);
        return inspectTopology(this.coordinates.subarray(0, this.count * 3), this.indices);
    }
}

/** Weld STL corners by exact coordinates, then check the closed surface. */
export function inspectStl(bytes: Uint8Array, label: string): StlReport {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const binaryCount = bytes.length >= 84 ? view.getUint32(80, true) : -1;
    if (binaryCount >= 0 && 84 + binaryCount * 50 === bytes.length) {
        const welder = new CornerWelder(binaryCount * 3);
        for (let t = 0; t < binaryCount; t++) {
            const base = 84 + t * 50 + 12;
            for (let v = 0; v < 3; v++) {
                const at = base + v * 12;
                welder.corner(
                    view.getUint32(at, true),
                    view.getUint32(at + 4, true),
                    view.getUint32(at + 8, true)
                );
            }
        }
        const header = new TextDecoder().decode(bytes.subarray(0, 80)).replace(/\0+$/, '').trim();
        return { format: 'binary', header, ...welder.inspect() };
    }
    const text = new TextDecoder().decode(bytes);
    if (!/^\s*solid\b/.test(text)) {
        throw new CliError('INVALID_INPUT', `${label}: not a binary or ASCII STL file`);
    }
    const corners = Array.from(text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g));
    if (corners.length % 3 !== 0) {
        throw new CliError('INVALID_INPUT', `${label}: STL facets must have three vertices`);
    }
    const welder = new CornerWelder(corners.length);
    const point = new Float32Array(3);
    const pointBits = new Uint32Array(point.buffer);
    for (const match of corners) {
        for (let axis = 0; axis < 3; axis++) point[axis] = Number(match[axis + 1]);
        welder.corner(pointBits[0], pointBits[1], pointBits[2]);
    }
    return { format: 'ascii', ...welder.inspect() };
}
