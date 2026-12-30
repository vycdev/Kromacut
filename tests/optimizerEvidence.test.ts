import * as auto from '../src/lib/autoPaint.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    captureOptimizerProvenance,
    persistOptimizerEvidence,
    sha256,
} from './helpers/optimizerEvidence.ts';

test('full optimizer evidence survives a failed golden assertion and refuses replacement', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'kromacut-evidence-'));
    try {
        const fixture = join(directory, 'case.json');
        writeFileSync(fixture, '{"settings":"original"}');
        const filaments = [
            { id: 'black', color: '#000000', td: 0.1 },
            { id: 'white', color: '#ffffff', td: 0.1 },
        ];
        const swatches = [{ hex: '#444444', count: 10 }];
        const result = auto.generateAutoLayers(filaments, swatches, 0.08, 0.4, 2, true, false, {
            algorithm: 'exact',
            cachingEnabled: false,
        });
        const options = {
            output: join(directory, 'full.json'),
            provenance: captureOptimizerProvenance({
                fixture,
                profile: fixture,
                sourceImage: fixture,
            }),
            configuration: { layerHeight: 0.08 },
            variant: 'test',
            filaments,
            swatches,
            result,
            timing: { appearanceFitMs: 1, optimizationMs: 2 },
        };
        assert.throws(() => {
            persistOptimizerEvidence(options);
            assert.equal(result.finalStack.fingerprint, 'deliberately-stale-golden');
        }, /deliberately-stale-golden/);
        const text = readFileSync(options.output, 'utf8');
        const saved = JSON.parse(text);
        assert.deepEqual(saved.result, JSON.parse(JSON.stringify(result)));
        assert.deepEqual(saved.swatches, swatches);
        assert.deepEqual(saved.configuration, options.configuration);
        assert.equal(saved.resultSha256, sha256(JSON.stringify(saved.result)));
        assert.equal(saved.inputs.fixture.sha256, sha256(readFileSync(fixture)));
        assert.throws(() => persistOptimizerEvidence(options), /EEXIST/);
        assert.equal(readFileSync(options.output, 'utf8'), text);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('completed results save with the original provenance after source files disappear', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'kromacut-provenance-'));
    try {
        const fixture = join(directory, 'case.json');
        const harness = join(directory, 'harness.ts');
        const original = '{"settings":"loaded-before-search"}';
        writeFileSync(fixture, original);
        writeFileSync(harness, '// harness loaded before search\n');
        const provenance = captureOptimizerProvenance({
            fixture,
            profile: fixture,
            sourceImage: fixture,
            harnessPath: harness,
        });
        const filaments = [{ id: 'black', color: '#000000', td: 0.1 }];
        const swatches = [{ hex: '#000000', count: 1 }];
        const result = auto.generateAutoLayers(filaments, swatches, 0.08, 0.4, 2);
        rmSync(fixture);
        rmSync(harness);
        const path = persistOptimizerEvidence({
            output: join(directory, 'completed.json'),
            provenance,
            configuration: {},
            variant: 'test',
            filaments,
            swatches,
            result,
            timing: { appearanceFitMs: 1, optimizationMs: 2 },
        });
        const saved = JSON.parse(readFileSync(path, 'utf8'));
        assert.equal(saved.inputs.fixture.sha256, sha256(original));
        assert.deepEqual(saved.harness, provenance.harness);
        assert.deepEqual(saved.machine, provenance.machine);
        assert.equal(saved.provenanceCapturedAt, provenance.provenanceCapturedAt);
        assert.equal(saved.resultSha256, sha256(JSON.stringify(result)));
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
