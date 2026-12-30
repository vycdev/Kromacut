import assert from 'node:assert/strict';
import test from 'node:test';

import { comparisonLayout } from '../src/lib/comparisonLayout.ts';

test('the picture keeps its shape and fits, whatever the image and the pane', () => {
    for (let width = 280; width <= 1100; width += 10) {
        for (const ratio of [1 / 3, 1 / 2, 2 / 3, 1, 1.2, 4 / 3, 16 / 9, 3, 6]) {
            const layout = comparisonLayout(width, ratio);
            const at = `${width} px, ratio ${ratio}`;
            assert.ok(Math.abs(layout.pictureWidth / layout.pictureHeight - ratio) < 1e-9, at);
            assert.ok(layout.pictureWidth <= width, at);
            // Next step stays on a 900 px high screen; panes from 900 px wide come with taller ones.
            if (width >= 640) assert.ok(layout.pictureHeight <= (width < 900 ? 432 : 560), at);
            if (layout.beside) {
                assert.ok(width - layout.pictureWidth >= 172, at);
                assert.ok(layout.pictureHeight >= 256, at);
            } else assert.equal(layout.pictureWidth, width, at);
        }
    }
});
