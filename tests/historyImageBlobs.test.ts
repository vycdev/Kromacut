import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createHistoryImageUrl,
    historyImageBlob,
    pruneHistoryImageBlobs,
} from '../src/lib/historyImageBlobs.ts';

test('edited images keep their Blob only while history uses their URL', () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const url = createHistoryImageUrl(blob);
    assert.equal(historyImageBlob(url), blob);

    // A commit that has not rendered yet is not pruned before history has seen it.
    pruneHistoryImageBlobs(new Set());
    assert.equal(historyImageBlob(url), blob);

    pruneHistoryImageBlobs(new Set([url]));
    pruneHistoryImageBlobs(new Set());
    assert.equal(historyImageBlob(url), undefined);

    // A URL that never reached history is dropped after the grace period.
    const orphan = createHistoryImageUrl(blob);
    pruneHistoryImageBlobs(new Set(), Date.now() + 120_000);
    assert.equal(historyImageBlob(orphan), undefined);
    URL.revokeObjectURL(url);
    URL.revokeObjectURL(orphan);
});
