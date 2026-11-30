import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { generateSmoothMesh } from '../../src/lib/meshing.ts';
import {
    logoFixturePath,
    largeIssueFixturePath,
    maskFromPngAlpha,
    maskFromJpegLuminance,
} from '../imageFixtures.ts';
import { printedShape } from '../helpers/printedShape.ts';

// Optional positional Git ref compares the presets with the pre-change mesher in
// the same process. Alternate order to reduce warmup/GC bias; timings are medians.
const baselineRef = process.argv[2];
const noYield = { yieldIntervalMs: Infinity, onYield: async () => undefined };
const variants = ['none', 'minimal', 'medium', 'aggressive'] as const;
const fixtures = [
    { name: 'logo 256px', mask: maskFromPngAlpha(logoFixturePath, 256) },
    { name: 'logo 1024px', mask: maskFromPngAlpha(logoFixturePath, 1024) },
    ...[96, 144, 192].map((threshold) => ({
        name: `photo 512px threshold ${threshold}`,
        mask: maskFromJpegLuminance(largeIssueFixturePath, 512, threshold),
    })),
];
let baselineRoot: string | undefined;
try {
    let baseline: typeof generateSmoothMesh | undefined;
    if (baselineRef) {
        // The ref's whole src/lib and src/types, so its mesher finds its own
        // dependencies; kept inside the repository so `three` still resolves.
        baselineRoot = mkdtempSync(fileURLToPath(new URL('.smooth-baseline-', import.meta.url)));
        const archive = execFileSync(
            'git',
            ['archive', '--format=tar', baselineRef, 'src/lib', 'src/types'],
            { maxBuffer: 1 << 28 }
        );
        execFileSync('tar', ['-x', '-C', baselineRoot], { input: archive });
        baseline = (await import(pathToFileURL(`${baselineRoot}/src/lib/meshing.ts`).href))
            .generateSmoothMesh;
    }
    const results = [];
    for (const { name, mask } of fixtures) {
        const run = (strength: (typeof variants)[number] | 'baseline') => {
            const generate = strength === 'baseline' ? baseline! : generateSmoothMesh;
            return generate(
                mask.activePixels,
                mask.width,
                mask.height,
                0.08,
                0.2,
                0.1,
                1,
                strength === 'baseline' ? noYield : { ...noYield, strength }
            );
        };
        if (baseline) {
            const old = printedShape(await run('baseline'));
            const medium = printedShape(await run('medium'));
            assert.equal(medium.outline, old.outline, `${name}: Medium changed the outline`);
            assert.deepEqual(medium.bounds, old.bounds, `${name}: Medium changed the bounds`);
            assert.ok(
                Math.abs(medium.volume - old.volume) <= 1e-12 * old.volume,
                `${name}: Medium changed the volume`
            );
        }
        const names = baseline ? ['baseline' as const, ...variants] : [...variants];
        const samples = new Map(names.map((variant) => [variant, [] as number[]]));
        const sizes = new Map<string, { vertices: number; triangles: number }>();
        for (let round = 0; round < 11; round++) {
            for (const variant of round % 2 ? [...names].reverse() : names) {
                const start = performance.now();
                const mesh = await run(variant);
                const elapsed = performance.now() - start;
                if (round >= 2) samples.get(variant)!.push(elapsed);
                sizes.set(variant, {
                    vertices: mesh.positions.length / 3,
                    triangles: mesh.indices.length / 3,
                });
            }
        }
        results.push({
            fixture: name,
            activePixels: mask.activeCount,
            presets: Object.fromEntries(
                names.map((variant) => {
                    const sorted = samples.get(variant)!.sort((a, b) => a - b);
                    return [variant, { medianMs: +sorted[4].toFixed(2), ...sizes.get(variant) }];
                })
            ),
        });
    }
    process.stdout.write(
        JSON.stringify({ baselineRef, samplesPerPreset: 9, results }, null, 2) + '\n'
    );
} finally {
    if (baselineRoot) rmSync(baselineRoot, { recursive: true, force: true });
}
