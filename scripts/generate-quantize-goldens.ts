import { writeFileSync } from 'node:fs';
import {
    quantizeCases,
    quantizeGoldensPath,
    runQuantizeCase,
} from '../tests/helpers/quantizeFixtures.ts';

// Pins the JavaScript quantize steps. Regenerate only for an intended output change: the
// WebAssembly passes are tested against these goldens.
const goldens: Record<string, string> = {};
const gaps: Record<string, unknown> = {};
for (const c of quantizeCases()) {
    const { digest, gap } = await runQuantizeCase(c);
    goldens[c.key] = digest;
    if (gap) gaps[c.key] = gap;
}

writeFileSync(
    quantizeGoldensPath,
    `${JSON.stringify({ digest: 'sha256 of output RGBA', goldens, gaps }, null, 4)}\n`
);
console.log(`Wrote ${Object.keys(goldens).length} quantize goldens to ${quantizeGoldensPath}`);
