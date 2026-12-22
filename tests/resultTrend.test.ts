import assert from 'node:assert/strict';
import test from 'node:test';

import { nextResultTrend } from '../src/lib/resultTrend.ts';

const result = (imageKey: string, fingerprint: string, average: number) => ({
    imageKey,
    fingerprint,
    average,
});

test('the previous average follows changes for one image and starts over for another', () => {
    let trend = nextResultTrend(null, result('cat', 'a', 12.1));
    assert.equal(trend.previousAverage, null);
    trend = nextResultTrend(trend, result('cat', 'b', 10.8));
    assert.equal(trend.previousAverage, 12.1);
    // The same stack again, for example after a cancelled run, is not a change.
    trend = nextResultTrend(trend, result('cat', 'b', 10.8));
    assert.equal(trend.previousAverage, 12.1);
    trend = nextResultTrend(trend, result('dog', 'c', 4));
    assert.equal(trend.previousAverage, null);
});
