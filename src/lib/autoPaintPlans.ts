/**
 * Keeps the plan in place and the one before it, so a setting that is put back shows its plan
 * again instead of searching for it once more. React-free.
 */
import type { AutoPaintPlanRun } from './autoPaintInputs.ts';

/** Most image colors the kept plans hold together: about 80 MB in Chromium. */
const MAX_COLORS = 160_000;

/**
 * Whether two values made of plain objects, arrays, maps and number arrays hold the same content.
 * Anything else only equals itself.
 */
function sameContent(left: unknown, right: unknown): boolean {
    if (Object.is(left, right)) return true;
    if (typeof left !== 'object' || typeof right !== 'object' || !left || !right) return false;
    const kind = Object.getPrototypeOf(left);
    if (kind !== Object.getPrototypeOf(right)) return false;
    if (left instanceof Map && right instanceof Map) {
        if (left.size !== right.size) return false;
        const others = right.entries();
        for (const [key, value] of left) {
            const [otherKey, otherValue] = others.next().value as [unknown, unknown];
            if (!sameContent(key, otherKey) || !sameContent(value, otherValue)) return false;
        }
        return true;
    }
    if (Array.isArray(left) || left instanceof Float64Array) {
        const [a, b] = [left, right] as [ArrayLike<unknown>, ArrayLike<unknown>];
        if (a.length !== b.length) return false;
        for (let index = 0; index < a.length; index++) {
            if (!sameContent(a[index], b[index])) return false;
        }
        return true;
    }
    if (kind !== Object.prototype) return false;
    const [a, b] = [left, right] as Record<string, unknown>[];
    const keys = Object.keys(a);
    return (
        keys.length === Object.keys(b).length &&
        keys.every((key) => Object.hasOwn(b, key) && sameContent(a[key], b[key]))
    );
}

const colorCount = ({ result, plainResult }: AutoPaintPlanRun) =>
    result.finalStack.targetMappings.length + (plainResult?.finalStack.targetMappings.length ?? 0);

/**
 * `Request` is all a search gets, so the same content always finds the same plan. `key` sums the
 * request up: another key saves the comparison, and the same one decides nothing.
 */
export function createFinishedPlans<Request extends object>(maxColors = MAX_COLORS) {
    let plans: { key: string; request: Request; plan: AutoPaintPlanRun }[] = [];
    /** Drops the plans that would not fit beside one of this many colors, before it is made. */
    const makeRoom = (colors: number) => {
        while (plans.reduce((sum, entry) => sum + colorCount(entry.plan), colors) > maxColors) {
            if (!plans.pop()) return;
        }
    };
    const keep = (key: string, request: Request, plan: AutoPaintPlanRun) => {
        plans = [{ key, request, plan }, ...plans.filter((entry) => entry.plan !== plan)].slice(
            0,
            2
        );
        makeRoom(0);
    };
    return {
        keep,
        makeRoom,
        /** The plan a search with this content already found, which is then the latest again. */
        find(key: string, request: Request): AutoPaintPlanRun | undefined {
            const found = plans.find(
                (entry) => entry.key === key && sameContent(entry.request, request)
            );
            if (found) keep(key, found.request, found.plan);
            return found?.plan;
        },
    };
}
