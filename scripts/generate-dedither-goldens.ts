import { writeFileSync } from 'node:fs';
import { DEDITHER_TIE_SEED, dedither } from '../src/lib/dedither.ts';
import {
    deditherCases,
    deditherGoldensPath,
    rgbaDigest,
} from '../tests/helpers/deditherFixtures.ts';

// Regenerating changes what the dedither tests accept; only do it for an intended output change.
const goldens: Record<string, string> = {};
for (const { key, fixture, weight, passes } of deditherCases()) {
    const output = dedither(new Uint8ClampedArray(fixture.rgba), fixture.width, fixture.height, {
        weight,
        passes,
    });
    goldens[key] = rgbaDigest(output);
}

writeFileSync(
    deditherGoldensPath,
    `${JSON.stringify(
        {
            tieSeed: `0x${DEDITHER_TIE_SEED.toString(16)}`,
            digest: 'sha256 of output RGBA',
            goldens,
        },
        null,
        4
    )}\n`
);
console.log(`Wrote ${Object.keys(goldens).length} dedither goldens to ${deditherGoldensPath}`);
