/**
 * Keeps the last finished Auto-paint plans, so settings that are put back show their plan again
 * instead of searching for it once more. Lives in memory only: every app version starts empty.
 * React-free.
 */
import type { AutoPaintPlanRun } from './autoPaintInputs.ts';
import type { FinalPrintableStackSnapshot } from '../types/appearance.ts';

const MAX_PLANS = 8;
/** Room for one plan of an unreduced photo with 137,000 colors, or eight usual ones. */
const MAX_BYTES = 128e6;

/** What one color, and one piece of calibration evidence, of a plan takes; measured in V8. */
const BYTES_PER_COLOR = 750;
const BYTES_PER_EVIDENCE = 1_000;

/** Roughly what a plan's stack takes in memory. The rest of a plan is tiny. */
export function planStackBytes({
    targetMappings,
    palette,
    appearanceModel: { exactAnchors, localEvidence, empiricalLuts },
}: FinalPrintableStackSnapshot): number {
    const evidence = empiricalLuts.reduce(
        (sum, { samples }) => sum + samples.length,
        exactAnchors.length + localEvidence.length
    );
    return (
        (targetMappings.length + palette.length) * BYTES_PER_COLOR + evidence * BYTES_PER_EVIDENCE
    );
}

interface AutoPaintPlanStore {
    /** The plan of a run with exactly these inputs, if it is still kept. */
    take(key: string, evidence: string | undefined): AutoPaintPlanRun | undefined;
    /** Keeps a finished plan and drops the ones unused for longest. */
    keep(key: string, evidence: string | undefined, plan: AutoPaintPlanRun): void;
}

/**
 * `key` names every input of a run but the calibration evidence, which it only fingerprints:
 * `evidence` is that evidence itself, as the run gets it.
 */
export function createAutoPaintPlanStore(
    maxPlans = MAX_PLANS,
    maxBytes = MAX_BYTES
): AutoPaintPlanStore {
    interface KeptPlan {
        key: string;
        evidence: string | undefined;
        plan: AutoPaintPlanRun;
    }
    /** The one used last comes last. */
    let kept: KeptPlan[] = [];

    const bytes = (plans: readonly KeptPlan[]) => {
        // The plan with an important area and the one without it can share their stack.
        const stacks = new Set(
            plans.flatMap(({ plan: { result, plainResult } }) => [
                result.finalStack,
                ...(plainResult ? [plainResult.finalStack] : []),
            ])
        );
        return (
            plans.reduce((sum, { key }) => sum + key.length, 0) +
            [...stacks].reduce((sum, stack) => sum + planStackBytes(stack), 0)
        );
    };
    const find = (key: string, evidence: string | undefined) =>
        kept.find((entry) => entry.key === key && entry.evidence === evidence);

    return {
        take(key, evidence) {
            const found = find(key, evidence);
            if (found) kept = [...kept.filter((entry) => entry !== found), found];
            return found?.plan;
        },
        keep(key, evidence, plan) {
            const entry = { key, evidence, plan };
            // One that never fits must not push out the ones that do.
            if (bytes([entry]) > maxBytes) return;
            const old = find(key, evidence);
            kept = [...kept.filter((other) => other !== old), entry];
            while (kept.length > maxPlans || bytes(kept) > maxBytes) kept.shift();
        },
    };
}
