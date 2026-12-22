import assert from 'node:assert/strict';
import test from 'node:test';
import { historyTimeline } from '../src/lib/historyTimeline.ts';
import {
    createPendingStep,
    recordHistoryOp,
    recordTouchUpTool,
    type StepDescriptor,
} from '../src/lib/historySteps.ts';
import { originalPlacement } from '../src/lib/originalPlacement.ts';

const openedAs = () => ({ kind: 'start' as const });

test('the history list names steps, groups strokes and counts the way to each one', () => {
    recordHistoryOp('crop', 'open', { type: 'crop', x: 1, y: 2, width: 30, height: 20 });
    for (const src of ['b1', 'b2', 'b3', 'b4']) recordTouchUpTool(src, 'brush');
    const waiting = createPendingStep({ kind: 'op', op: { type: 'cleanEdges' } }, '0'.repeat(32));
    const rows = historyTimeline({
        past: ['open', 'crop', 'b1', 'b2'],
        current: 'b3',
        future: ['unknown', waiting, 'b4'],
        openedAs,
    });
    assert.deepEqual(
        rows.map(({ kind, offset, values }) => [kind, offset, values ?? null]),
        [
            ['start', -4, null],
            ['crop', -3, { width: 30, height: 20 }],
            // The undone stroke is not part of the kept ones.
            ['brush', 0, { count: 3 }],
            ['brush', 1, { count: 1 }],
            ['cleanEdges', 2, null],
            ['edit', 3, null],
        ]
    );
});

test('a step recorded from another image is not named after it', () => {
    recordHistoryOp('edited', 'elsewhere', { type: 'cleanEdges' });
    const [, row] = historyTimeline({
        past: ['here'],
        current: 'edited',
        future: [],
        openedAs,
    });
    assert.equal(row.kind, 'edit');
});

test('the original lines up with the current image through crops and resizes', () => {
    const op = (value: Extract<StepDescriptor, { kind: 'op' }>['op']): StepDescriptor => ({
        kind: 'op',
        op: value,
    });
    const crop = op({ type: 'crop', x: 20, y: 10, width: 60, height: 40 });
    const half = op({ type: 'resize', width: 30, height: 20, mode: 'sharp' });
    const border = op({
        type: 'border',
        width: 4,
        position: 'outside',
        corners: 'round',
        holes: true,
        color: [0, 0, 0],
    });
    const original = { width: 100, height: 80 };
    assert.deepEqual(originalPlacement(original, original, [undefined]), {
        x: 0,
        y: 0,
        ...original,
    });
    assert.deepEqual(originalPlacement(original, { width: 30, height: 20 }, [crop, half]), {
        x: -10,
        y: -5,
        width: 50,
        height: 40,
    });
    assert.deepEqual(originalPlacement(original, { width: 108, height: 88 }, [border]), {
        x: 4,
        y: 4,
        ...original,
    });
    // A border that grew only to the right and below, then a crop and a resize of the result.
    const grown = {
        kind: 'grown',
        from: original,
        x: 0,
        y: 2,
        width: 104,
        height: 90,
    } as const;
    const inside = op({ type: 'crop', x: 4, y: 12, width: 80, height: 60 });
    const smaller = op({ type: 'resize', width: 40, height: 30, mode: 'sharp' });
    assert.deepEqual(originalPlacement(original, { width: 104, height: 90 }, [grown]), {
        x: 0,
        y: 2,
        ...original,
    });
    assert.deepEqual(
        originalPlacement(original, { width: 40, height: 30 }, [grown, inside, smaller]),
        { x: -2, y: -5, width: 50, height: 40 }
    );
    // A border from a reopened project, then one that says where it grew.
    assert.deepEqual(
        originalPlacement(original, { width: 118, height: 98 }, [
            border,
            {
                kind: 'grown',
                from: { width: 108, height: 88 },
                x: 5,
                y: 5,
                width: 118,
                height: 98,
            },
        ]),
        { x: 9, y: 9, ...original }
    );
    // Cropped at the top left, turned, then cropped at the new right edge, which was the top.
    const corner = op({ type: 'crop', x: 0, y: 0, width: 60, height: 40 });
    assert.deepEqual(
        originalPlacement(original, { width: 30, height: 60 }, [
            corner,
            op({ type: 'rotateRight' }),
            op({ type: 'crop', x: 10, y: 0, width: 30, height: 60 }),
        ]),
        { x: -50, y: 0, width: 80, height: 100, axes: [0, 1, -1, 0] }
    );
    // Right, then mirrored: the original's right side points down and its bottom right.
    assert.deepEqual(
        originalPlacement(original, { width: 80, height: 100 }, [
            op({ type: 'rotateRight' }),
            op({ type: 'flipHorizontal' }),
        ]).axes,
        [0, 1, 1, 0]
    );
    // An unrecorded crop: centered over the current image instead.
    assert.deepEqual(originalPlacement(original, { width: 50, height: 80 }, [undefined]), {
        x: 0,
        y: 20,
        width: 50,
        height: 40,
    });
});
