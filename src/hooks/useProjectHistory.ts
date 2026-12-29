import { useCallback, useRef, useState } from 'react';
import {
    createHistoryImageUrl,
    historyImageBlob,
    revokeHistoryImageUrl,
} from '../lib/historyImageBlobs';
import {
    changedBounds,
    createPendingStep,
    cropPixels,
    discardPendingStep,
    historyStepFor,
    importantAreaAt,
    importantAreaOf,
    isMarkStep,
    isPendingStep,
    knownChecksum,
    moveHistoryStepSource,
    pendingStep,
    pixelChecksum,
    recordHistoryStep,
    recordImportantArea,
    rememberChecksum,
    textTouchUpFor,
    type StepDescriptor,
} from '../lib/historySteps';
import { loadImageCanvas } from '../lib/imageCanvas';
import { isDamagedImage } from '../lib/imageFile';
import {
    inspectProjectImage,
    MAX_PROJECT_HISTORY,
    projectHistoryFits,
    type ProjectHistory,
    type ProjectStep,
} from '../lib/projectFile';
import { canvasToPngBlob, pixelsToCanvas, readCanvasPixels } from './canvasTools';
import { rebuildInMemory } from './historyRebuild';
import { createReplaySession, replayHistoryStep } from './historyReplay';
import type { useImageHistory } from './useImageHistory';

type History = ReturnType<typeof useImageHistory>;

/** Something about the opened project's undo steps the user should know. */
export type HistoryNotice =
    /** Steps the file had that this version cannot read; they were left out. */
    | { kind: 'unreadable'; count: number }
    /** Rebuilt steps that differ from the saved ones; `version` saved the project. */
    | { kind: 'mismatch'; version: string }
    /** Steps that could not be rebuilt and were removed. */
    | { kind: 'failed'; count: number };

interface ReplayProgress {
    done: number;
    total: number;
}

interface Params {
    imageSrc: string | null;
    past: readonly string[];
    future: readonly string[];
    importedFileFor: (src: string) => Blob | undefined;
    replaceHistoryEntries: History['replaceHistoryEntries'];
    removeHistoryEntries: History['removeHistoryEntries'];
    undo: History['undo'];
    redo: History['redo'];
    appVersion: string;
}

function release(canvas: HTMLCanvasElement | null | undefined) {
    if (canvas) canvas.width = canvas.height = 1;
}

function toProjectStep(step: StepDescriptor, checksum: string): ProjectStep {
    if (step.kind === 'op') return { kind: 'op', op: step.op, checksum };
    return {
        kind: 'patch',
        x: step.x,
        y: step.y,
        image: step.image,
        checksum,
        ...(step.text ? { text: step.text } : {}),
        ...(step.mark ? { mark: true } : {}),
    };
}

function toDescriptor(step: Exclude<ProjectStep, { kind: 'image' }>): StepDescriptor {
    if (step.kind === 'op') return { kind: 'op', op: step.op };
    return {
        kind: 'patch',
        x: step.x,
        y: step.y,
        image: step.image,
        ...(step.text ? { text: step.text } : {}),
        ...(step.mark ? { mark: true } : {}),
    };
}

/**
 * Saves the 2D undo history with a project and brings it back on open. Steps are saved as the
 * operations that made them where possible. Opened steps stay placeholders until Undo or Redo
 * needs them; then they are rebuilt from the step before, and checked against the saved
 * checksum.
 */
export function useProjectHistory({
    imageSrc,
    past,
    future,
    importedFileFor,
    replaceHistoryEntries,
    removeHistoryEntries,
    undo,
    redo,
    appVersion,
}: Params) {
    // Read during async work, which must see the history as it is now.
    const latest = useRef({ imageSrc, past, future });
    latest.current = { imageSrc, past, future };
    const [progress, setProgress] = useState<ReplayProgress | null>(null);
    /** True while steps are being rebuilt; edits wait for it. */
    const replayingRef = useRef(false);
    const [notice, setNotice] = useState<HistoryNotice | null>(null);
    // The Kromacut version that saved the opened project's steps.
    const savedVersion = useRef('');

    const loadCanvas = useCallback(
        (src: string) => loadImageCanvas(src, () => true, importedFileFor(src)),
        [importedFileFor]
    );

    const checksumOf = useCallback(
        async (src: string) => {
            const known = knownChecksum(src);
            if (known) return known;
            const canvas = await loadCanvas(src);
            if (!canvas) throw new Error('Cannot decode history image');
            try {
                const checksum = await pixelChecksum({
                    data: readCanvasPixels(canvas),
                    width: canvas.width,
                    height: canvas.height,
                });
                rememberChecksum(src, checksum);
                return checksum;
            } finally {
                release(canvas);
            }
        },
        [loadCanvas]
    );

    /**
     * Rebuilds the placeholders up to `target`, oldest first. Returns the rebuilt URLs by
     * placeholder and the placeholders removed because they could not be rebuilt.
     */
    const rebuild = useCallback(
        async (target: string) => {
            const rebuilt = new Map<string, string>();
            const removed = new Set<string>();
            const { imageSrc: current, past: undoSteps, future: redoSteps } = latest.current;
            if (!isPendingStep(target) || replayingRef.current) return { rebuilt, removed };
            // With the image removed, the undo side still rebuilds from its own first image.
            const sequence = current
                ? [...undoSteps, current, ...[...redoSteps].reverse()]
                : [...undoSteps];
            const index = sequence.indexOf(target);
            if (index < 0) return { rebuilt, removed };
            let start = index;
            while (start > 0 && isPendingStep(sequence[start - 1])) start--;
            const total = index - start + 1;
            replayingRef.current = true;
            setProgress({ done: 0, total });
            const session = createReplaySession(new AbortController().signal);
            let mismatch = false;
            let failedAt = -1;
            let baseCanvas: HTMLCanvasElement | null = null;
            try {
                // A long run is made in memory as far as that goes; the rest goes step by step. So
                // does the last step, which leaves the images Undo shows next ready in the browser.
                const base = total > 2 && start > 0 ? sequence[start - 1] : null;
                if (base) baseCanvas = await loadCanvas(base).catch(() => null);
                let inMemory = 0;
                const made =
                    base && baseCanvas
                        ? await rebuildInMemory(
                              baseCanvas,
                              historyImageBlob(base),
                              sequence.slice(start, index).map(pendingStep),
                              session,
                              () => setProgress({ done: ++inMemory, total })
                          )
                        : [];
                for (let i = start; i <= index; i++) {
                    const id = sequence[i];
                    const previous =
                        i > 0 ? (rebuilt.get(sequence[i - 1]) ?? sequence[i - 1]) : null;
                    const entry = pendingStep(id);
                    const ready = made.at(i - start);
                    try {
                        if (!entry || !previous) throw new Error('History step unavailable');
                        // Marking changes no pixels, so its image is the one before it.
                        let blob = ready?.image;
                        blob ??=
                            entry.step.kind === 'patch' &&
                            entry.step.mark &&
                            (await checksumOf(previous)) === entry.checksum
                                ? historyImageBlob(previous)
                                : undefined;
                        const known = ready ? ready.checksum : blob && entry.checksum;
                        if (!blob) {
                            const source =
                                i === start && baseCanvas ? baseCanvas : await loadCanvas(previous);
                            if (!source) throw new Error('Cannot decode history image');
                            try {
                                blob = await replayHistoryStep(source, entry.step, session);
                            } finally {
                                release(source);
                            }
                        }
                        const url = createHistoryImageUrl(blob);
                        // The newest of them is read back, as the browser then keeps it ready.
                        if (known && (!ready || i < index - 1)) rememberChecksum(url, known);
                        let actual: string;
                        try {
                            actual = await checksumOf(url);
                        } catch (error) {
                            // Never reaches history, so nothing else would release it.
                            revokeHistoryImageUrl(url);
                            throw error;
                        }
                        recordHistoryStep(url, previous, entry.step);
                        recordImportantArea(url, importantAreaOf(id));
                        if (actual !== entry.checksum) mismatch = true;
                        rebuilt.set(id, url);
                    } catch (error) {
                        console.warn('Undo step could not be rebuilt', error);
                        failedAt = i;
                        break;
                    }
                    if (!ready) setProgress({ done: i - start + 1, total });
                }
            } finally {
                release(baseCanvas);
                session.dispose();
                replayingRef.current = false;
                setProgress(null);
            }
            if (failedAt >= 0) {
                // A step that cannot be rebuilt takes every step built from it along.
                // On the undo side that is every placeholder up to the current image; steps saved
                // whole after it keep their own pixels. On the redo side it is everything after.
                const lost =
                    index < undoSteps.length
                        ? sequence.slice(failedAt, undoSteps.length).filter(isPendingStep)
                        : sequence.slice(failedAt);
                for (const id of lost) removed.add(id);
            }
            if (rebuilt.size) {
                for (const [id, url] of rebuilt) moveHistoryStepSource(id, url);
                replaceHistoryEntries(rebuilt);
            }
            // Work that continues before the next render (a save) sees the history as it now is.
            const settle = (list: readonly string[]) =>
                list.filter((src) => !removed.has(src)).map((src) => rebuilt.get(src) ?? src);
            latest.current = {
                imageSrc: current,
                past: settle(undoSteps),
                future: settle(redoSteps),
            };
            if (removed.size) {
                removeHistoryEntries(removed);
                setNotice({ kind: 'failed', count: removed.size });
            } else if (mismatch) {
                setNotice({ kind: 'mismatch', version: savedVersion.current });
            }
            return { rebuilt, removed };
        },
        [checksumOf, loadCanvas, removeHistoryEntries, replaceHistoryEntries]
    );

    /** Rebuilds the step Undo or Redo moves to; false when it must not move. */
    const prepareStep = useCallback(
        async (target: string | undefined) => {
            if (replayingRef.current) return false;
            if (!target || !isPendingStep(target)) return true;
            const { rebuilt, removed } = await rebuild(target);
            // Removed steps leave a step that is already built next in line.
            return rebuilt.has(target) || removed.has(target);
        },
        [rebuild]
    );

    const undoStep = useCallback(async () => {
        if (await prepareStep(latest.current.past.at(-1))) undo();
    }, [prepareStep, undo]);

    const redoStep = useCallback(async () => {
        if (await prepareStep(latest.current.future.at(-1))) redo();
    }, [prepareStep, redo]);

    /**
     * Goes `offset` steps through history at once: negative undoes, positive redoes. Steps on the
     * way that are still waiting are rebuilt first, as single Undo and Redo steps would do.
     */
    const jump = useCallback(
        async (offset: number) => {
            if (!offset || replayingRef.current) return;
            const side = offset < 0 ? 'past' : 'future';
            let target = latest.current[side].at(-Math.abs(offset));
            while (target) {
                const list = latest.current[side];
                const index = list.lastIndexOf(target);
                if (index < 0) return;
                // The newest one first: rebuilding it rebuilds the waiting steps before it too.
                const waiting = list.slice(index).filter(isPendingStep);
                const next = offset < 0 ? waiting.at(-1) : waiting[0];
                if (!next) {
                    (offset < 0 ? undo : redo)(list.length - index);
                    return;
                }
                const { rebuilt, removed } = await rebuild(next);
                // A step that is gone can't be reached; the notice about it is already up.
                if (removed.has(target) || rebuilt.size + removed.size === 0) return;
                target = rebuilt.get(target) ?? target;
            }
        },
        [rebuild, undo, redo]
    );

    /**
     * The redo steps rebuilt from the current image, which lose their source with Remove image.
     * Redo steps saved whole, and the steps built from those, do not need it.
     */
    const redoFromCurrent = useCallback(() => {
        const orphaned = new Set<string>();
        for (const src of [...latest.current.future].reverse()) {
            if (!isPendingStep(src)) break;
            orphaned.add(src);
        }
        return orphaned;
    }, []);

    /** The step's pixels as a PNG, for a step saved whole. */
    const pngOf = useCallback(
        async (src: string) => {
            const edit = historyImageBlob(src);
            if (edit?.type === 'image/png') return edit;
            // Imports and the sample are saved as the pixels Kromacut decoded.
            const canvas = await loadCanvas(src);
            if (!canvas) throw new Error('Cannot decode history image');
            try {
                const blob = await canvasToPngBlob(canvas);
                if (!blob) throw new Error('Cannot encode history image');
                return blob;
            } finally {
                release(canvas);
            }
        },
        [loadCanvas]
    );

    /** The last mark's 1 × 1 patch: marks in a row share their pixels, so they share it too. */
    const markPatchRef = useRef<{ checksum: string; step: StepDescriptor } | null>(null);

    /** How `src` is saved, given the step before it (null: it starts the undo side). */
    const describePixels = useCallback(
        async (src: string, previous: string | null): Promise<ProjectStep> => {
            if (previous === null) return { kind: 'image', image: await pngOf(src) };
            const waiting = pendingStep(src);
            if (waiting) return toProjectStep(waiting.step, waiting.checksum);
            const known = historyStepFor(src, previous);
            if (known) return toProjectStep(known, await checksumOf(src));
            if (isPendingStep(previous)) return { kind: 'image', image: await pngOf(src) };
            // No recorded operation (a touch-up, or a step crash recovery brought back): save
            // the pixels that changed.
            // Marking changes none.
            const marked = isMarkStep(src, previous);
            const sameChecksum = marked ? knownChecksum(previous) : undefined;
            const saved = markPatchRef.current;
            if (sameChecksum && saved?.checksum === sameChecksum) {
                // The mark before this one lies over the same pixels.
                rememberChecksum(src, sameChecksum);
                recordHistoryStep(src, previous, saved.step);
                return toProjectStep(saved.step, sameChecksum);
            }
            const [before, after] = await Promise.all([
                marked ? null : loadCanvas(previous),
                loadCanvas(src),
            ]);
            try {
                if ((!before && !marked) || !after) throw new Error('Cannot decode history image');
                const afterPixels = {
                    data: readCanvasPixels(after),
                    width: after.width,
                    height: after.height,
                };
                const bounds = before
                    ? changedBounds(
                          {
                              data: readCanvasPixels(before),
                              width: before.width,
                              height: before.height,
                          },
                          afterPixels
                      )
                    : { x: 0, y: 0, width: 1, height: 1 };
                if (!bounds) return { kind: 'image', image: await pngOf(src) };
                const region = cropPixels(
                    afterPixels,
                    bounds.x,
                    bounds.y,
                    bounds.width,
                    bounds.height
                );
                const canvas = pixelsToCanvas(
                    region.data.buffer as ArrayBuffer,
                    region.width,
                    region.height
                );
                const image = await canvasToPngBlob(canvas);
                release(canvas);
                if (!image) throw new Error('Cannot encode history image');
                const checksum =
                    knownChecksum(src) ?? sameChecksum ?? (await pixelChecksum(afterPixels));
                rememberChecksum(src, checksum);
                const text = textTouchUpFor(src);
                const step: StepDescriptor = {
                    kind: 'patch',
                    x: bounds.x,
                    y: bounds.y,
                    image,
                    ...(text ? { text } : {}),
                    ...(marked ? { mark: true } : {}),
                };
                recordHistoryStep(src, previous, step);
                if (marked) markPatchRef.current = { checksum, step };
                return toProjectStep(step, checksum);
            } finally {
                release(before);
                release(after);
            }
        },
        [checksumOf, loadCanvas, pngOf]
    );

    /** How `src` is saved, with the important area over it. */
    const describe = useCallback(
        async (src: string, previous: string | null): Promise<ProjectStep> => {
            const step = await describePixels(src, previous);
            const area = importantAreaOf(src);
            return area ? { ...step, area } : step;
        },
        [describePixels]
    );

    /**
     * The history to save with a project whose current image takes `imageBytes`, or undefined
     * when there is none. When the steps don't fit the file, the farthest are left out,
     * alternating between undo and redo; the new oldest undo step is then saved whole.
     */
    const captureHistory = useCallback(
        async (imageBytes: number): Promise<ProjectHistory | undefined> => {
            const { imageSrc: current, future: redoSteps } = latest.current;
            if (!current) return undefined;
            // Strokes that landed together leave steps whose area was not worked out yet.
            const currentArea = importantAreaAt([...latest.current.past, current]);
            let kept = latest.current.past.slice(-MAX_PROJECT_HISTORY);
            let lost = 0;
            /**
             * `describe`, or null for a step that needs a damaged image: it is left out with the
             * steps beyond it, never the whole project. Any other failure can pass, so it stops
             * the save instead of replacing a project with one that has fewer steps.
             */
            const describeReadable = async (src: string, previous: string | null) => {
                try {
                    return await describe(src, previous);
                } catch (error) {
                    for (const url of [src, previous]) {
                        if (!url) continue;
                        const file = importedFileFor(url);
                        const image = file ?? historyImageBlob(url);
                        if (image && (await isDamagedImage(image, !file))) {
                            console.warn('An undo step could not be saved', error);
                            return null;
                        }
                    }
                    throw error;
                }
            };
            /**
             * The undo side as saved. Its oldest step is saved whole, so it needs pixels (a
             * placeholder is rebuilt first) that a project can hold; steps that fail either are
             * left out, as the steps before them would be.
             */
            const describePast = async (): Promise<ProjectStep[]> => {
                while (kept.length) {
                    if (isPendingStep(kept[0])) {
                        const { rebuilt, removed } = await rebuild(kept[0]);
                        kept = kept
                            .filter((src) => !removed.has(src))
                            .map((src) => rebuilt.get(src) ?? src);
                        if (kept.length && isPendingStep(kept[0])) kept = kept.slice(1);
                        continue;
                    }
                    const base = await describeReadable(kept[0], null);
                    if (!base) lost++;
                    const fits =
                        base?.kind === 'image' &&
                        (await inspectProjectImage(base.image).then(
                            () => true,
                            (error: Error) => {
                                if (error instanceof DOMException) throw error;
                                if (error.message !== 'tooLarge') lost++;
                                return false;
                            }
                        ));
                    if (!fits) {
                        kept = kept.slice(1);
                        continue;
                    }
                    const steps: ProjectStep[] = [base];
                    while (steps.length < kept.length) {
                        const index = steps.length;
                        const step = await describeReadable(kept[index], kept[index - 1]);
                        if (!step) break;
                        steps.push(step);
                    }
                    if (steps.length === kept.length) return steps;
                    // Start again after the step that cannot be read.
                    lost += steps.length;
                    kept = kept.slice(steps.length);
                }
                return [];
            };
            let pastSteps = await describePast();
            let currentStep: Exclude<ProjectStep, { kind: 'image' }> | undefined;
            if (kept.length) {
                const step = await describeReadable(current, kept[kept.length - 1]);
                // The current image is on screen, so it is the step before it that is damaged.
                if (!step) {
                    lost += kept.length;
                    kept = pastSteps = [];
                } else if (step.kind !== 'image') currentStep = step;
            }
            const redoOrder = [...redoSteps].reverse().slice(0, MAX_PROJECT_HISTORY);
            let futureSteps: ProjectStep[] = [];
            for (const [index, src] of redoOrder.entries()) {
                const step = await describeReadable(
                    src,
                    index === 0 ? current : redoOrder[index - 1]
                );
                if (!step) {
                    lost += redoOrder.length - index;
                    break;
                }
                futureSteps.push(step);
            }
            if (lost) setNotice({ kind: 'unreadable', count: lost });
            const history = (): ProjectHistory => ({
                appVersion,
                past: pastSteps,
                ...(currentStep && pastSteps.length ? { current: currentStep } : {}),
                future: futureSteps,
                unreadable: 0,
            });
            // Too large for the file: leave out the farthest steps, alternating sides.
            let trimPast = pastSteps.length >= futureSteps.length;
            while (
                (pastSteps.length || futureSteps.length) &&
                !projectHistoryFits(history(), imageBytes, currentArea)
            ) {
                if ((trimPast && pastSteps.length) || !futureSteps.length) {
                    kept = kept.slice(1);
                    pastSteps = await describePast();
                } else {
                    futureSteps = futureSteps.slice(0, -1);
                }
                trimPast = !trimPast;
            }
            return pastSteps.length || futureSteps.length ? history() : undefined;
        },
        [appVersion, describe, importedFileFor, rebuild]
    );

    /**
     * History entries for an opened project's saved steps, with `currentSrc` as its current
     * image. `discard` releases them if the project is not opened after all.
     */
    const adoptHistory = useCallback((history: ProjectHistory | undefined, currentSrc: string) => {
        const created: string[] = [];
        const entry = (step: ProjectStep) => {
            const id = entryFor(step);
            recordImportantArea(id, step.area ?? null);
            created.push(id);
            return id;
        };
        const entryFor = (step: ProjectStep) => {
            if (step.kind === 'image') {
                const url = createHistoryImageUrl(step.image);
                if (step.checksum) rememberChecksum(url, step.checksum);
                return url;
            }
            return createPendingStep(toDescriptor(step), step.checksum);
        };
        const pastEntries = history?.past.map(entry) ?? [];
        const futureEntries = (history?.future.map(entry) ?? []).reverse();
        return {
            past: pastEntries,
            future: futureEntries,
            /** Call once the project is open. */
            commit: () => {
                savedVersion.current = history?.appVersion ?? '';
                const last = pastEntries.at(-1);
                if (history?.current && last) {
                    recordHistoryStep(currentSrc, last, toDescriptor(history.current));
                    rememberChecksum(currentSrc, history.current.checksum);
                }
                setNotice(
                    history?.unreadable ? { kind: 'unreadable', count: history.unreadable } : null
                );
            },
            discard: () => {
                for (const url of created) {
                    if (isPendingStep(url)) discardPendingStep(url);
                    else revokeHistoryImageUrl(url);
                }
            },
        };
    }, []);

    return {
        undo: undoStep,
        redo: redoStep,
        jump,
        replayProgress: progress,
        replayingRef,
        notice,
        dismissNotice: () => setNotice(null),
        captureHistory,
        adoptHistory,
        redoFromCurrent,
    };
}
