import assert from 'node:assert/strict';
import test from 'node:test';

import {
    isCurrentAutoPaintWorkerResponse,
    shouldRecordAutoPaintDiagnosticProgress,
} from '../src/hooks/useAutoPaintWorker.ts';
import {
    APPEARANCE_RENDERER_VERSION,
    createEmptyAppearanceProfile,
    fingerprintCompletedAppearanceEvidence,
    serializeAppearanceProfile,
    type AppearanceProfileV1,
    type AppearanceViewingSession,
    type PaletteProofRecord,
    type PaletteTargetJudgment,
} from '../src/lib/appearanceProfile.ts';

function draftFixture() {
    const empty = createEmptyAppearanceProfile();
    const proof = {
        id: 'proof-1',
        proof: { cells: [] },
        prefixes: [],
        process: {},
    } as unknown as PaletteProofRecord;
    const session: AppearanceViewingSession = {
        id: 'session-1',
        proofId: proof.id,
        reuseScope: 'session-only',
        status: 'draft',
        colorContract: {
            space: 'srgb',
            encoding: 'uint8',
            whitePoint: 'D65',
            rendererVersion: APPEARANCE_RENDERER_VERSION,
        },
        createdAt: '2026-07-18T12:00:00.000Z',
        updatedAt: '2026-07-18T12:01:00.000Z',
    };
    const judgment = {
        id: 'judgment-1',
        proofId: proof.id,
        viewingSessionId: session.id,
    } as unknown as PaletteTargetJudgment;
    const draft: AppearanceProfileV1 = {
        ...empty,
        proofs: [proof],
        viewingSessions: [session],
        targetJudgments: [judgment],
    };

    return { empty, proof, session, judgment, draft };
}

test('auto-paint worker ignores progress and result messages from stale requests', () => {
    assert.equal(isCurrentAutoPaintWorkerResponse(7, 7), true);
    assert.equal(isCurrentAutoPaintWorkerResponse(6, 7), false);
    assert.equal(isCurrentAutoPaintWorkerResponse(8, 7), false);
    assert.equal(isCurrentAutoPaintWorkerResponse(7, 0), false);
    assert.equal(isCurrentAutoPaintWorkerResponse(0, 0), false);
});

test('appearance evidence worker transport preserves the sanitized profile exactly', () => {
    const { draft } = draftFixture();
    const serialized = serializeAppearanceProfile(draft);

    assert.ok(serialized);
    assert.deepEqual(JSON.parse(serialized), draft);
    assert.equal(serializeAppearanceProfile(draft), serialized);
});

test('draft proof edits do not invalidate Auto-paint until the evaluation is completed', () => {
    const { empty, session, judgment, draft } = draftFixture();
    const emptyKey = fingerprintCompletedAppearanceEvidence(empty);
    assert.equal(fingerprintCompletedAppearanceEvidence(draft), emptyKey);
    assert.equal(
        fingerprintCompletedAppearanceEvidence({
            ...draft,
            targetJudgments: [{ ...judgment, updatedAt: '2026-07-18T12:02:00.000Z' }],
        }),
        emptyKey
    );

    const completed: AppearanceProfileV1 = {
        ...draft,
        viewingSessions: [
            {
                ...session,
                status: 'complete',
                updatedAt: '2026-07-18T12:03:00.000Z',
                completedAt: '2026-07-18T12:03:00.000Z',
            },
        ],
    };
    assert.notEqual(fingerprintCompletedAppearanceEvidence(completed), emptyKey);
    assert.equal(
        fingerprintCompletedAppearanceEvidence({
            ...completed,
            viewingSessions: [
                {
                    ...completed.viewingSessions[0],
                    status: 'draft',
                    completedAt: undefined,
                },
            ],
        }),
        emptyKey
    );
});

test('auto-paint diagnostic progress is sampled by time or meaningful completion increments', () => {
    const last = { at: 10_000, progress: 0.4 };

    assert.equal(shouldRecordAutoPaintDiagnosticProgress(last, 0.449, 14_999), false);
    assert.equal(shouldRecordAutoPaintDiagnosticProgress(last, 0.45, 10_100), true);
    assert.equal(shouldRecordAutoPaintDiagnosticProgress(last, 0.401, 15_000), true);
    assert.equal(shouldRecordAutoPaintDiagnosticProgress(last, 1, 10_001), true);
});
