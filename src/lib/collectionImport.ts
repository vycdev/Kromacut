import { deduplicateName } from './nameUtils.ts';

export interface ImportSummary<T> {
    imported: T[];
    /** Accepted files in input order, including already-saved content matches. */
    resolved: T[];
    skipped: string[];
    /** Records refused as too large or unusable, with the reason; not duplicates. */
    rejected?: string[];
    overwritten: string[];
    renamed: string[];
}

/** Merge a freshly sanitized profile or palette into the working copy of its collection. */
export function mergeImport<T extends { id: string; name: string }>(
    items: T[],
    summary: ImportSummary<T>,
    item: T,
    sameContent: (saved: T, incoming: T) => boolean
) {
    const index = items.findIndex((saved) => saved.id === item.id);
    if (index >= 0) {
        items[index] = item;
        summary.overwritten.push(item.name);
    } else {
        const match = items.find((saved) => sameContent(saved, item));
        if (match) {
            summary.resolved.push(match);
            summary.skipped.push(`${item.name} (matches "${match.name}")`);
            return;
        }
        if (items.some((saved) => saved.name === item.name)) {
            item.name = deduplicateName(
                item.name,
                items.map((saved) => saved.name)
            );
            summary.renamed.push(item.name);
        }
        items.push(item);
    }
    summary.imported.push(item);
    summary.resolved.push(item);
}

/** Accept a single record or a batch. Each importer validates the contents. */
export function parseCollectionFile<T>(json: string, arrayKey: keyof T): T[] | null {
    try {
        const parsed = JSON.parse(json);
        if (Array.isArray(parsed)) return parsed;
        return parsed && typeof parsed === 'object' && Array.isArray(parsed[arrayKey])
            ? [parsed]
            : null;
    } catch {
        return null;
    }
}
