import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { BuildSettings, FillerSummary, ThreeDControlsStateShape } from '../types';
import { requestBuiltPicture } from '../lib/builtPictureClient';
import { withLibrarySlicerSettings, type LibraryFilament } from '../lib/filamentLibrary';
import { knownChecksum, pixelChecksum, rememberChecksum } from '../lib/historySteps';
import {
    builtPlanFingerprint,
    differentBuildSettings,
    downloadSettings,
    followLibraryEdits,
    followLibraryEditsInResult,
    isKeptBuild,
    keptPictureSize,
    keptResultStats,
    MAX_KEPT_RESULTS,
    needsRebuild,
    printsSame,
    type KeptResult,
    type RestorePoint,
    type RestoreRequest,
    withNewEntries,
} from '../lib/keptResults';
import type { ModelBuildSettings } from '../lib/modelBuild';
import {
    lastFilamentLibrary,
    loadFilamentLibrary,
    subscribeToFilamentLibrary,
} from '../lib/profileManager';
import { effectiveFilamentSwaps } from '../lib/swapPauses';
import { canvasToPngBlob, pixelsToCanvas, readCanvasPixels } from './canvasTools';

/** A finished Auto-paint build, as it is compared with the kept ones. */
export type CurrentResult =
    | { status: 'none' }
    | { status: 'pending' }
    | { status: 'failed' }
    | { status: 'ready'; result: KeptResult };

interface Params {
    imageSrc: string | null;
    imageCanvas: HTMLCanvasElement | null;
    /** The settings in the panel. */
    settings: BuildSettings;
    builtState: ThreeDControlsStateShape | null;
    /** Changes with every build. */
    buildId: number;
    builtSettings: ModelBuildSettings;
    /** The built model's height, or null while no finished model is on screen. */
    modelHeightMm: number | null;
    fillerSummary: FillerSummary | null;
    /** The comparison is open, so the current result's picture is needed. */
    comparing: boolean;
}

/** What putting a result back did, for its Undo note. */
interface RestoreNote {
    request: RestoreRequest;
    /** The kept result it puts back. */
    result: KeptResult;
    /** The settings it replaced. */
    before: RestorePoint | null;
    /**
     * The build on screen when it started; one with other settings ends the note. Canceling the
     * rebuild brings it back, and leaves the note.
     */
    replaced: ThreeDControlsStateShape | null;
}

interface Capture {
    controller: AbortController;
    /** Keep waits for it, so a newer build must not stop it. */
    claimed: boolean;
    result: Promise<KeptResult>;
}

const release = (canvas: HTMLCanvasElement) => {
    canvas.width = canvas.height = 1;
};

/** The picture a kept result stores: no larger than the size it is compared at. */
async function smallPicture(data: Uint8ClampedArray, width: number, height: number) {
    const full = pixelsToCanvas(data.buffer as ArrayBuffer, width, height);
    const size = keptPictureSize(width, height);
    let small = full;
    try {
        if (size.width !== width || size.height !== height) {
            small = document.createElement('canvas');
            small.width = size.width;
            small.height = size.height;
            const context = small.getContext('2d');
            if (!context) throw new Error('Canvas 2D context unavailable');
            context.imageSmoothingQuality = 'high';
            context.drawImage(full, 0, 0, size.width, size.height);
        }
        const png = await canvasToPngBlob(small);
        if (!png) throw new Error('Could not encode the predicted picture');
        return { png, ...size };
    } finally {
        release(full);
        if (small !== full) release(small);
    }
}

/** Checksum of the 2D image, read once per image. */
async function imageChecksumOf(src: string, canvas: HTMLCanvasElement, data?: Uint8ClampedArray) {
    const known = knownChecksum(src);
    if (known) return known;
    const { width, height } = canvas;
    const checksum = await pixelChecksum({ data: data ?? readCanvasPixels(canvas), width, height });
    rememberChecksum(src, checksum);
    return checksum;
}

let nextId = 1;

async function captureResult(
    params: Params & {
        imageSrc: string;
        imageCanvas: HTMLCanvasElement;
        builtState: ThreeDControlsStateShape;
        modelHeightMm: number;
    },
    signal: AbortSignal
): Promise<KeptResult> {
    const { imageSrc, imageCanvas, builtState, builtSettings, modelHeightMm } = params;
    const { requestedSettings, requestedProfileId } = builtState;
    if (!requestedSettings) throw new Error('Not an Auto-paint build');
    const { width, height } = imageCanvas;
    const reference = { data: readCanvasPixels(imageCanvas), width, height };
    const printable = builtState.printableFeaturePixels;
    // The pixels the 3D view builds from.
    const image =
        printable?.width === width && printable.height === height
            ? { data: printable.data, width, height }
            : reference;
    const imageChecksum = await imageChecksumOf(imageSrc, imageCanvas, reference.data);
    signal.throwIfAborted();
    const { picture, summary } = await requestBuiltPicture(
        { image, settings: builtSettings, reference },
        { signal }
    );
    return {
        id: `result-${nextId++}`,
        settings: requestedSettings,
        profileId: requestedProfileId ?? null,
        imageChecksum,
        ...(builtState.autoPaintResult?.importantArea && { marked: true }),
        planFingerprint: builtPlanFingerprint(builtState),
        picture: await smallPicture(picture.data, width, height),
        stats: keptResultStats(builtState, summary, modelHeightMm, params.fillerSummary),
    };
}

/**
 * The builds the user keeps to compare, the current build beside them, and putting a kept one
 * back. Only settings, numbers and a small picture are held; the 3D panel builds the model again.
 */
export function useKeptResults(params: Params) {
    const { imageSrc, imageCanvas, settings, builtState, buildId, modelHeightMm, comparing } =
        params;
    const [kept, setKept] = useState<KeptResult[]>([]);
    /** The kept results of a removed image, for Undo. */
    const [removed, setRemoved] = useState<KeptResult[] | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [keeping, setKeeping] = useState(false);
    const [keepFailed, setKeepFailed] = useState(false);
    const [current, setCurrent] = useState<{
        buildId: number;
        result: KeptResult | 'failed';
    } | null>(null);
    const [restore, setRestore] = useState<RestoreNote | null>(null);
    const [restoreRequest, setRestoreRequest] = useState<RestoreRequest | null>(null);
    const latest = useRef(params);
    latest.current = params;
    const captureRef = useRef<Capture | null>(null);
    /** Changes with the project, so a result still being kept does not land in the next one. */
    const workspace = useRef(0);
    const restoreIds = useRef(0);

    // Library edits reach the kept settings and Undo's too. Without that they would bring back a
    // renamed filament under its old name, as a second entry.
    const library = useSyncExternalStore(subscribeToFilamentLibrary, lastFilamentLibrary);
    const [followed, setFollowed] = useState(library);
    if (followed !== library) {
        setFollowed(library);
        const follow = (list: KeptResult[]) =>
            list.map((result) => followLibraryEditsInResult(result, followed, library));
        setKept(follow);
        setRemoved((list) => list && follow(list));
        if (restore?.before) {
            const { before } = restore;
            const settings = followLibraryEdits(before.settings, followed, library);
            setRestore({ ...restore, before: { ...before, settings } });
        }
    }
    /** What edits to the filaments of the model on screen are followed from. */
    const [built, setBuilt] = useState<{
        state: typeof builtState;
        library: readonly LibraryFilament[];
    }>({ state: builtState, library });
    const builtBefore =
        built.state === builtState ? built.library : (builtState?.requestedLibrary ?? library);
    const builtLibrary = useMemo(
        () => withNewEntries(builtBefore, library),
        [builtBefore, library]
    );
    if (built.state !== builtState || built.library !== builtLibrary) {
        setBuilt({ state: builtState, library: builtLibrary });
    }

    const ready =
        !!imageSrc &&
        !!imageCanvas &&
        modelHeightMm !== null &&
        builtState?.paintMode === 'autopaint' &&
        !!builtState.requestedSettings &&
        !!builtState.autoPaintResult;

    /** The current build's result, worked out once per build. */
    const capture = useCallback((claim: boolean): Capture | null => {
        const now = latest.current;
        const { imageSrc, imageCanvas, builtState, modelHeightMm } = now;
        if (!imageSrc || !imageCanvas || !builtState || modelHeightMm === null) return null;
        let active = captureRef.current;
        if (!active) {
            const controller = new AbortController();
            active = {
                controller,
                claimed: false,
                result: captureResult(
                    { ...now, imageSrc, imageCanvas, builtState, modelHeightMm },
                    controller.signal
                ),
            };
            captureRef.current = active;
        }
        if (claim) active.claimed = true;
        return active;
    }, []);
    // Each build has its own; letting go of the last one frees its pixels.
    useEffect(
        () => () => {
            const active = captureRef.current;
            if (active && !active.claimed) active.controller.abort();
            captureRef.current = null;
        },
        [builtState]
    );

    const wantsCurrent = ready && comparing && kept.length > 0;
    useEffect(() => {
        if (!wantsCurrent) return;
        const job = capture(false);
        if (!job) return;
        let stopped = false;
        job.result.then(
            (result) => {
                if (!stopped) setCurrent({ buildId, result });
            },
            (error: unknown) => {
                if (captureRef.current === job) captureRef.current = null;
                if (stopped || job.controller.signal.aborted) return;
                console.error('Could not draw the current result', error);
                setCurrent({ buildId, result: 'failed' });
            }
        );
        return () => {
            stopped = true;
        };
    }, [wantsCurrent, buildId, capture]);

    // Kept results name their image by checksum, so Undo and an opened project find it again.
    const [, setChecksumRead] = useState(0);
    const hasKept = kept.length > 0;
    useEffect(() => {
        if (!hasKept || !imageSrc || !imageCanvas || knownChecksum(imageSrc)) return;
        let stopped = false;
        imageChecksumOf(imageSrc, imageCanvas).then(
            () => {
                if (!stopped) setChecksumRead((n) => n + 1);
            },
            (error: unknown) => console.error('Could not read the image', error)
        );
        return () => {
            stopped = true;
        };
    }, [hasKept, imageSrc, imageCanvas]);
    const imageChecksum = imageSrc ? knownChecksum(imageSrc) : undefined;

    const builtSettings = builtState?.requestedSettings;
    const planFingerprint = useMemo(
        () => (builtState ? builtPlanFingerprint(builtState) : ''),
        [builtState]
    );
    const marked = !!builtState?.autoPaintResult?.importantArea;
    /** The kept result the model on screen is. */
    const currentKept = useMemo(
        () =>
            ready && builtSettings && imageChecksum
                ? kept.find((result) =>
                      isKeptBuild(result, {
                          settings: builtSettings,
                          planFingerprint,
                          imageChecksum,
                          ...(marked && { marked }),
                      })
                  )
                : undefined,
        [kept, ready, builtSettings, planFingerprint, imageChecksum, marked]
    );
    const selected =
        kept.find((result) => result.id === selectedId) ??
        [...kept].reverse().find((result) => result !== currentKept) ??
        kept.at(-1);
    const full = kept.length >= MAX_KEPT_RESULTS;

    // A failure is about the build it happened on.
    const [failedFor, setFailedFor] = useState(builtState);
    if (failedFor !== builtState) {
        setFailedFor(builtState);
        setKeepFailed(false);
    }

    const keep = async () => {
        if (!ready || keeping || full || currentKept) return;
        const job = capture(true);
        if (!job) return;
        const startedIn = workspace.current;
        const keptWith = settings;
        setKeeping(true);
        setKeepFailed(false);
        try {
            const built = await job.result;
            if (workspace.current !== startedIn) return;
            const now = followLibraryEditsInResult(built, builtLibrary, lastFilamentLibrary());
            const result = {
                ...now,
                id: `result-${nextId++}`,
                settings: downloadSettings(now.settings, keptWith),
            };
            setKept((list) => (list.length >= MAX_KEPT_RESULTS ? list : [...list, result]));
        } catch (error) {
            if (captureRef.current === job) captureRef.current = null;
            if (workspace.current !== startedIn) return;
            console.error('Could not keep the result', error);
            setKeepFailed(true);
        } finally {
            if (workspace.current === startedIn) setKeeping(false);
        }
    };

    const remove = useCallback(
        (id: string) => setKept((list) => list.filter((result) => result.id !== id)),
        []
    );

    /** Starts another project with its own kept results. */
    const replaceAll = useCallback((results: KeptResult[]) => {
        workspace.current++;
        setKept(results);
        setRemoved(null);
        setKeeping(false);
        setSelectedId(null);
        setCurrent(null);
        setRestore(null);
        setRestoreRequest(null);
    }, []);

    /** Removes the kept results with their image, until {@link putBack}. */
    const setAside = () => {
        replaceAll([]);
        setRemoved(kept);
    };
    /** Brings back what was set aside, with the library edits made since. */
    const putBack = () => {
        if (removed) replaceAll(removed);
    };

    const request = ({ settings, profileId }: RestorePoint): RestoreRequest => {
        // The library owns the slicer settings, and would change these right after they are back.
        const filaments = withLibrarySlicerSettings(settings.filaments, loadFilamentLibrary());
        return {
            id: ++restoreIds.current,
            settings: filaments === settings.filaments ? settings : { ...settings, filaments },
            profileId,
        };
    };
    const apply = (result: KeptResult) => {
        const next = request(result);
        setRestoreRequest(next);
        setRestore({
            request: next,
            result,
            // Using another one, or the same again, still leads back to the user's own settings.
            before:
                restore &&
                !differentBuildSettings(restore.request.settings, settings, printsSame).length
                    ? restore.before
                    : null,
            replaced: builtState,
        });
    };
    const undoApply = () => {
        if (!restore?.before) return;
        setRestoreRequest(request(restore.before));
        setRestore(null);
    };
    const onRestoreStart = useCallback(
        (before: RestorePoint) =>
            setRestore((note) => note && { ...note, before: note.before ?? before }),
        []
    );
    // The note ends with the next build of other settings.
    const rebuilt = !!restore && !!builtState && builtState !== restore.replaced;
    if (rebuilt && (!builtSettings || needsRebuild(restore.request.settings, builtSettings))) {
        setRestore(null);
    }
    /** The rebuild gave another plan, as after new calibration. */
    const planChanged =
        rebuilt &&
        restore.result.imageChecksum === imageChecksum &&
        restore.result.planFingerprint !== planFingerprint;

    const captured =
        current?.buildId === buildId && current.result !== 'failed' ? current.result : null;
    const now = useMemo(
        () => captured && followLibraryEditsInResult(captured, builtLibrary, library),
        [captured, builtLibrary, library]
    );
    // As the download has them: by the panel's modes, also while the model is outdated, and only
    // in a model that has swaps to stop at.
    const changesItself =
        !!builtState?.flatPaint || !!builtState?.regionStackPlan || !!builtState?.multiHeadMode;
    const downloaded: BuildSettings = {
        ...settings,
        filamentSwaps: changesItself ? 'automatic' : effectiveFilamentSwaps(settings),
    };
    const currentResult: CurrentResult = !ready
        ? { status: 'none' }
        : current?.buildId !== buildId
          ? { status: 'pending' }
          : current?.result === 'failed'
            ? { status: 'failed' }
            : now
              ? {
                    status: 'ready',
                    result: { ...now, settings: downloadSettings(now.settings, downloaded) },
                }
              : { status: 'pending' };

    return {
        kept,
        selected,
        select: setSelectedId,
        current: currentResult,
        currentKept,
        /** Results of another version of the image, whose numbers do not compare. */
        fromOtherImage: (result: KeptResult) =>
            imageChecksum !== undefined && result.imageChecksum !== imageChecksum,
        canKeep: ready,
        full,
        keeping,
        keepFailed,
        keep,
        remove,
        /** The library that edits to the filaments of the model on screen are followed from. */
        builtLibrary,
        replaceAll,
        setAside,
        putBack,
        apply,
        undoApply,
        restoreRequest,
        onRestoreStart,
        /** Set after a kept result replaced the settings, until another build. */
        restoreNote: restore?.before ? { planChanged } : null,
    };
}
