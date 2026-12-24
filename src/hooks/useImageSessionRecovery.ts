import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
    createHistoryImageUrl,
    historyImageBlob,
    pruneHistoryImageBlobs,
    revokeHistoryImageUrl,
} from '../lib/historyImageBlobs';
import {
    createPendingStep,
    importantAreaOf,
    isPendingStep,
    pendingStep,
    pruneHistorySteps,
    recordImportantArea,
} from '../lib/historySteps';
import { loadImageCanvas } from '../lib/imageCanvas';
import { isQuotaExceeded } from '../lib/kromacutDb';
import {
    byteRecord,
    canStoreImageSession,
    clearImageSession,
    discardRecoveredImageSession,
    hasPrefetchedImageSession,
    imageSessionStoresBytes,
    keepHistoryWithinBudget,
    MissingImageSnapshotError,
    MAX_CLOSING_IMAGE_BYTES,
    MAX_RECOVERED_BYTES,
    MAX_RECOVERED_HISTORY,
    planImageSessionSnapshot,
    prefetchImageSession,
    releasePrefetchedImageSession,
    setImageSnapshotsInUse,
    STARTER_IMAGE_ID,
    SupersededImageSaveError,
    storeImageEntry,
    updateStoredProject,
    writeClosingImageSession,
    writeImageSession,
    type ImageHistorySnapshot,
    type RecoveredImageEntry,
    type RecoveredProject,
    type StoredImageEntry,
    type StoredImageRecord,
} from '../lib/imageSession';
import type { useImageCanvas } from './useImageCanvas';
import type { useImageHistory } from './useImageHistory';
import { randomUuid } from '../lib/uuid';
import { delay } from '../lib/yield';

// Short, because an edit that is not stored yet is lost with the page. Edits made while a save runs
// share the next one.
const SAVE_DELAY_MS = 50;

/** All tabs share one stored session; a tab that clears it says so here. */
const CLEARED_CHANNEL = 'kromacut.imageSession.cleared';

/** A recovered image and how it was stored, for the project around it. */
export interface RecoveredWorkspace {
    /** Missing in sessions of earlier versions. */
    project?: RecoveredProject;
    imageSrc: string;
    past: number;
    future: number;
    /** The image is an edited one, not a file as it was imported. */
    edited: boolean;
}

/** The project around the image, stored and brought back with it. */
export interface RecoverableProject {
    capture: () => RecoveredProject;
    /** Runs in the same update that brings the image back. */
    restore: (recovered: RecoveredWorkspace) => void;
}

interface Params {
    imageSrc: string | null;
    past: readonly string[];
    future: readonly string[];
    /** A removed image and its steps: never stored, but still in memory to come back. */
    removed: readonly string[];
    /** The bundled sample image, which is never stored. */
    starterSrc: string;
    /** The image history started with. */
    initialSrc: string | null;
    restore: ReturnType<typeof useImageHistory>['restore'];
    prepareImageCanvas: ReturnType<typeof useImageCanvas>['prepareImageCanvas'];
    adoptImportedFile: ReturnType<typeof useImageCanvas>['adoptImportedFile'];
    importedFileFor: ReturnType<typeof useImageCanvas>['importedFileFor'];
    /** True while a file the user picked is still being checked. */
    importPending: () => boolean;
    /** True once a picked file has been committed to history (before it renders). */
    importCommitted: () => boolean;
    /** Read when a save or the recovery runs. */
    project: RefObject<RecoverableProject | null>;
}

// A picked file is usually checked within a frame or two.
const IMPORT_POLL_MS = 50;

/** Whether a Blob from IndexedDB still has all its bytes. */
const isReadable = (blob: Blob) =>
    blob.arrayBuffer().then(
        ({ byteLength }) => byteLength === blob.size,
        () => false
    );

/** A copy that does not depend on the stored one. */
async function inMemory(blob: Blob): Promise<Blob> {
    const bytes = [await blob.arrayBuffer()];
    return blob instanceof File
        ? new File(bytes, blob.name, { type: blob.type, lastModified: blob.lastModified })
        : new Blob(bytes, { type: blob.type });
}

function revokeAll(urls: readonly string[]) {
    for (const url of urls) revokeHistoryImageUrl(url);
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
    removed,
    starterSrc,
    initialSrc,
    restore,
    prepareImageCanvas,
    adoptImportedFile,
    importedFileFor,
    importPending,
    importCommitted,
    project,
}: Params) {
    const latestRef = useRef({ imageSrc, past, future });
    const removedRef = useRef(removed);
    // Any image change before recovery finishes is the user's choice, and it wins.
    const touchedRef = useRef(false);
    const userActed = useCallback(() => touchedRef.current || importCommitted(), [importCommitted]);
    // Pending until the stored-session read answers, even if startup stopped waiting for it,
    // so the start screen never shows over an image that is about to be restored.
    const [recovering, setRecovering] = useState(() => hasPrefetchedImageSession() !== false);
    // Recovered snapshots still in history, by URL. Their stored records are
    // kept while history uses them: a Blob read from IndexedDB may depend on it.
    const saverRef = useRef({
        ready: false,
        saving: false,
        dirty: false,
        timer: null as number | null,
        // Snapshots already stored, by history URL: their id and encoded size.
        stored: new Map<string, { id: string; size: number }>(),
        /** The bytes of small images that wait for a save: a closing page cannot store Blobs. */
        bytes: new Map<string, ArrayBuffer>(),
        // Halved after each full-storage error, so later saves do not churn.
        maxHistory: MAX_RECOVERED_HISTORY,
        recovered: new Map<string, string>(),
        // The history recovery put in place; it is already stored, so it is not saved again.
        restoredState: null as {
            imageSrc: string | null;
            past: readonly string[];
            future: readonly string[];
        } | null,
        /** The next save only fills a session another tab cleared; a newer one stays. */
        refilling: false,
        /** The page is going away, so an error says nothing about the stored copy. */
        closing: false,
        /** The project last seen, as JSON. */
        project: null as string | null,
    });
    const channelRef = useRef<BroadcastChannel | null>(null);

    /** Recovered snapshot ids that history still uses, beyond those a save lists. */
    const recoveredInUse = useCallback(() => {
        const { imageSrc, past, future } = latestRef.current;
        const inHistory = new Set([imageSrc, ...past, ...future, ...removedRef.current]);
        const ids: string[] = [];
        for (const [url, id] of saverRef.current.recovered) {
            if (inHistory.has(url)) ids.push(id);
            else saverRef.current.recovered.delete(url);
        }
        return ids;
    }, []);

    /**
     * Stores the plan's snapshots that fit the byte budget, then its record. While the page is
     * closing it waits for nothing but what is in memory, and stores everything in one go.
     */
    const storeSnapshot = useCallback(
        async (plan: ImageHistorySnapshot, closing = false) => {
            const saver = saverRef.current;
            const kept = new Map<string, { id: string; size: number }>();
            let bytes = 0;
            const unstored = new Map<string, StoredImageRecord>();
            // Uses the Blob each history URL already holds, one at a time, so
            // storing adds no copy in memory.
            const store = async (src: string, force: boolean) => {
                // The same image can appear twice; it is stored and counted once.
                if (src === starterSrc || kept.has(src)) return true;
                const known = saver.stored.get(src);
                // Another tab may have deleted the current image, which there is no time to check.
                if (known && !(closing && force)) {
                    if (!force && bytes + known.size > MAX_RECOVERED_BYTES) return false;
                    bytes += known.size;
                    kept.set(src, known);
                    return true;
                }
                const id = randomUuid();
                const area = importantAreaOf(src);
                if (isPendingStep(src)) {
                    // An opened project's step that has not been rebuilt has no pixels yet. The
                    // steps beyond a missing one are not recovered either.
                    const waiting = pendingStep(src);
                    if (!waiting || closing) return false;
                    const { step } = waiting;
                    const size = step.kind === 'patch' ? step.image.size : 0;
                    if (bytes + size > MAX_RECOVERED_BYTES) return false;
                    await storeImageEntry(id, { kind: 'step', ...waiting, ...(area && { area }) });
                    saver.stored.set(src, { id, size });
                    kept.set(src, { id, size });
                    bytes += size;
                    return true;
                }
                const file = importedFileFor(src);
                // Reading the URL back is only a fallback for images from elsewhere.
                const held = file ?? historyImageBlob(src);
                if (closing && !held) return false;
                const blob = held ?? (await (await fetch(src)).blob());
                // Another tab that deleted a recovered step deleted its file in WebKit, and a newer
                // image can have the same file name by now.
                if (!force && saver.recovered.has(src) && (closing || !(await isReadable(blob)))) {
                    return false;
                }
                if (!force && bytes + blob.size > MAX_RECOVERED_BYTES) return false;
                const record: StoredImageEntry = {
                    kind: file ? 'import' : 'edit',
                    blob,
                    ...(area ? { area } : {}),
                };
                const entry = { id, size: blob.size };
                if (closing) {
                    const read = saver.bytes.get(src);
                    unstored.set(id, read ? byteRecord(record, read) : record);
                } else {
                    await storeImageEntry(id, record);
                    saver.stored.set(src, entry);
                }
                kept.set(src, entry);
                bytes += blob.size;
                return true;
            };
            const planned = latestRef.current;
            const keptPlan = await keepHistoryWithinBudget(plan, store);
            // History moved on (Remove image, say): its own save must win, so a
            // crash now cannot bring back this one.
            const stillCurrent = () => latestRef.current === planned;
            if (!stillCurrent()) throw new SupersededImageSaveError();
            const idOf = (src: string) =>
                src === starterSrc ? STARTER_IMAGE_ID : kept.get(src)!.id;
            const captured = () => project.current?.capture();
            const snapshot = {
                current: idOf(keptPlan.current),
                past: keptPlan.past.map(idOf),
                future: keptPlan.future.map(idOf),
            };
            if (closing) {
                await writeClosingImageSession(snapshot, unstored, captured());
                return;
            }
            await writeImageSession(snapshot, stillCurrent, captured, saver.refilling);
            // The write deleted every snapshot it did not list.
            saver.stored = kept;
            for (const src of kept.keys()) saver.bytes.delete(src);
        },
        [importedFileFor, project, starterSrc]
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
            // Byte-stored snapshots live in memory (ephemeral sessions), so keep only
            // the current image there.
            if (await imageSessionStoresBytes()) saver.maxHistory = 0;
            let retried = false;
            let retriedFull = false;
            do {
                saver.dirty = false;
                const planned = latestRef.current;
                const { imageSrc, past, future } = planned;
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
                        channelRef.current?.postMessage(null);
                        continue;
                    }
                    await storeSnapshot(plan);
                } catch (error) {
                    // Once history has moved on, any failure (such as reading a
                    // redo image a new edit just released) belongs to an outdated
                    // plan: save the current history at once instead of clearing.
                    if (
                        error instanceof SupersededImageSaveError ||
                        latestRef.current !== planned
                    ) {
                        saver.dirty = true;
                        continue;
                    }
                    if (error instanceof MissingImageSnapshotError && !retried) {
                        // Another tab's save pruned a snapshot; store it again.
                        retried = true;
                        saver.stored = new Map();
                        saver.dirty = true;
                        continue;
                    }
                    // Another tab's session may be stored by now, which a refill must leave.
                    if (saver.closing || saver.refilling) return;
                    // A stale copy must not come back as the current image.
                    console.warn('Image recovery copy could not be saved', error);
                    saver.stored = new Map();
                    await clearImageSession().catch(() => {});
                    // Out of space: keep fewer steps and try again at once.
                    if (isQuotaExceeded(error) && saver.maxHistory > 0) {
                        saver.maxHistory = Math.floor(saver.maxHistory / 2);
                        saver.dirty = true;
                    } else if (isQuotaExceeded(error) && !retriedFull) {
                        // The clear above freed this tab's copies; try the current image once more.
                        retriedFull = true;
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
        saver.refilling = false;
        // Known before the page can close, so a closing page has nothing to wait for.
        void imageSessionStoresBytes();
        if (saver.timer !== null) window.clearTimeout(saver.timer);
        const restored = saver.restoredState;
        const latest = latestRef.current;
        if (
            restored &&
            restored.imageSrc === latest.imageSrc &&
            restored.past === latest.past &&
            restored.future === latest.future
        ) {
            // Rewriting the record just restored could undo another tab's Remove image.
            saver.timer = null;
            return;
        }
        // From here on the stored record is no longer the restored one, even if history returns
        // to it: Remove image deletes the record, and its Undo needs a new one.
        saver.restoredState = null;
        // A removed image must not survive a crash in the next moments.
        const { imageSrc } = latestRef.current;
        if (!imageSrc || imageSrc === starterSrc) {
            saver.timer = null;
            saver.bytes.clear();
            void save();
            return;
        }
        saver.timer = window.setTimeout(() => void save(), SAVE_DELAY_MS);
        const plan = planImageSessionSnapshot(
            imageSrc,
            latest.past,
            latest.future,
            starterSrc,
            saver.maxHistory
        );
        // The current image is stored again as the page closes; the steps only once.
        const steps = plan ? [...plan.past, ...plan.future] : [];
        const unstored = new Set([imageSrc, ...steps.filter((src) => !saver.stored.has(src))]);
        for (const src of saver.bytes.keys()) if (!unstored.has(src)) saver.bytes.delete(src);
        for (const src of unstored) {
            const blob = importedFileFor(src) ?? historyImageBlob(src);
            if (!blob || blob.size > MAX_CLOSING_IMAGE_BYTES || saver.bytes.has(src)) continue;
            void blob.arrayBuffer().then(
                (bytes) =>
                    saver.timer !== null || saver.saving ? saver.bytes.set(src, bytes) : null,
                () => {}
            );
        }
    }, [importedFileFor, save, starterSrc]);

    /** Call when what `project` captures may have changed. */
    const projectChanged = useCallback(() => {
        const saver = saverRef.current;
        const { imageSrc } = latestRef.current;
        if (!saver.ready || !imageSrc || imageSrc === starterSrc) return;
        const captured = project.current?.capture();
        const json = JSON.stringify(captured);
        // Bringing the project back changes it too, which is nothing new to store.
        if (saver.restoredState) saver.project ??= json;
        if (!captured || saver.project === json) return;
        saver.project = json;
        saver.restoredState = null;
        // An image that is not stored yet takes the project along when it is.
        const current = saver.stored.get(imageSrc);
        if (current) {
            const known = new Set([...saver.stored.values()].map(({ id }) => id));
            updateStoredProject(current.id, known, captured).catch((error: unknown) =>
                console.warn('The project could not be kept for recovery', error)
            );
        }
    }, [project, starterSrc]);

    // Another tab's Remove image or new project cleared the session they share. The work in this
    // tab must still survive a crash, unless this tab only brought back what the other one removed.
    useEffect(() => {
        if (typeof BroadcastChannel === 'undefined') return;
        const channel = new BroadcastChannel(CLEARED_CHANNEL);
        channelRef.current = channel;
        channel.onmessage = () => {
            const saver = saverRef.current;
            const { imageSrc } = latestRef.current;
            if (!saver.ready || saver.restoredState || !imageSrc || imageSrc === starterSrc) return;
            // A save already under way only needs repeating if the clearing deleted it, and by then
            // the other tab may have stored newer work.
            const editPending = !saver.refilling && saver.timer !== null;
            saver.stored = new Map();
            scheduleSave();
            saver.refilling = !editPending;
        };
        return () => {
            channelRef.current = null;
            channel.close();
        };
    }, [scheduleSave, starterSrc]);

    useEffect(() => {
        removedRef.current = removed;
        const inHistory = new Set([...past, ...future, ...removed]);
        if (imageSrc) inHistory.add(imageSrc);
        pruneHistoryImageBlobs(inHistory);
        pruneHistorySteps(inHistory);
        latestRef.current = { imageSrc, past, future };
        if (imageSrc !== initialSrc || past.length > 0 || future.length > 0) {
            touchedRef.current = true;
            // The user's image wins, so save it even if recovery is still reading.
            saverRef.current.ready = true;
        }
        scheduleSave();
    }, [imageSrc, past, future, removed, initialSrc, scheduleSave]);

    useEffect(() => {
        setImageSnapshotsInUse(recoveredInUse);
        return () => setImageSnapshotsInUse(() => []);
    }, [recoveredInUse]);

    // Write a pending change at once when the page is hidden or closed.
    useEffect(() => {
        const flush = () => {
            if (saverRef.current.timer !== null) void save();
        };
        let interrupted = false;
        const onPageHide = () => {
            const saver = saverRef.current;
            saver.closing = true;
            if (saver.refilling || (saver.timer === null && !saver.saving)) return;
            const { imageSrc, past, future } = latestRef.current;
            const plan = planImageSessionSnapshot(
                imageSrc,
                past,
                future,
                starterSrc,
                saver.maxHistory
            );
            // This cancels the usual save, which starts again if the page comes back.
            interrupted = true;
            if (plan) void storeSnapshot(plan, true).catch(() => {});
            else flush();
        };
        const onPageShow = () => {
            saverRef.current.closing = false;
            if (interrupted) scheduleSave();
            interrupted = false;
        };
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') flush();
        };
        window.addEventListener('pagehide', onPageHide);
        window.addEventListener('pageshow', onPageShow);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.removeEventListener('pagehide', onPageHide);
            window.removeEventListener('pageshow', onPageShow);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [save, scheduleSave, starterSrc, storeSnapshot]);

    useEffect(() => {
        let cancelled = false;
        const created: string[] = [];
        const finish = () => {
            if (cancelled) return;
            saverRef.current.ready = true;
            setRecovering(false);
            // Only the user's own change is saved; recovery itself leaves the store alone.
            if (touchedRef.current) scheduleSave();
        };
        // Wait while a picked file is checked: if it is refused, recovery goes on.
        const importSettled = async () => {
            while (!cancelled && importPending() && !importCommitted()) {
                await delay(IMPORT_POLL_MS);
            }
        };
        void (async () => {
            const session = await prefetchImageSession();
            if (cancelled) return;
            // History owns the snapshots from here; the startup copy can go.
            releasePrefetchedImageSession();
            await importSettled();
            if (cancelled) return;
            if (!session || userActed()) {
                finish();
                return;
            }
            const toUrl = ({ entry }: RecoveredImageEntry) => {
                if (!entry) return starterSrc;
                if (entry.kind === 'step') {
                    const id = createPendingStep(entry.step, entry.checksum);
                    recordImportantArea(id, entry.area ?? null);
                    return id;
                }
                const url = createHistoryImageUrl(entry.blob);
                recordImportantArea(url, entry.area ?? null);
                created.push(url);
                return url;
            };
            const current = session.current.entry;
            // Another tab can delete the stored copy; this one must then store it again.
            current.blob = await inMemory(current.blob).catch(() => current.blob);
            const currentUrl = toUrl(session.current);
            const canvas = await loadImageCanvas(
                currentUrl,
                () => !cancelled && !userActed(),
                current.kind === 'import' ? current.blob : undefined
            ).catch(() => null);
            await importSettled();
            if (cancelled) {
                revokeAll(created);
                return;
            }
            if (userActed()) {
                revokeAll(created);
                finish();
                return;
            }
            if (!canvas) {
                console.warn('Discarding a recovered image that could not be decoded');
                revokeAll(created);
                await discardRecoveredImageSession(session).catch(() => {});
                if (cancelled) return;
                // History is still empty, so the start screen shows.
                finish();
                return;
            }
            const pastUrls = session.past.map(toUrl);
            const futureUrls = session.future.map(toUrl);
            saverRef.current.restoredState = {
                imageSrc: currentUrl,
                past: pastUrls,
                future: futureUrls,
            };
            restore({ imageSrc: currentUrl, past: pastUrls, future: futureUrls });
            const stored = new Map<string, { id: string; size: number }>();
            const entries = [session.current, ...session.past, ...session.future];
            const urls = [currentUrl, ...pastUrls, ...futureUrls];
            entries.forEach(({ id, entry }, index) => {
                if (!entry) return;
                if (entry.kind === 'step') {
                    const size = entry.step.kind === 'patch' ? entry.step.image.size : 0;
                    stored.set(urls[index], { id, size });
                    return;
                }
                stored.set(urls[index], { id, size: entry.blob.size });
                // The current image is in memory and does not depend on its record.
                if (entry !== current) saverRef.current.recovered.set(urls[index], id);
                if (entry.kind === 'import') adoptImportedFile(urls[index], entry.blob);
            });
            prepareImageCanvas(currentUrl, canvas);
            try {
                project.current?.restore({
                    project: session.project,
                    imageSrc: currentUrl,
                    past: pastUrls.length,
                    future: futureUrls.length,
                    edited: current.kind === 'edit',
                });
            } catch (error) {
                console.warn('The project around the image could not be restored', error);
            }
            saverRef.current.stored = stored;
            finish();
        })();
        return () => {
            cancelled = true;
        };
        // Recovery runs once per mount; later renders only save.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return { recovering, projectChanged };
}
