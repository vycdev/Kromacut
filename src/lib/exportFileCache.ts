/**
 * Keeps the file a model was last exported to, so downloading it again, or opening it in a slicer
 * after a download, saves that file instead of writing the whole model again. One belongs to each
 * built model, and it reuses a file only for exactly the same export inputs.
 */

/**
 * Files above this are written again each time rather than kept. A kept file costs its own size in
 * memory; the 352 MB 3MF of an 11-megapixel relief is about a quarter of what its preview uses.
 */
const MAX_KEPT_EXPORT_BYTES = 512 * 1024 * 1024;

/** Values JSON writes in full, so two different ones never give the same text. */
function isPlainData(value: unknown): boolean {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (typeof value !== 'object') return false;
    if (Array.isArray(value)) return Array.from(value).every(isPlainData);
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    return Object.values(value).every((entry) => entry === undefined || isPlainData(entry));
}

/**
 * Everything an export's file depends on beside its model, as text, or null when some of it cannot
 * be compared that way: such an export is always written. Callers pass their whole options, so an
 * option added later is compared too, or stops the reuse, without anyone listing it here.
 */
export function exportFileKey(inputs: Record<string, unknown>): string | null {
    return isPlainData(inputs) ? JSON.stringify(inputs) : null;
}

/**
 * Whether the browser still has all of a file. It may have moved parts to disk or run out of room
 * for them, and a browser download reports no failure, so every retry would fail the same way.
 * Reading 352 MB takes about 0.1 s.
 */
async function isReadable(file: Blob): Promise<boolean> {
    const band = 16 * 1024 * 1024;
    try {
        for (let start = 0; start < file.size; start += band) {
            await file.slice(start, start + band).arrayBuffer();
        }
        return true;
    } catch {
        return false;
    }
}

export interface ExportFileCache {
    /** The kept file when it was written for the same key; otherwise what `write` makes. */
    file(key: string | null, write: () => Promise<Blob>): Promise<Blob>;
    /** Forgets the kept file, and the one an export under way is about to finish. */
    drop(): void;
}

export function createExportFileCache(maxBytes = MAX_KEPT_EXPORT_BYTES): ExportFileCache {
    let kept: { key: string; file: Blob } | null = null;
    /** Only the newest export may leave its file here, and only if nothing was dropped since. */
    let turn = 0;
    return {
        async file(key, write) {
            const match = kept?.key === key ? kept.file : null;
            if (match && (await isReadable(match))) return match;
            // Before writing, so an export never needs more memory than without a kept file.
            kept = null;
            const own = ++turn;
            const file = await write();
            if (own === turn && key !== null && file.size <= maxBytes) kept = { key, file };
            return file;
        },
        drop() {
            kept = null;
            turn++;
        },
    };
}
