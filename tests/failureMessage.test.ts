import assert from 'node:assert/strict';
import test from 'node:test';
import {
    failureReason,
    isOutOfMemoryError,
    OUT_OF_MEMORY_CODE,
} from '../src/lib/failureMessage.ts';
import { MessageError } from '../src/lib/messageError.ts';
import { WorkerCrashError } from '../src/lib/workerClient.ts';

test('allocation failures from every engine read as out of memory', () => {
    assert.ok(isOutOfMemoryError(new RangeError('Array buffer allocation failed')));
    assert.ok(isOutOfMemoryError(new RangeError('Invalid typed array length: 4294967296')));
    assert.ok(isOutOfMemoryError(new RangeError('Invalid string length')));
    assert.ok(isOutOfMemoryError(new Error('out of memory')));
    assert.ok(
        isOutOfMemoryError(
            new WorkerCrashError('Uncaught RangeError: Array buffer allocation failed')
        )
    );
    assert.ok(isOutOfMemoryError('Uncaught RangeError: Array buffer allocation failed'));
    assert.ok(!isOutOfMemoryError(new TypeError('x is undefined')));
    assert.ok(!isOutOfMemoryError(undefined));
});

test('a failure shows memory or its lib reason, and nothing for an unexpected error', () => {
    assert.deepEqual(
        failureReason(new RangeError('Array buffer allocation failed')),
        OUT_OF_MEMORY_CODE
    );
    const coded = new MessageError('messages:files.triangleLimit');
    assert.deepEqual(failureReason(coded), coded.code);
    assert.equal(failureReason(new Error('boom')), undefined);
});
