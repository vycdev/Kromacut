import assert from 'node:assert/strict';
import test from 'node:test';
import type {
    AppearanceAnchorLayer,
    AppearanceEffectiveOpticsModelV1,
    AppearanceRankModelV1,
} from '../src/types/appearance.ts';
import { createIdentityAppearanceRankModel } from '../src/lib/appearanceModel.ts';
import { hexToRgb, rgbToHex, rgbToLab } from '../src/lib/autoPaint.ts';
import { channelHds } from '../src/lib/calibration.ts';
import {
    createPriorEffectiveOpticsModel,
    resolveEffectiveTransitionOptics,
} from '../src/lib/effectiveOptics.ts';
import {
    buildColorStack,
    toAppearanceLayer,
    type PrinterLayer,
    type WindowFilament,
} from '../src/lib/multiHeadAnalysis.ts';
import {
    APPEARANCE_SHORTLIST_SIZE,
    computeColorOptimalAssignments,
    findWindowCandidate,
} from '../src/lib/multiHeadAnalysisColorFirst.ts';
import { buildOrderTree, windowComboIndices } from '../src/lib/multiHeadOrders.ts';
import { sweepWindowOrders } from '../src/lib/multiHeadSweep.ts';
import * as reference from './helpers/multiHeadReferenceSearch.ts';

function seededRandom(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

/**
 * One random window. Colors repeat and sit near black often, because equal errors and the sRGB
 * and Lab thresholds are where a faster search could pick another order.
 */
function randomWindow(seed: number) {
    const random = seededRandom(seed);
    const int = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
    const pick = <T>(values: readonly T[]) => values[int(0, values.length - 1)];
    const palette = pick(['any', 'any', 'dark', 'grey', 'twins'] as const);
    const twins = [int(0, 255), int(0, 255)];
    const color = () => {
        const rgb =
            palette === 'any'
                ? [int(0, 255), int(0, 255), int(0, 255)]
                : palette === 'dark'
                  ? [int(8, 13), int(8, 13), int(8, 13)]
                  : new Array<number>(3).fill(palette === 'grey' ? int(0, 255) : pick(twins));
        return rgbToHex({ r: rgb[0], g: rgb[1], b: rgb[2] });
    };

    const filaments = Array.from({ length: int(2, 8) }, (_, i) => ({
        id: `f${i}`,
        color: color(),
        td: pick([0.05, 0.4, 0.4, random() * 1.5 + 0.02]),
    }));
    let model: AppearanceEffectiveOpticsModelV1 | undefined =
        random() < 0.15 ? undefined : createPriorEffectiveOpticsModel(filaments);
    if (model && random() < 0.5) {
        // A measured profile: fitted colors and exponents up to a thickness, then the prior.
        model = {
            ...model,
            applied: true,
            filaments: model.filaments.map((entry) => ({
                ...entry,
                effectiveOpaqueColor: [int(0, 255), int(0, 255), int(0, 255)],
                transmissionExponent: 0.5 + random() * 1.2,
            })),
            substrateInteractions: filaments.flatMap((top) =>
                filaments
                    .filter(() => random() < 0.6)
                    .map((substrate) => ({
                        foregroundFilamentId: top.id,
                        substrateFilamentId: substrate.id,
                        hdMultiplier: 0.5 + random(),
                        sampleCount: int(0, 4),
                        maxObservedThickness: pick([0, 0.2, 0.36, 5]),
                    }))
            ) as unknown as AppearanceEffectiveOpticsModelV1['substrateInteractions'],
        };
    }
    // A filament the model does not know keeps the optics of its own layer.
    if (model && random() < 0.25) {
        model = { ...model, filaments: model.filaments.slice(int(1, 2)) };
    }
    const unnamed = random() < 0.1;
    const brokenHd = random() < 0.1 ? pick([0, NaN, Infinity]) : undefined;

    const layers: PrinterLayer[] = [];
    const runs: { filamentIdx: number; startLayerIdx: number; endLayerIdx: number }[] = [];
    const windowSize = int(2, Math.min(8, filaments.length + 1));
    const firstRun = int(1, 3);
    const runCount = firstRun + windowSize + int(0, 4);
    let height = 0;
    for (let r = 0; r < runCount; r++) {
        let filamentIdx = int(0, filaments.length - 1);
        if (filamentIdx === runs[r - 1]?.filamentIdx) {
            filamentIdx = (filamentIdx + 1) % filaments.length;
        }
        const filament = filaments[filamentIdx];
        const startLayerIdx = layers.length;
        const ownOptics = random() < 0.2 && r > 0 && createPriorEffectiveOpticsModel(filaments);
        for (let i = int(1, 3); i > 0; i--) {
            const thickness = pick([0.08, 0.08, 0.2, 0.12]);
            layers.push({
                filamentIdx,
                filamentId: unnamed ? undefined : filament.id,
                filamentColor: filament.color,
                filamentRgb: hexToRgb(filament.color),
                td: pick([filament.td, channelHds(filament)]),
                ...(ownOptics && {
                    transitionOptics: resolveEffectiveTransitionOptics(
                        ownOptics,
                        filament.id,
                        filaments[runs[r - 1].filamentIdx].id
                    ),
                }),
                thickness,
                startZ: height,
            });
            height += thickness;
        }
        runs.push({ filamentIdx, startLayerIdx, endLayerIdx: layers.length - 1 });
    }

    const windowRuns = runs.slice(firstRun, firstRun + windowSize);
    const wEnd = windowRuns[windowSize - 1].endLayerIdx;
    const used = [...new Set(windowRuns.map((run) => run.filamentIdx))];
    const windowFilaments: WindowFilament[] = used.map((filamentIdx) => ({
        filamentIdx,
        filamentId: unnamed ? undefined : filaments[filamentIdx].id,
        rgb: hexToRgb(filaments[filamentIdx].color),
        td: brokenHd ?? channelHds(filaments[filamentIdx]),
    }));
    const currentEntry = windowRuns.map((run) => used.indexOf(run.filamentIdx));
    const colors = buildColorStack(layers);

    const below = random() < 0.1;
    const pixels = Array.from({ length: int(1, 12) }, () => {
        const layerIdx = int(0, below ? windowRuns[0].startLayerIdx - 1 : layers.length - 1);
        // Often aim for a color the stack already has, so the best errors nearly tie.
        const near = random() < 0.5 ? pick(colors) : hexToRgb(color());
        const count = random() < 0.15 ? 0 : pick([1, 7, random() * 100]);
        return {
            targetRgb: near,
            layerIdx,
            count,
            actualErr: random() * 40,
            targets:
                random() < 0.2
                    ? undefined
                    : [
                          { lab: rgbToLab(near), count },
                          { lab: rgbToLab(hexToRgb(color())), count },
                      ],
        };
    });

    const appearanceModel: AppearanceRankModelV1 = {
        ...createIdentityAppearanceRankModel(),
        effectiveOptics: model,
        ...(random() < 0.4 && { applied: true, deltaL: (random() - 0.5) * 30 }),
    };
    if (random() < 0.3) {
        // A measured recipe that only the full model knows about.
        const suffixLayers: AppearanceAnchorLayer[] = layers.slice(-2).map(toAppearanceLayer);
        appearanceModel.exactAnchors = [
            {
                id: 'anchor',
                proofId: 'proof',
                source: 'palette-proof',
                sourceStackKey: 'recipe',
                targetLab: [int(0, 100), 5, -5],
                suffixLayers,
                maxSubstrateTransmission: 1,
            },
        ];
    }

    const orders = used.length ** windowSize;
    const comboBudget = orders > 700 || random() < 0.3 ? int(2, 400) : Infinity;
    return {
        windowRuns,
        wEnd,
        layers,
        baseColor: colors[windowRuns[0].startLayerIdx - 1],
        windowFilaments,
        pixels,
        comboBudget,
        currentEntry,
        model,
        appearanceModel,
    };
}

test('buildOrderTree — every node carries the first visited order that passes through it', () => {
    for (const [K, N, budget, current] of [
        [3, 4, 81, [2, 0, 1, 1]],
        [2, 3, 8, undefined],
        [4, 5, 1024, [0, 0, 0, 0, 0]],
        [4, 5, 100, [3, 1, 0, 2, 3]],
        [5, 4, 60, undefined],
        [8, 8, 5000, [0, 1, 2, 3, 4, 5, 6, 7]],
    ] as [number, number, number, number[] | undefined][]) {
        const visited = [...windowComboIndices(K, N, budget, current)].map((combo) =>
            Array.from({ length: N }, (_, r) => Math.floor(combo / K ** r) % K)
        );
        for (let depth = 0; depth <= N; depth++) {
            const expected = new Map<string, number>();
            visited.forEach((entry, rank) => {
                for (let length = 1; length <= depth; length++) {
                    const start = entry.slice(0, length).join();
                    if (!expected.has(start)) expected.set(start, rank);
                }
            });
            const tree = buildOrderTree(K, N, budget, current, depth);
            const path: number[] = [];
            const actual = new Map<string, number>();
            for (let node = 0; node < tree.size; node++) {
                assert.ok(tree.run[node] <= path.length, 'parents come before their children');
                path.length = tree.run[node];
                path.push(tree.filament[node]);
                assert.ok(!actual.has(path.join()), 'a start appears once');
                actual.set(path.join(), tree.rank[node]);
                assert.deepEqual(tree.entryAt(tree.rank[node]), visited[tree.rank[node]]);
            }
            assert.deepEqual([...actual].sort(), [...expected].sort(), `${K}^${N} cut at ${depth}`);
        }
    }
});

test('the window search chooses exactly what simulating every order layer by layer chooses', () => {
    let ties = 0;
    // KROMACUT_SWEEP_CASES and KROMACUT_SWEEP_SEED run other and more windows.
    const cases = Number(process.env.KROMACUT_SWEEP_CASES ?? 400);
    const firstSeed = Number(process.env.KROMACUT_SWEEP_SEED ?? 1);
    for (let seed = firstSeed; seed < firstSeed + cases; seed++) {
        const w = randomWindow(seed);
        const slow = reference.findWindowCandidate(
            w.windowRuns,
            w.wEnd,
            w.layers,
            w.baseColor,
            w.windowFilaments,
            w.pixels,
            w.comboBudget,
            w.currentEntry,
            w.model!,
            w.appearanceModel
        );
        const { nominated, ...candidate } = slow;
        const wStart = w.windowRuns[0].startLayerIdx;
        const affected = w.pixels.some((pixel) => pixel.layerIdx >= wStart);
        const swept = sweepWindowOrders({
            ...w,
            targets: w.pixels.map((pixel) => ({ ...pixel, lab: rgbToLab(pixel.targetRgb) })),
            shortlistSize: APPEARANCE_SHORTLIST_SIZE,
            rankShared: true,
        });
        assert.deepStrictEqual(swept.regional, nominated.regional, `seed ${seed}: per group`);
        // With nothing to improve the loop nominates the current order, which is scored anyway.
        assert.deepStrictEqual(
            swept.shared,
            affected ? nominated.shared : [],
            `seed ${seed}: shared`
        );
        if (nominated.shared.some(({ error }, i) => error === nominated.shared[i + 1]?.error))
            ties++;

        assert.deepStrictEqual(
            findWindowCandidate(
                w.windowRuns,
                w.wEnd,
                w.layers,
                w.baseColor,
                w.windowFilaments,
                w.pixels,
                w.comboBudget,
                w.currentEntry,
                w.model!,
                w.appearanceModel
            ),
            candidate,
            `seed ${seed}: window`
        );
        for (const appearanceModel of [w.appearanceModel, undefined]) {
            for (const currentEntry of [w.currentEntry, undefined]) {
                const args = [
                    w.windowRuns,
                    w.wEnd,
                    w.layers,
                    w.baseColor,
                    w.windowFilaments,
                    w.pixels,
                    w.comboBudget,
                    currentEntry,
                    w.model,
                    appearanceModel,
                ] as const;
                const { errorFactor, affectedCount, assignments } = computeColorOptimalAssignments(
                    ...args
                );
                assert.deepStrictEqual(
                    { errorFactor, affectedCount, assignments },
                    reference.computeColorOptimalAssignments(...args),
                    `seed ${seed}: colors`
                );
            }
        }
    }
    assert.ok(ties > cases / 20, `only ${ties} cases have ties, so the visiting order is untested`);
});

test('the window search simulates each layer once per run history, not once per order', () => {
    const filaments = Array.from({ length: 6 }, (_, i) => ({
        id: `f${i}`,
        color: rgbToHex({ r: i * 45, g: 200 - i * 30, b: (i * 90) % 256 }),
        td: 0.4,
    }));
    let layerReads = 0;
    const sequence = [0, 1, 2, 3, 4, 5, 0, 1, 2, 3];
    const layers = sequence.map(
        (filamentIdx, i): PrinterLayer => ({
            filamentIdx,
            filamentId: filaments[filamentIdx].id,
            filamentRgb: hexToRgb(filaments[filamentIdx].color),
            td: 0.4,
            startZ: i * 0.2,
            get thickness() {
                layerReads++;
                return 0.2;
            },
        })
    );
    const windowRuns = [1, 2, 3, 4, 5, 6].map((i) => ({
        filamentIdx: sequence[i],
        startLayerIdx: i,
        endLayerIdx: i,
    }));
    const swept = sweepWindowOrders({
        windowRuns,
        wEnd: 6,
        layers,
        baseColor: layers[0].filamentRgb,
        windowFilaments: filaments.map((filament, filamentIdx) => ({
            filamentIdx,
            filamentId: filament.id,
            rgb: hexToRgb(filament.color),
            td: 0.4,
        })),
        targets: sequence.map((_, layerIdx) => ({
            layerIdx,
            count: 1,
            lab: { L: 50, a: 9, b: 9 },
        })),
        comboBudget: 65536,
        currentEntry: [1, 2, 3, 4, 5, 0],
        model: createPriorEffectiveOpticsModel(filaments),
        shortlistSize: APPEARANCE_SHORTLIST_SIZE,
        rankShared: true,
    });
    assert.equal(swept.shared.length, APPEARANCE_SHORTLIST_SIZE);
    // 6 filaments over 6 others, started at up to 6 runs, is far below the 46,656 orders.
    assert.ok(layerReads < 5000, `${layerReads} layer simulations`);
});
