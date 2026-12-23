import test from 'node:test';
import assert from 'node:assert/strict';

import {
    historyStepsByPriority,
    IMAGE_SESSION_VERSION,
    keepHistoryWithinBudget,
    MAX_RECOVERED_HISTORY,
    parseImageSessionRecord,
    parseStoredImageEntry,
    planImageSessionSnapshot,
    resolveImageSession,
    STARTER_IMAGE_ID,
} from '../src/lib/imageSession.ts';

const STARTER = '/assets/logo.png';
const png = (bytes = 8) => ({ kind: 'edit', blob: new Blob([new Uint8Array(bytes)]) });

test('nothing is recovered for a cleared image or the untouched starter image', () => {
    assert.equal(planImageSessionSnapshot(null, ['blob:a'], [], STARTER), null);
    assert.equal(planImageSessionSnapshot(STARTER, [], [], STARTER), null);
    // Undoing back to the starter image counts as starting over.
    assert.equal(planImageSessionSnapshot(STARTER, ['blob:a'], ['blob:b'], STARTER), null);
});

test('the recovered history keeps the steps nearest the current image', () => {
    const past = Array.from({ length: MAX_RECOVERED_HISTORY + 5 }, (_, i) => `blob:p${i}`);
    const future = Array.from({ length: MAX_RECOVERED_HISTORY + 2 }, (_, i) => `blob:f${i}`);
    const plan = planImageSessionSnapshot('blob:now', past, future, STARTER)!;
    assert.equal(plan.current, 'blob:now');
    assert.deepEqual(plan.past, past.slice(-MAX_RECOVERED_HISTORY));
    // Redo pops the last entry, so the end of the list is the next redo.
    assert.deepEqual(plan.future, future.slice(-MAX_RECOVERED_HISTORY));
    assert.deepEqual(planImageSessionSnapshot('blob:now', [STARTER], [], STARTER), {
        current: 'blob:now',
        past: [STARTER],
        future: [],
    });
});

test('malformed session records are rejected', () => {
    const valid = { version: IMAGE_SESSION_VERSION, current: 'a', past: [], future: ['b'] };
    assert.deepEqual(parseImageSessionRecord(valid), { ...valid, savedAt: 0 });
    for (const record of [
        null,
        'text',
        { ...valid, version: 99 },
        { ...valid, current: '' },
        { ...valid, current: 7 },
        { ...valid, past: 'a' },
        { ...valid, future: [1] },
    ]) {
        assert.equal(parseImageSessionRecord(record), null, JSON.stringify(record));
    }
});

test('a session keeps the project around the image, and an unusable one is ignored', () => {
    const valid = { version: IMAGE_SESSION_VERSION, current: 'a', past: [], future: [] };
    const project = { name: 'Fox', unsaved: true, opened: true, state: { print: {} } };
    const record = parseImageSessionRecord({ ...valid, project })!;
    assert.deepEqual(record.project, project);
    const session = resolveImageSession(record, new Map([['a', png()]]))!;
    assert.deepEqual(session.project, project);
    for (const damaged of [null, 'Fox', { name: 'Fox' }, { ...project, name: 3 }]) {
        const record = parseImageSessionRecord({ ...valid, project: damaged })!;
        assert.equal(record.current, 'a');
        assert.equal(record.project, undefined);
    }
});

test('a partial record drops missing history steps but needs its current image', () => {
    const record = parseImageSessionRecord({
        version: IMAGE_SESSION_VERSION,
        current: 'now',
        past: [STARTER_IMAGE_ID, 'gone', 'before'],
        future: ['empty', 'next'],
        savedAt: 1,
    })!;
    const entries = new Map<string, unknown>([
        ['now', png()],
        ['before', { kind: 'import', blob: new Blob([new Uint8Array(4)]) }],
        ['empty', png(0)],
        ['next', png()],
    ]);
    const session = resolveImageSession(record, entries)!;
    assert.equal(session.current.id, 'now');
    assert.deepEqual(
        session.past.map((entry) => [entry.id, entry.entry?.kind ?? null]),
        [
            [STARTER_IMAGE_ID, null],
            ['before', 'import'],
        ]
    );
    assert.deepEqual(
        session.future.map((entry) => entry.id),
        ['next']
    );

    assert.equal(resolveImageSession(record, new Map([['before', png()]])), null);
    assert.equal(
        resolveImageSession(record, new Map([['now', { kind: 'edit', blob: 'not a blob' }]])),
        null
    );
    // A record cannot point its current image at the starter.
    assert.equal(resolveImageSession({ ...record, current: STARTER_IMAGE_ID }, entries), null);
});

test('snapshots stored as bytes come back as the same file or blob', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71]).buffer;
    const file = parseStoredImageEntry({
        kind: 'import',
        bytes,
        type: 'image/png',
        name: 'photo.png',
        lastModified: 42,
    })!;
    assert.equal(file.kind, 'import');
    assert.ok(file.blob instanceof File);
    assert.equal((file.blob as File).name, 'photo.png');
    assert.equal((file.blob as File).lastModified, 42);
    assert.equal(file.blob.type, 'image/png');
    assert.deepEqual(new Uint8Array(await file.blob.arrayBuffer()), new Uint8Array(bytes));

    const edit = parseStoredImageEntry({ kind: 'edit', bytes, type: 'image/png' })!;
    assert.ok(!(edit.blob instanceof File));
    assert.equal(edit.blob.size, 4);
    assert.equal(parseStoredImageEntry({ kind: 'edit', bytes: new ArrayBuffer(0) }), null);
});

test('a full store keeps fewer steps per side', () => {
    const plan = planImageSessionSnapshot('blob:now', ['a', 'b', 'c'], ['x', 'y'], STARTER, 1)!;
    assert.deepEqual(plan, { current: 'blob:now', past: ['c'], future: ['y'] });
    assert.deepEqual(planImageSessionSnapshot('blob:now', ['a'], ['x'], STARTER, 0), {
        current: 'blob:now',
        past: [],
        future: [],
    });
});

test('the byte budget keeps the nearest steps and never leaves a gap in either stack', async () => {
    const sizes: Record<string, number> = { now: 50, p1: 10, p2: 10, p3: 40, p4: 1, f1: 20, f2: 5 };
    const plan = { current: 'now', past: ['p4', 'p3', 'p2', 'p1'], future: ['f2', 'f1'] };
    assert.deepEqual(
        historyStepsByPriority(plan).map((step) => step.src),
        ['p1', 'f1', 'p2', 'f2', 'p3', 'p4']
    );
    const offered: string[] = [];
    let total = 0;
    const kept = await keepHistoryWithinBudget(plan, async (src, force) => {
        offered.push(src);
        if (!force && total + sizes[src] > 100) return false;
        total += sizes[src];
        return true;
    });
    // p3 does not fit, so p4 is left out even though it would.
    assert.deepEqual(kept, { current: 'now', past: ['p2', 'p1'], future: ['f2', 'f1'] });
    assert.deepEqual(offered, ['now', 'p1', 'f1', 'p2', 'f2', 'p3']);

    // The current image is kept even when it alone exceeds the budget.
    const alone = await keepHistoryWithinBudget(
        { current: 'huge', past: ['p'], future: [] },
        async (_src, force) => force
    );
    assert.deepEqual(alone, { current: 'huge', past: [], future: [] });
});
