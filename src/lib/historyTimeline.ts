/**
 * Names for the 2D history list and the Undo and Redo hints, from what was recorded when each
 * step was made. A step with nothing recorded, such as one crash recovery brought back, gets a
 * neutral name.
 */
import {
    historyStepFor,
    isMarkStep,
    pendingStep,
    textTouchUpFor,
    touchUpToolFor,
    type HistoryOp,
} from './historySteps.ts';

export type HistoryStepKind =
    | HistoryOp['type']
    | 'quantizePalette'
    | 'brush'
    | 'eraser'
    | 'fill'
    | 'text'
    /** Pixels changed by a touch-up, without knowing which tool. */
    | 'touchUp'
    /** The important area was marked, erased or cleared. */
    | 'mark'
    | 'edit'
    | 'opened'
    | 'openedImage'
    | 'sample'
    | 'start';

export interface HistoryStepName {
    kind: HistoryStepKind;
    values?: Record<string, string | number>;
}

export interface HistoryRow extends HistoryStepName {
    /** The history image this row goes to. */
    src: string;
    /** Steps from the current image: negative to undo, positive to redo, 0 for the current one. */
    offset: number;
}

/** What the edit that turned `previous` into `src` was. */
export function historyStepName(src: string, previous: string): HistoryStepName {
    const step = pendingStep(src)?.step ?? historyStepFor(src, previous);
    if (step?.kind === 'op') {
        const { op } = step;
        if (op.type === 'quantize') {
            return op.target.kind === 'palette'
                ? { kind: 'quantizePalette' }
                : { kind: 'quantize', values: { count: op.target.finalColors } };
        }
        if (op.type === 'crop' || op.type === 'resize')
            return { kind: op.type, values: { width: op.width, height: op.height } };
        return { kind: op.type };
    }
    if (isMarkStep(src, previous) || (step?.kind === 'patch' && step.mark)) return { kind: 'mark' };
    const tool = touchUpToolFor(src);
    if (tool) return { kind: tool };
    if (textTouchUpFor(src) || (step?.kind === 'patch' && step.text)) return { kind: 'text' };
    return { kind: step?.kind === 'patch' ? 'touchUp' : 'edit' };
}

interface HistoryState {
    past: readonly string[];
    current: string | null;
    /** Redo steps, the next one last. */
    future: readonly string[];
    /** Names the image history starts from. */
    openedAs: (src: string) => HistoryStepName;
}

/**
 * The whole history, oldest first. Brush strokes in a row are one row, as are eraser strokes and
 * marks; the current image always has its own end of a row, so undone strokes stay apart from kept
 * ones.
 */
export function historyTimeline({ past, current, future, openedAs }: HistoryState): HistoryRow[] {
    const entries = past.map((src, index) => ({ src, offset: index - past.length }));
    if (current) entries.push({ src: current, offset: 0 });
    for (let index = future.length - 1; index >= 0; index--)
        entries.push({ src: future[index], offset: future.length - index });
    const rows: HistoryRow[] = [];
    entries.forEach(({ src, offset }, index) => {
        const name = index === 0 ? openedAs(src) : historyStepName(src, entries[index - 1].src);
        const last = rows.at(-1);
        const stroke = ['brush', 'eraser', 'mark'].includes(name.kind);
        if (stroke && last?.kind === name.kind && last.offset > 0 === offset > 0) {
            rows[rows.length - 1] = {
                ...last,
                src,
                offset,
                values: { count: Number(last.values?.count) + 1 },
            };
            return;
        }
        rows.push({ ...name, ...(stroke ? { values: { count: 1 } } : {}), src, offset });
    });
    return rows;
}
