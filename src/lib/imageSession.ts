/**
 * Recovery copy of the working image and its undo/redo history, so a crash,
 * reload, or dev hot reload does not lose unsaved edits.
 *
 * Each history image is stored once as an encoded Blob (imports keep their
 * original File, so they decode exactly as they did on import). A small
 * session record lists which snapshots form the current history. Every save
 * replaces the record and deletes snapshots it no longer lists in the same
 * transaction, so storage never holds images that left the undo stack.
 */
import {
    emptyStore,
    IMAGE_BLOB_STORE,
    IMAGE_SESSION_STORE,
    openKromacutDb,
    requestResult,
    transactionDone,
} from './kromacutDb.ts';
import {
    isChecksum,
    isPendingStep,
    readHistoryOp,
    readTextTouchUp,
    type StepDescriptor,
} from './historySteps.ts';
import type { ImportantArea } from './importantArea.ts';

export const IMAGE_SESSION_VERSION = 1;
const SESSION_KEY = 'current';
/** History id for the bundled starter image, whose URL changes between builds. */
export const STARTER_IMAGE_ID = 'starter';
/** Undo and redo steps kept per side; older steps are not recovered. */
export const MAX_RECOVERED_HISTORY = 30;
/**
 * Stored bytes across all steps. About 60 steps of a 736×1313 photo fit;
 * 4096-pixel images keep fewer, nearest steps first. The current image is
 * always kept, even when it alone is larger.
 */
export const MAX_RECOVERED_BYTES = 256 * 1024 * 1024;

export type ImageEntryKind = 'import' | 'edit';

export interface StoredImageEntry {
    kind: ImageEntryKind;
    blob: Blob;
    /** The important area over the image; missing when nothing is marked. */
    area?: ImportantArea;
}

/**
 * An opened project's undo or redo step that has not been rebuilt: how to make its image from the
 * step before it, and the checksum of that image.
 */
export interface StoredStepEntry {
    kind: 'step';
    step: StepDescriptor;
    checksum: string;
    area?: ImportantArea;
}

/** What an image session keeps of the project around the image; other storage has the rest. */
export interface RecoveredProject {
    name: string;
    /** The project had changes that no project file has. */
    unsaved: boolean;
    /** It came from a project file, so its settings are not the saved defaults. */
    opened: boolean;
    /** Its `ProjectState`; only the adjustments unless `opened`. */
    state: unknown;
}

export interface StoredImageSession {
    version: typeof IMAGE_SESSION_VERSION;
    current: string;
    past: string[];
    future: string[];
    savedAt: number;
    /** Missing in sessions of earlier versions, which ignore it. */
    project?: RecoveredProject;
}

export interface RecoveredImageEntry {
    id: string;
    /** Null for the starter image. */
    entry: StoredImageEntry | StoredStepEntry | null;
}

export interface RecoveredImageSession {
    current: { id: string; entry: StoredImageEntry };
    past: RecoveredImageEntry[];
    future: RecoveredImageEntry[];
    project?: RecoveredProject;
    /** The stored record as read, so a later discard can check it is unchanged. */
    record?: unknown;
}

export interface ImageHistorySnapshot {
    current: string;
    past: string[];
    future: string[];
}

/**
 * The part of the history worth recovering, or null when there is nothing to
 * recover: no image (the user cleared it) or the starter image. Redo pops from
 * the end of `future`, so both sides keep their entries nearest the current image. Undo steps that
 * have not been rebuilt also keep the image they are made from.
 */
export function planImageSessionSnapshot(
    imageSrc: string | null,
    past: readonly string[],
    future: readonly string[],
    starterSrc: string,
    maxHistory = MAX_RECOVERED_HISTORY
): ImageHistorySnapshot | null {
    if (!imageSrc || imageSrc === starterSrc) return null;
    if (maxHistory <= 0) return { current: imageSrc, past: [], future: [] };
    let start = Math.max(0, past.length - maxHistory);
    while (start > 0 && isPendingStep(past[start])) start--;
    return { current: imageSrc, past: past.slice(start), future: future.slice(-maxHistory) };
}

function isIdList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((id) => typeof id === 'string' && id.length > 0);
}

function parseRecoveredProject(value: unknown): RecoveredProject | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const { name, unsaved, opened, state } = value as Record<string, unknown>;
    if (typeof name !== 'string' || typeof unsaved !== 'boolean') return undefined;
    return { name, unsaved, opened: opened === true, state };
}

export function parseImageSessionRecord(value: unknown): StoredImageSession | null {
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    if (
        record.version !== IMAGE_SESSION_VERSION ||
        typeof record.current !== 'string' ||
        !record.current ||
        !isIdList(record.past) ||
        !isIdList(record.future)
    ) {
        return null;
    }
    const project = parseRecoveredProject(record.project);
    return {
        version: IMAGE_SESSION_VERSION,
        current: record.current,
        past: record.past,
        future: record.future,
        savedAt: typeof record.savedAt === 'number' ? record.savedAt : 0,
        ...(project ? { project } : {}),
    };
}

/**
 * How a snapshot is stored. Blobs stay on disk until read, but WebKit refuses
 * them in ephemeral sessions (Safari private windows, some embedded views), so
 * there the encoded bytes are stored instead.
 */
export type StoredImageRecord =
    | StoredImageEntry
    | {
          kind: ImageEntryKind;
          bytes: ArrayBuffer;
          type: string;
          name?: string;
          lastModified?: number;
          area?: ImportantArea;
      };

/** How a step that has not been rebuilt is stored: the few pixels it changed as bytes. */
type StoredStepRecord = Omit<StoredStepEntry, 'step'> & {
    step:
        | Extract<StepDescriptor, { kind: 'op' }>
        | (Omit<Extract<StepDescriptor, { kind: 'patch' }>, 'image'> & {
              bytes: ArrayBuffer;
              type: string;
          });
};

/** A stored area, unless its runs don't fit the image size it names. */
function parseStoredArea(value: unknown): ImportantArea | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const { width, height, runs } = value as Partial<ImportantArea>;
    if (!width || !height || !(runs instanceof Uint32Array) || !runs.length || runs.length % 2)
        return undefined;
    let end = -1;
    for (let i = 0; i < runs.length; i += 2) {
        if (runs[i] <= end || !runs[i + 1]) return undefined;
        end = runs[i] + runs[i + 1];
    }
    return end <= width * height ? { width, height, runs } : undefined;
}

export function parseStoredImageEntry(value: unknown): StoredImageEntry | null {
    if (!value || typeof value !== 'object' || typeof Blob === 'undefined') return null;
    const entry = value as Record<string, unknown>;
    if (entry.kind !== 'import' && entry.kind !== 'edit') return null;
    const storedArea = parseStoredArea(entry.area);
    const area = storedArea ? { area: storedArea } : {};
    if (entry.bytes instanceof ArrayBuffer && entry.bytes.byteLength > 0) {
        const type = typeof entry.type === 'string' ? entry.type : '';
        const blob =
            typeof entry.name === 'string'
                ? new File([entry.bytes], entry.name, {
                      type,
                      lastModified:
                          typeof entry.lastModified === 'number' ? entry.lastModified : undefined,
                  })
                : new Blob([entry.bytes], { type });
        return { kind: entry.kind, blob, ...area };
    }
    if (!(entry.blob instanceof Blob) || entry.blob.size === 0) return null;
    return { kind: entry.kind, blob: entry.blob, ...area };
}

function parseStoredStepEntry(value: unknown): StoredStepEntry | null {
    const entry = value as Partial<StoredStepRecord> | undefined;
    if (entry?.kind !== 'step' || !entry.step || !isChecksum(entry.checksum)) return null;
    const { step, checksum } = entry;
    const storedArea = parseStoredArea(entry.area);
    const area = storedArea ? { area: storedArea } : {};
    if (step.kind === 'op') {
        const op = readHistoryOp(step.op);
        return op && { kind: 'step', step: { kind: 'op', op }, checksum, ...area };
    }
    const { kind, x, y, bytes, type } = step;
    if (kind !== 'patch' || !(bytes instanceof ArrayBuffer) || !bytes.byteLength) return null;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    const text = readTextTouchUp(step.text);
    return {
        kind: 'step',
        step: {
            kind,
            x,
            y,
            image: new Blob([bytes], { type }),
            ...(text ? { text } : {}),
            ...(step.mark ? { mark: true } : {}),
        },
        checksum,
        ...area,
    };
}

const PROBE_KEY = '__blob-probe';
/**
 * WebKit keeps each Blob in a numbered file, and versions up to 4.5.0 left some of those behind, not
 * always under the next number. Each Blob of the probe takes one number and frees it again.
 */
const PROBE_BLOBS = 64;
let blobStorageProbe: Promise<boolean> | null = null;

/** Whether this database accepts Blob values; probed once with tiny Blobs. */
function canStoreBlobs(db: IDBDatabase): Promise<boolean> {
    if (!blobStorageProbe) {
        blobStorageProbe = new Promise<boolean>((resolve) => {
            try {
                const open = () =>
                    db.transaction(IMAGE_BLOB_STORE, 'readwrite').objectStore(IMAGE_BLOB_STORE);
                const store = open();
                const probe = store.put(
                    Array.from({ length: PROBE_BLOBS }, () => new Blob([new Uint8Array(1)])),
                    PROBE_KEY
                );
                probe.onerror = (event) => event.preventDefault();
                store.transaction.oncomplete = () => {
                    resolve(probe.error === null);
                    // Not in the same transaction as the put: WebKit (Safari, the macOS and Linux
                    // apps) then leaves the probe's file behind, and a later image that gets the
                    // same file name keeps that file instead of its own.
                    if (probe.error === null) open().delete(PROBE_KEY);
                };
                store.transaction.onerror = () => resolve(false);
                store.transaction.onabort = () => resolve(false);
            } catch {
                resolve(false);
            }
        });
    }
    return blobStorageProbe;
}

/** An image stored as its encoded bytes instead of a Blob. */
export function byteRecord({ kind, blob, area }: StoredImageEntry, bytes: ArrayBuffer) {
    const file = blob instanceof File ? blob : null;
    return {
        kind,
        bytes,
        type: blob.type,
        ...(file ? { name: file.name, lastModified: file.lastModified } : {}),
        ...(area ? { area } : {}),
    };
}

async function toStoredRecord(
    entry: StoredImageEntry | StoredStepEntry,
    asBytes: boolean
): Promise<StoredImageRecord | StoredStepRecord> {
    if (entry.kind === 'step') {
        const { step } = entry;
        if (step.kind === 'op') return { ...entry, step };
        const { image, ...patch } = step;
        return { ...entry, step: { ...patch, bytes: await image.arrayBuffer(), type: image.type } };
    }
    return asBytes ? byteRecord(entry, await entry.blob.arrayBuffer()) : entry;
}

/**
 * Resolves the record's ids to stored snapshots. A missing or unreadable
 * current image makes the whole record unusable; missing history steps are
 * dropped so the rest of the undo stack still works. So are steps that have not
 * been rebuilt and are made from a missing one.
 */
export function resolveImageSession(
    record: StoredImageSession,
    entries: ReadonlyMap<string, unknown>
): RecoveredImageSession | null {
    const resolve = (id: string): RecoveredImageEntry | null => {
        if (id === STARTER_IMAGE_ID) return { id, entry: null };
        const value = entries.get(id);
        const entry = parseStoredImageEntry(value) ?? parseStoredStepEntry(value);
        return entry ? { id, entry } : null;
    };
    const current = parseStoredImageEntry(entries.get(record.current));
    if (!current) return null;
    /** `ids` in the order the steps were made; `based` when an image comes before the first. */
    const list = (ids: string[], based: boolean) => {
        const kept: RecoveredImageEntry[] = [];
        for (const step of ids.map(resolve)) {
            if (step?.entry?.kind !== 'step') based = step !== null;
            if (step && based) kept.push(step);
        }
        return kept;
    };
    return {
        current: { id: record.current, entry: current },
        past: list(record.past, false),
        future: list([...record.future].reverse(), true).reverse(),
        ...(record.project ? { project: record.project } : {}),
    };
}

async function readStoredSession(): Promise<RecoveredImageSession | null> {
    const db = await openKromacutDb();
    if (!db) return null;
    const transaction = db.transaction([IMAGE_SESSION_STORE, IMAGE_BLOB_STORE], 'readonly');
    const done = transactionDone(transaction);
    // A failed request also fails the transaction; that rejection is reported once, below.
    done.catch(() => {});
    const rawRecord = await requestResult(
        transaction.objectStore(IMAGE_SESSION_STORE).get(SESSION_KEY)
    );
    if (rawRecord === undefined) {
        await done;
        // Snapshots stored by a save that never wrote its record (a crash). The
        // clean-up is not awaited, so it never holds up startup.
        void clearImageSessionIfRecordIs(undefined).catch(() => {});
        return null;
    }
    const record = parseImageSessionRecord(rawRecord);
    const entries = new Map<string, unknown>();
    if (record) {
        const blobs = transaction.objectStore(IMAGE_BLOB_STORE);
        const ids = [...new Set([record.current, ...record.past, ...record.future])].filter(
            (id) => id !== STARTER_IMAGE_ID
        );
        await Promise.all(
            ids.map(async (id) => entries.set(id, await requestResult(blobs.get(id))))
        );
    }
    await done;
    const session = record ? resolveImageSession(record, entries) : null;
    if (!session) {
        console.warn('Discarding an unreadable recovered image session');
        await clearImageSessionIfRecordIs(rawRecord);
        return null;
    }
    return { ...session, record: rawRecord };
}

let inUse: () => Iterable<string> = () => [];

/**
 * Registers which stored snapshots the open workspace still shows. Every clear
 * and prune keeps them: a Blob read from IndexedDB may depend on its record.
 */
export function setImageSnapshotsInUse(provider: () => Iterable<string>): void {
    inUse = provider;
}

let prefetched: Promise<RecoveredImageSession | null> | null = null;
let prefetchedHasSession: boolean | undefined;

/**
 * Reads the stored session once per page load. Startup calls this before the
 * app renders, so the first render already knows whether to wait for it.
 */
export function prefetchImageSession(): Promise<RecoveredImageSession | null> {
    if (!prefetched) {
        prefetched = readStoredSession().then(
            (session) => {
                prefetchedHasSession = session !== null;
                return session;
            },
            (error) => {
                console.warn('Recovered image session could not be read', error);
                prefetchedHasSession = false;
                return null;
            }
        );
    }
    return prefetched;
}

/** True or false once the prefetch finished; undefined while it is still running. */
export function hasPrefetchedImageSession(): boolean | undefined {
    return prefetchedHasSession;
}

/** Drops the startup copy once history owns the recovered snapshots. */
export function releasePrefetchedImageSession(): void {
    if (prefetched) prefetched = Promise.resolve(null);
}

/** True where snapshots are stored as bytes, which an ephemeral store keeps in memory. */
export async function imageSessionStoresBytes(): Promise<boolean> {
    const db = await openKromacutDb();
    return db !== null && !(await canStoreBlobs(db));
}

/** False when IndexedDB cannot be used, so the image is simply not kept. */
export async function canStoreImageSession(): Promise<boolean> {
    return (await openKromacutDb()) !== null;
}

/** Writes that have not finished. One that waits for its events never does once the page closes. */
const unfinished = new Set<IDBTransaction>();

/** Starts a write that `writeClosingImageSession` may cancel. */
function startWrite(db: IDBDatabase, stores: string | string[]) {
    const transaction = db.transaction(stores, 'readwrite');
    unfinished.add(transaction);
    const done = transactionDone(transaction).finally(() => unfinished.delete(transaction));
    return { transaction, done };
}

/** Stores one snapshot in its own transaction, so only one copy is in flight at a time. */
export async function storeImageEntry(
    id: string,
    entry: StoredImageEntry | StoredStepEntry
): Promise<void> {
    const db = await openKromacutDb();
    if (!db) throw new Error('IndexedDB is unavailable');
    const record = await toStoredRecord(entry, !(await canStoreBlobs(db)));
    const { transaction, done } = startWrite(db, IMAGE_BLOB_STORE);
    transaction.objectStore(IMAGE_BLOB_STORE).put(record, id);
    await done;
}

/**
 * Replaces the session record and deletes every snapshot it does not list,
 * in one transaction. If a listed snapshot is missing (another tab's save
 * pruned it), nothing changes and this rejects, so the caller stores it again.
 */
export class MissingImageSnapshotError extends Error {
    constructor() {
        super('A stored image snapshot was removed before the session could list it');
        this.name = 'MissingImageSnapshotError';
    }
}

export class SupersededImageSaveError extends Error {
    constructor() {
        super('Image history changed while its recovery copy was being saved');
        this.name = 'SupersededImageSaveError';
    }
}

const sessionRecord = (
    snapshot: ImageHistorySnapshot,
    project: RecoveredProject | undefined
): StoredImageSession => ({
    version: IMAGE_SESSION_VERSION,
    ...snapshot,
    savedAt: Date.now(),
    ...(project ? { project } : {}),
});

export async function writeImageSession(
    snapshot: ImageHistorySnapshot,
    stillCurrent: () => boolean = () => true,
    /** Read as the record is written, so it is never older than `updateStoredProject` calls. */
    project: () => RecoveredProject | undefined = () => undefined,
    /** Leaves a session that is stored by then alone. */
    onlyIfEmpty = false
): Promise<void> {
    const db = await openKromacutDb();
    if (!db) throw new Error('IndexedDB is unavailable');
    const pinned = await pinnedSnapshots(db);
    const referenced = new Set(
        [snapshot.current, ...snapshot.past, ...snapshot.future].filter(
            (id) => id !== STARTER_IMAGE_ID
        )
    );
    const { transaction, done } = startWrite(db, [IMAGE_SESSION_STORE, IMAGE_BLOB_STORE]);
    const blobs = transaction.objectStore(IMAGE_BLOB_STORE);
    let missing = false;
    let superseded = false;
    let taken = false;
    const existing = transaction.objectStore(IMAGE_SESSION_STORE).count(SESSION_KEY);
    const keysRequest = blobs.getAllKeys();
    keysRequest.onsuccess = () => {
        if (onlyIfEmpty && existing.result > 0) {
            taken = true;
            transaction.abort();
            return;
        }
        // Checked inside the transaction: a Remove image made while it waited wins.
        if (!stillCurrent()) {
            superseded = true;
            transaction.abort();
            return;
        }
        const keys = new Set(keysRequest.result);
        if ([...referenced].some((id) => !keys.has(id))) {
            missing = true;
            transaction.abort();
            return;
        }
        const kept = new Set([...referenced, ...pinned]);
        for (const key of keys) {
            if (typeof key !== 'string' || !kept.has(key)) blobs.delete(key);
        }
        transaction
            .objectStore(IMAGE_SESSION_STORE)
            .put(sessionRecord(snapshot, project()), SESSION_KEY);
    };
    try {
        await done;
    } catch (error) {
        if (taken) return;
        if (superseded) throw new SupersededImageSaveError();
        throw missing ? new MissingImageSnapshotError() : error;
    }
}

/**
 * Changes only the project of the stored session, and only while its image is `current` and all its
 * steps are `known`: the session of another tab must stay.
 */
export async function updateStoredProject(
    current: string,
    known: ReadonlySet<string>,
    project: RecoveredProject
): Promise<void> {
    const db = await openKromacutDb();
    if (!db) return;
    const { transaction, done } = startWrite(db, IMAGE_SESSION_STORE);
    const store = transaction.objectStore(IMAGE_SESSION_STORE);
    const request = store.get(SESSION_KEY);
    request.onsuccess = () => {
        const record = parseImageSessionRecord(request.result);
        if (
            record?.current === current &&
            [...record.past, ...record.future].every(
                (id) => id === STARTER_IMAGE_ID || known.has(id)
            )
        ) {
            store.put({ ...request.result, project }, SESSION_KEY);
        }
    };
    await done;
}

/**
 * The largest image `writeClosingImageSession` can store. Chromium never finishes a write with a
 * Blob, or with a value over 1 MB, which it turns into one, once the page is closing.
 */
export const MAX_CLOSING_IMAGE_BYTES = 1_000_000;

/**
 * Stores the session as the page closes, with its new snapshots in `entries`. A closing page gets
 * no more IndexedDB events, so all of it goes into one transaction that is committed at once. A save
 * still under way would hold that up and be lost with it, so it is canceled first. Snapshots the
 * record no longer lists stay until the next save.
 */
export async function writeClosingImageSession(
    snapshot: ImageHistorySnapshot,
    entries: ReadonlyMap<string, StoredImageRecord>,
    project?: RecoveredProject
): Promise<void> {
    const db = await openKromacutDb();
    if (!db || !(await canStoreBlobs(db))) return;
    for (const write of unfinished) {
        try {
            write.abort();
        } catch {
            // It has just finished.
        }
    }
    const transaction = db.transaction([IMAGE_SESSION_STORE, IMAGE_BLOB_STORE], 'readwrite');
    const done = transactionDone(transaction);
    const blobs = transaction.objectStore(IMAGE_BLOB_STORE);
    for (const [id, entry] of entries) blobs.put(entry, id);
    transaction.objectStore(IMAGE_SESSION_STORE).put(sessionRecord(snapshot, project), SESSION_KEY);
    transaction.commit?.();
    await done;
}

/**
 * Trims a plan to the steps `tryKeep` accepts, in `historyStepsByPriority`
 * order. The current image is always offered with `force`. Returns the plan
 * that was kept.
 */
export async function keepHistoryWithinBudget(
    plan: ImageHistorySnapshot,
    tryKeep: (src: string, force: boolean) => Promise<boolean>
): Promise<ImageHistorySnapshot> {
    await tryKeep(plan.current, true);
    const length = { past: 0, future: 0 };
    const closed = { past: false, future: false };
    for (const step of historyStepsByPriority(plan)) {
        if (closed[step.side]) continue;
        if (await tryKeep(step.src, false)) length[step.side]++;
        else closed[step.side] = true;
    }
    return {
        current: plan.current,
        past: plan.past.slice(plan.past.length - length.past),
        future: plan.future.slice(plan.future.length - length.future),
    };
}

/**
 * The order history steps are kept in when space runs short: the current
 * image, then alternately the nearest undo and redo steps. Each side is a
 * stack, so once a step is left out, every step beyond it is left out too.
 */
export function historyStepsByPriority(
    snapshot: ImageHistorySnapshot
): { side: 'past' | 'future'; src: string }[] {
    const order: { side: 'past' | 'future'; src: string }[] = [];
    const past = [...snapshot.past].reverse();
    const future = [...snapshot.future].reverse();
    for (let i = 0; i < Math.max(past.length, future.length); i++) {
        if (i < past.length) order.push({ side: 'past', src: past[i] });
        if (i < future.length) order.push({ side: 'future', src: future[i] });
    }
    return order;
}

/**
 * Forgets the stored session and every stored snapshot except those still
 * shown in history (see `setImageSnapshotsInUse`).
 */
export async function clearImageSession(): Promise<void> {
    await clearWhere(() => true);
}

/**
 * Clears only if the record is still the one this tab saw (undefined: none),
 * so startup cleanup cannot delete a record another tab has just written.
 */
async function clearImageSessionIfRecordIs(expected: unknown): Promise<void> {
    const seen = JSON.stringify(expected ?? null);
    await clearWhere((record) => JSON.stringify(record ?? null) === seen);
}

/** Discards a recovered session that turned out unusable, unless another tab replaced it. */
export async function discardRecoveredImageSession(session: RecoveredImageSession): Promise<void> {
    await clearImageSessionIfRecordIs(session.record);
}

/**
 * Frees space for a profile save: deletes every snapshot the open workspace
 * does not use, and the record only if that left it pointing at a deleted
 * one. When everything is in use, nothing changes, so recovery is not lost
 * for no gain.
 */
export async function relieveImageStorage(): Promise<void> {
    const db = await openKromacutDb();
    if (!db) return;
    const pinned = new Set(await pinnedSnapshots(db));
    const transaction = db.transaction([IMAGE_SESSION_STORE, IMAGE_BLOB_STORE], 'readwrite');
    const done = transactionDone(transaction);
    const sessions = transaction.objectStore(IMAGE_SESSION_STORE);
    const blobs = transaction.objectStore(IMAGE_BLOB_STORE);
    const keys = blobs.getAllKeys();
    keys.onsuccess = () => {
        const deleted = new Set<string>();
        for (const key of keys.result) {
            if (typeof key === 'string' && pinned.has(key)) continue;
            blobs.delete(key);
            deleted.add(String(key));
        }
        if (deleted.size === 0) return;
        const current = sessions.get(SESSION_KEY);
        current.onsuccess = () => {
            const record = parseImageSessionRecord(current.result);
            const ids = record ? [record.current, ...record.past, ...record.future] : [];
            if (!record || ids.some((id) => deleted.has(id))) sessions.delete(SESSION_KEY);
        };
    };
    await done;
}

/**
 * Snapshots whose stored records must outlive a clear: those the open
 * workspace still shows, read from IndexedDB. Byte-stored snapshots were
 * copied into memory when read, so they need nothing kept.
 */
async function pinnedSnapshots(db: IDBDatabase): Promise<string[]> {
    if (!(await canStoreBlobs(db))) return [];
    return [...inUse()];
}

async function clearWhere(shouldClear: (record: unknown) => boolean): Promise<void> {
    const db = await openKromacutDb();
    if (!db) return;
    const kept = new Set(await pinnedSnapshots(db));
    const transaction = db.transaction([IMAGE_SESSION_STORE, IMAGE_BLOB_STORE], 'readwrite');
    const done = transactionDone(transaction);
    const sessions = transaction.objectStore(IMAGE_SESSION_STORE);
    const blobs = transaction.objectStore(IMAGE_BLOB_STORE);
    const current = sessions.get(SESSION_KEY);
    current.onsuccess = () => {
        if (!shouldClear(current.result)) return;
        sessions.clear();
        if (kept.size === 0) {
            emptyStore(blobs);
            return;
        }
        // Without a record these are never restored; they go with the next save.
        const keys = blobs.getAllKeys();
        keys.onsuccess = () => {
            for (const key of keys.result) {
                if (typeof key !== 'string' || !kept.has(key)) blobs.delete(key);
            }
        };
    };
    await done;
}
