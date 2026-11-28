/**
 * The encoded Blob behind each edited history image's object URL. Crash
 * recovery stores that Blob directly instead of reading the URL back, which
 * would copy the image and, in the desktop app, is refused by its content
 * security policy. The Blob is the one the URL already keeps alive, so holding
 * it here costs no memory while the URL is in history.
 */

const blobs = new Map<string, { blob: Blob; seen: boolean; created: number }>();
// An edit is committed in the same task that creates its URL; this is only a backstop.
const UNSEEN_GRACE_MS = 60_000;

/** Creates an object URL for an edited image that history will own. */
export function createHistoryImageUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    blobs.set(url, { blob, seen: false, created: Date.now() });
    return url;
}

export function historyImageBlob(url: string): Blob | undefined {
    return blobs.get(url)?.blob;
}

/**
 * Forgets URLs that have left history. A URL that has never been in history
 * yet is kept for a while, since its commit can render after this runs.
 */
export function pruneHistoryImageBlobs(retained: ReadonlySet<string>, now = Date.now()): void {
    for (const [url, entry] of blobs) {
        if (retained.has(url)) entry.seen = true;
        else if (entry.seen || now - entry.created > UNSEEN_GRACE_MS) blobs.delete(url);
    }
}

/** Revokes a URL that will not reach history and forgets its Blob at once. */
export function revokeHistoryImageUrl(url: string): void {
    blobs.delete(url);
    URL.revokeObjectURL(url);
}
