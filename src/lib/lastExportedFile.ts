/**
 * Files above this are written again each time rather than kept, as a model above it is not kept
 * while the next one builds. A kept file costs its own size in memory.
 */
const MAX_KEPT_FILE_BYTES = 256 * 1024 * 1024;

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
 * Whether the browser still has all of a file. It may have moved parts to disk and lost them, and
 * a browser download reports no failure, so every retry would fail the same way.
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

/**
 * Remembers the last file written for one built model, so saving it again is instant. The file
 * stays next to the text of everything it was written from, and only the same text gives it back:
 * whatever order exports run or fail in, a file can never stand in for other inputs. Pass the whole
 * options, so an option added later is compared too. Inputs that text cannot hold are always
 * written. The file goes when its owner, the model's exporter, does.
 */
export function rememberLastFile(maxBytes = MAX_KEPT_FILE_BYTES) {
    let last: { inputs: string; file: Blob } | null = null;
    return async (inputs: Record<string, unknown>, write: () => Promise<Blob>): Promise<Blob> => {
        const text = isPlainData(inputs) ? JSON.stringify(inputs) : null;
        let kept = last;
        if (kept && kept.inputs === text && (await isReadable(kept.file))) return kept.file;
        // Let go of the old file before writing, so an export needs no more memory than without one.
        last = kept = null;
        const file = await write();
        if (text !== null && file.size <= maxBytes) last = { inputs: text, file };
        return file;
    };
}
