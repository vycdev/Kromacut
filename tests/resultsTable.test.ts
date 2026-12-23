import assert from 'node:assert/strict';
import test from 'node:test';

import { resultsTable } from '../src/lib/resultsTable.ts';

const text = {
    target: 'Target',
    predicted: 'Predicted',
    deltaE: 'ΔE',
    share: 'Image %',
    source: 'Source',
    noPrediction: 'No prediction',
    method: (method: string | null) => method ?? 'unknown',
};
const color = {
    id: 'a',
    targetHex: '#766e5f',
    predictedHex: '#7f7257',
    share: 0.127,
    deltaE: 5.789,
    method: 'simulated' as const,
    predictionConfidence: null,
};

test('the copied results are one row per color with numbers a spreadsheet reads', () => {
    const table = (language: string) =>
        resultsTable([color], [{ hex: '#000000', share: 0.01 }], text, language).split('\n');
    assert.deepEqual(table('en'), [
        'Target\tPredicted\tΔE\tImage %\tSource',
        '#766e5f\t#7f7257\t5.79\t12.70\tsimulated',
        '#000000\t\t\t1.00\tNo prediction',
    ]);
    assert.equal(table('de')[1], '#766e5f\t#7f7257\t5,79\t12,70\tsimulated');
    // Bengali writes its own digits elsewhere in the app; spreadsheets would read them as text.
    assert.equal(table('bn')[1], '#766e5f\t#7f7257\t5.79\t12.70\tsimulated');
});
