// Rewrites scripts/e2e-durations.json with the times of one or more finished CI runs:
//   node scripts/update-e2e-durations.mjs <run id> [<run id> ...]
// The run IDs are in the address of a run on GitHub. With several runs it takes the median of each
// time. Needs the GitHub CLI (gh). Run it when one e2e job takes much longer than the others.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SMOKE_SCRIPT = 'test:e2e';
const UNIT_SECONDS = { ms: 0.001, s: 1, m: 60 };

const runs = process.argv.slice(2);
if (runs.length === 0 || runs.some((run) => !/^\d+$/.test(run))) {
    console.error('usage: node scripts/update-e2e-durations.mjs <run id> [<run id> ...]');
    process.exit(1);
}

const suites = new Map();
const smokeFiles = new Map();
const add = (map, key, seconds) => map.set(key, [...(map.get(key) ?? []), seconds]);

function gh(args) {
    const result = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (result.status !== 0) {
        console.error(result.error?.message ?? result.stderr);
        process.exit(1);
    }
    return result.stdout;
}

for (const run of runs) {
    const { jobs } = JSON.parse(gh(['run', 'view', run, '--json', 'jobs']));
    const files = new Map();
    for (const job of jobs) {
        if (!job.name.startsWith('E2E (') || job.conclusion !== 'success') continue;
        const log = gh(['run', 'view', '--job', String(job.databaseId), '--log']);
        let suite;
        for (const line of log.replace(/\u001b\[[\d;]*[A-Za-z]/g, '').split('\n')) {
            suite = line.match(/=== (test:e2e\S*) \(playwright /)?.[1] ?? suite;
            const end = line.match(/=== (test:e2e\S*) passed in (\d+)s/);
            if (end && end[1] !== SMOKE_SCRIPT) add(suites, end[1], Number(end[2]));
            // "✓  12 [chromium] › tests/e2e/name.spec.ts:33:5 › title (3.1s)"
            const test = line.match(
                /✓ +\d+ .*?([^\s/\\]+\.spec\.ts):\d+:\d+ › .*\(([\d.]+)(ms|s|m)\)\s*$/
            );
            if (test && suite === SMOKE_SCRIPT) {
                const seconds = Number(test[2]) * UNIT_SECONDS[test[3]];
                files.set(test[1], (files.get(test[1]) ?? 0) + seconds);
            }
        }
    }
    if (files.size === 0) {
        console.error(`Run ${run} has no @smoke tests.`);
        process.exit(1);
    }
    for (const [file, seconds] of files) add(smokeFiles, file, seconds);
}

function medians(map, order) {
    const entries = [...map].map(([key, values]) => {
        const sorted = values.sort((a, b) => a - b);
        return [key, Math.max(1, Math.round(sorted[Math.floor(sorted.length / 2)]))];
    });
    return Object.fromEntries(entries.sort(order));
}

const durations = {
    suites: medians(suites, (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    smokeFiles: medians(smokeFiles, (a, b) => a[0].localeCompare(b[0])),
};
const target = path.resolve(fileURLToPath(new URL('e2e-durations.json', import.meta.url)));
writeFileSync(target, `${JSON.stringify(durations, null, 4)}\n`);
console.log(
    `Wrote ${suites.size} suites and ${smokeFiles.size} @smoke files from ${runs.length} runs.`
);
