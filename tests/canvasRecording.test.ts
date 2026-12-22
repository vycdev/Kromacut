import assert from 'node:assert/strict';
import { test } from 'node:test';
import { videoSize } from '../src/lib/canvasRecording.ts';

test('video frames keep their shape, have even sides and fit what encoders take', () => {
    assert.deepEqual(videoSize(1007, 785), { width: 1006, height: 784 });
    const large = videoSize(4028, 3140);
    assert.ok(large.width * large.height <= 1920 * 1080);
    assert.ok(large.width % 2 === 0 && large.height % 2 === 0);
    assert.ok(Math.abs(large.width / large.height - 4028 / 3140) < 0.005);
});
