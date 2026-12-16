import { srgbChannelsToLab, type Lab } from './colorDifference.ts';
import { deltaE76Squared, srgbLuma } from './colorSpace.ts';

/** Rec. 709 luma of 0–255 channels, on the 0–1 scale. */
export function getLuminance(r: number, g: number, b: number) {
    return srgbLuma(r, g, b) / 255;
}

const distanceSquared = deltaE76Squared;

/** Project colors onto the Lab path through successive printed heights.
 * Within a run of nearly identical colors, luminance preserves surface detail.
 */
export function createHeightProjector(
    entries: readonly { lab: Lab; height: number }[],
    minLuminance: number,
    luminanceRange: number,
    minHeight: number,
    maxHeight: number
) {
    const nodes: { lab: Lab; low: number; high: number }[] = [];
    for (let start = 0; start < entries.length; ) {
        const first = entries[start];
        let end = start + 1;
        let { L, a, b } = first.lab;
        while (end < entries.length && distanceSquared(entries[end].lab, first.lab) < 0.25) {
            const next = entries[end++].lab;
            L += next.L;
            a += next.a;
            b += next.b;
        }
        const count = end - start;
        nodes.push({
            lab: { L: L / count, a: a / count, b: b / count },
            low: first.height,
            high: entries[end - 1].height,
        });
        start = end;
    }

    const segments = nodes.slice(1).map((to, i) => {
        const { lab, high } = nodes[i];
        const dL = to.lab.L - lab.L,
            da = to.lab.a - lab.a,
            db = to.lab.b - lab.b;
        return { lab, dL, da, db, lengthSq: dL * dL + da * da + db * db, start: high, end: to.low };
    });

    return (r: number, g: number, b: number) => {
        const p = srgbChannelsToLab(r, g, b);
        let best = Infinity;
        let height = 0;
        // Nodes win ties at the ends of transitions.
        for (const { lab, low, high } of nodes) {
            const distance = Math.sqrt(distanceSquared(p, lab));
            if (distance >= best) continue;
            best = distance;
            const range = high - low;
            height =
                range > 1e-6
                    ? low + ((getLuminance(r, g, b) - minLuminance) / luminanceRange) * range
                    : (low + high) * 0.5;
        }
        for (const { lab, dL, da, db, lengthSq, start, end } of segments) {
            if (lengthSq < 0.01) continue;
            const dot = (p.L - lab.L) * dL + (p.a - lab.a) * da + (p.b - lab.b) * db;
            const t = Math.max(0, Math.min(1, dot / lengthSq));
            const distance = Math.sqrt(
                distanceSquared(p, {
                    L: lab.L + t * dL,
                    a: lab.a + t * da,
                    b: lab.b + t * db,
                })
            );
            if (distance < best) {
                best = distance;
                height = start + t * (end - start);
            }
        }
        return Math.max(minHeight, Math.min(maxHeight, height));
    };
}
