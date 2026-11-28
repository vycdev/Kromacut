import { useCallback, useEffect, useRef } from 'react';
import { loadImageCanvas } from '../lib/imageCanvas';
import {
    canStoreImageSession,
    clearImageSession,
    keepHistoryWithinBudget,
    MissingImageSnapshotError,
    MAX_RECOVERED_BYTES,
    MAX_RECOVERED_HISTORY,
    planImageSessionSnapshot,
    prefetchImageSession,
    STARTER_IMAGE_ID,
    storeImageEntry,
    writeImageSession,
    type ImageHistorySnapshot,
    type RecoveredImageEntry,
} from '../lib/imageSession';
import type { useImageCanvas } from './useImageCanvas';
import type { useImageHistory } from './useImageHistory';

// Coalesce bursts such as touch-up strokes into one write.
const SAVE_DELAY_MS = 400;

interface Params {
    imageSrc: string | null;
    past: readonly string[];
    future: readonly string[];
    /** The bundled starter image, which is never stored. */
    starterSrc: string;
    /** The image history started with: the starter, or nothing while a session is pending. */
    initialSrc: string | null;
    restore: ReturnType<typeof useImageHistory>['restore'];
    prepareImageCanvas: ReturnType<typeof useImageCanvas>['prepareImageCanvas'];
    adoptImportedFile: ReturnType<typeof useImageCanvas>['adoptImportedFile'];
    importedFileFor: ReturnType<typeof useImageCanvas>['importedFileFor'];
}

function revokeAll(urls: readonly string[]) {
    for (const url of urls) URL.revokeObjectURL(url);
}

/**
 * Restores the image session stored before a crash or reload, then keeps the
 * stored copy in step with image history. Nothing is written until the
 * restore has finished or been refused, so startup never overwrites the
 * session it is about to recover.
 */
export function useImageSessionRecovery({
    imageSrc,
    past,
    future,
    starterSrc,
    initialSrc,
    restore,
    prepareImageCanvas,
    adoptImportedFile,
    importedFileFor,
}: Params) {
    const latestRef = useRef({ imageSrc, past, future });
    // Any image change before recovery finishes is the user's choice, and it wins.
    const touchedRef = useRef(false);
    const saverRef = useRef({
        ready: false,
        saving: false,
        dirty: false,
        timer: null as number | null,
        // Snapshots already stored, by history URL: their id and encoded size.
        stored: new Map<string, { id: string; size: number }>(),
        // Halved after each full-storage error, so later saves do not churn.
        maxHistory: MAX_RECOVERED_HISTORY,
    });

    /** Stores the plan's snapshots that fit the byte budget, then its record. */
    const storeSnapshot = useCallback(
        async (plan: ImageHistorySnapshot) => {
            const saver = saverRef.current;
            const kept = new Map<string, { id: string; size: number }>();
            let bytes = 0;
            // Fetches one snapshot at a time and drops it once stored, so at
            // most one transient copy is in memory.
            const store = async (src: string, force: boolean) => {
                // The same image can appear twice; it is stored and counted once.
                if (src === starterSrc || kept.has(src)) return true;
                const known = saver.stored.get(src);
                if (known) {
                    if (!force && bytes + known.size > MAX_RECOVERED_BYTES) return false;
                    bytes += known.size;
                    kept.set(src, known);
                    return true;
                }
                const file = importedFileFor(src);
                const blob = file ?? (await (await fetch(src)).blob());
                if (!force && bytes + blob.size > MAX_RECOVERED_BYTES) return false;
                const id = crypto.randomUUID();
                await storeImageEntry(id, { kind: file ? 'import' : 'edit', blob });
                const entry = { id, size: blob.size };
                saver.stored.set(src, entry);
                kept.set(src, entry);
                bytes += blob.size;
                return true;
            };
            const keptPlan = await keepHistoryWithinBudget(plan, store);
            const idOf = (src: string) =>
                src === starterSrc ? STARTER_IMAGE_ID : kept.get(src)!.id;
            await writeImageSession({
                current: idOf(keptPlan.current),
                past: keptPlan.past.map(idOf),
                future: keptPlan.future.map(idOf),
            });
            // The write deleted every snapshot it did not list.
            saver.stored = kept;
        },
        [importedFileFor, starterSrc]
    );

    const save = useCallback(async () => {
        const saver = saverRef.current;
        if (saver.timer !== null) window.clearTimeout(saver.timer);
        saver.timer = null;
        if (saver.saving) {
            saver.dirty = true;
            return;
        }
        saver.saving = true;
        try {
            if (!(await canStoreImageSession())) return;
            let retried = false;
            do {
                saver.dirty = false;
                const { imageSrc, past, future } = latestRef.current;
                const plan = planImageSessionSnapshot(
                    imageSrc,
                    past,
                    future,
                    starterSrc,
                    saver.maxHistory
                );
                try {
                    if (!plan) {
                        // Cleared, or back to the starter: nothing to bring back.
                        saver.stored = new Map();
                        await clearImageSession();
                        continue;
                    }
                    await storeSnapshot(plan);
                } catch (error) {
                    if (error instanceof MissingImageSnapshotError && !retried) {
                        // Another tab's save pruned a snapshot; store it again.
                        retried = true;
                        saver.stored = new Map();
                        saver.dirty = true;
                        continue;
                    }
                    // A stale copy must not come back as the current image.
                    console.warn('Image recovery copy could not be saved', error);
                    saver.stored = new Map();
                    await clearImageSession().catch(() => {});
                    // Out of space: keep fewer steps and try again at once.
                    const full =
                        error instanceof DOMException && error.name === 'QuotaExceededError';
                    if (full && saver.maxHistory > 0) {
                        saver.maxHistory = Math.floor(saver.maxHistory / 2);
                        saver.dirty = true;
                    }
                }
            } while (saver.dirty);
        } finally {
            saver.saving = false;
        }
    }, [starterSrc, storeSnapshot]);

    const scheduleSave = useCallback(() => {
        const saver = saverRef.current;
        if (!saver.ready) return;
        if (saver.timer !== null) window.clearTimeout(saver.timer);
        saver.timer = window.setTimeout(() => void save(), SAVE_DELAY_MS);
    }, [save]);

    useEffect(() => {
        latestRef.current = { imageSrc, past, future };
        if (imageSrc !== initialSrc || past.length > 0 || future.length > 0) {
            touchedRef.current = true;
        }
        scheduleSave();
    }, [imageSrc, past, future, initialSrc, scheduleSave]);

    // Write a pending change at once when the page is hidden or closed.
    useEffect(() => {
        const flush = () => {
            if (saverRef.current.timer !== null) void save();
        };
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') flush();
        };
        window.addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.removeEventListener('pagehide', flush);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [save]);

    useEffect(() => {
        let cancelled = false;
        const created: string[] = [];
        const finish = () => {
            if (cancelled) return;
            saverRef.current.ready = true;
            scheduleSave();
        };
        void (async () => {
            const session = await prefetchImageSession();
            if (cancelled) return;
            if (!session || touchedRef.current) {
                finish();
                return;
            }
            const toUrl = ({ entry }: RecoveredImageEntry) => {
                if (!entry) return starterSrc;
                const url = URL.createObjectURL(entry.blob);
                created.push(url);
                return url;
            };
            const current = session.current.entry!;
            const currentUrl = toUrl(session.current);
            const canvas = await loadImageCanvas(
                currentUrl,
                () => !cancelled,
                current.kind === 'import' ? current.blob : undefined
            ).catch(() => null);
            if (cancelled) {
                revokeAll(created);
                return;
            }
            if (!canvas) {
                console.warn('Discarding a recovered image that could not be decoded');
                revokeAll(created);
                await clearImageSession().catch(() => {});
                if (cancelled) return;
                if (!touchedRef.current) restore({ imageSrc: starterSrc, past: [], future: [] });
                finish();
                return;
            }
            if (touchedRef.current) {
                revokeAll(created);
                finish();
                return;
            }
            const pastUrls = session.past.map(toUrl);
            const futureUrls = session.future.map(toUrl);
            restore({ imageSrc: currentUrl, past: pastUrls, future: futureUrls });
            const stored = new Map<string, { id: string; size: number }>();
            const entries = [session.current, ...session.past, ...session.future];
            const urls = [currentUrl, ...pastUrls, ...futureUrls];
            entries.forEach(({ id, entry }, index) => {
                if (!entry) return;
                stored.set(urls[index], { id, size: entry.blob.size });
                if (entry.kind === 'import') adoptImportedFile(urls[index], entry.blob);
            });
            prepareImageCanvas(currentUrl, canvas);
            saverRef.current.stored = stored;
            finish();
        })();
        return () => {
            cancelled = true;
        };
        // Recovery runs once per mount; later renders only save.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
}
