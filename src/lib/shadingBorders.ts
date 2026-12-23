/**
 * Which image colors touch, and for how long: what Keep shading (`keepShading.ts`) needs to know
 * about the picture. Similar colors are grouped first, so a photo with thousands of colors stays
 * as quick as a drawing. React-free and deterministic.
 */
import { srgbChannelsToLab } from './colorSpace.ts';
import { fingerprintJson } from './fingerprint.ts';
import { maskFromArea, type ImportantArea } from './importantArea.ts';

/** Most groups an image's colors are sorted into. Fewer colors each keep their own. */
export const MAX_SHADING_GROUPS = 32;

export interface ShadingBorders {
    /** The group of each image color, by its lower-case hex. */
    groupByHex: Map<string, number>;
    groupCount: number;
    /** Border length in pixels between two groups: `groupCount` rows of `groupCount`, symmetric. */
    lengths: Float64Array;
    /** Changes when the colors touch differently, even if their counts stay the same. */
    fingerprint: string;
    /** The same lengths counting only borders that a marked pixel is on; set when one is marked. */
    marked?: { lengths: Float64Array; fingerprint: string };
    /** How much of all borders' weight the marked ones share, from 0 to 1. */
    markedShare?: number;
}

interface CountedColor {
    /** L, a and b. */
    lab: readonly number[];
    count: number;
}

/** Split colors into at most `limit` groups, always halving the one that varies most. */
export function groupSimilarColors(colors: readonly CountedColor[], limit: number): number[] {
    if (colors.length <= limit) return colors.map((_, index) => index);

    const measure = (members: number[]) => {
        let channel = 0;
        let spread = -1;
        let mean = 0;
        for (let axis = 0; axis < 3; axis++) {
            let count = 0;
            let sum = 0;
            let squares = 0;
            for (const index of members) {
                const value = colors[index].lab[axis];
                count += colors[index].count;
                sum += value * colors[index].count;
                squares += value * value * colors[index].count;
            }
            const axisSpread = squares - (sum * sum) / count;
            if (axisSpread > spread) {
                channel = axis;
                spread = axisSpread;
                mean = sum / count;
            }
        }
        return { members, channel, spread, mean };
    };

    const parts = [measure(colors.map((_, index) => index))];
    while (parts.length < limit) {
        let widest = 0;
        for (let index = 1; index < parts.length; index++) {
            if (parts[index].spread > parts[widest].spread) widest = index;
        }
        const { members, channel, mean } = parts[widest];
        const low = members.filter((index) => colors[index].lab[channel] <= mean);
        const high = members.filter((index) => colors[index].lab[channel] > mean);
        if (low.length === 0 || high.length === 0) break;
        parts[widest] = measure(low);
        parts.push(measure(high));
    }

    const groups = new Array<number>(colors.length);
    parts.forEach(({ members }, group) => {
        for (const index of members) groups[index] = group;
    });
    return groups;
}

/** Measure where the image's colors touch. `colors` lists every opaque color of `data`. */
export function measureShadingBorders(
    { data, width, height }: { data: Uint8ClampedArray; width: number; height: number },
    colors: readonly { hex: string; count: number }[],
    markedArea?: ImportantArea | null
): ShadingBorders {
    const keys = colors.map(({ hex }) => Number.parseInt(hex.slice(1), 16));
    const groups = groupSimilarColors(
        keys.map((key, index) => {
            const lab = srgbChannelsToLab(key >> 16, (key >> 8) & 0xff, key & 0xff);
            return { lab: [lab.L, lab.a, lab.b], count: colors[index].count };
        }),
        MAX_SHADING_GROUPS
    );
    const groupCount = groups.reduce((count, group) => Math.max(count, group + 1), 0);
    const groupByKey = new Map(keys.map((key, index) => [key, groups[index]]));
    const lengths = new Float64Array(groupCount * groupCount);
    const mask = markedArea ? maskFromArea(markedArea) : null;
    const markedLengths = mask && new Float64Array(groupCount * groupCount);

    // One row of groups at a time is enough to compare each pixel with its left and upper one.
    const above = new Int16Array(width).fill(-1);
    let lastKey = -1;
    let lastGroup = -1;
    const addBorder = (from: number, to: number, pixel: number, other: number) => {
        if (from < 0 || to < 0 || from === to) return;
        lengths[from * groupCount + to]++;
        lengths[to * groupCount + from]++;
        if (markedLengths && (mask![pixel] || mask![other])) {
            markedLengths[from * groupCount + to]++;
            markedLengths[to * groupCount + from]++;
        }
    };
    for (let y = 0; y < height; y++) {
        let left = -1;
        for (let x = 0; x < width; x++) {
            const pixel = y * width + x;
            const offset = pixel * 4;
            let group = -1;
            if (data[offset + 3] !== 0) {
                const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
                if (key !== lastKey) {
                    lastKey = key;
                    lastGroup = groupByKey.get(key) ?? -1;
                }
                group = lastGroup;
            }
            addBorder(left, group, pixel, pixel - 1);
            addBorder(above[x], group, pixel, pixel - width);
            above[x] = group;
            left = group;
        }
    }

    // Which color is in which group matters as much as the lengths.
    const members = keys.reduce(
        (hash, key, index) => Math.imul(hash ^ (key * 32 + groups[index]), 0x01000193) >>> 0,
        0x811c9dc5
    );

    return {
        groupByHex: new Map(colors.map(({ hex }, index) => [hex.toLowerCase(), groups[index]])),
        groupCount,
        lengths,
        fingerprint: fingerprintJson('shading-borders-v1', [groupCount, members, ...lengths]),
        ...(markedLengths && {
            marked: {
                lengths: markedLengths,
                fingerprint: fingerprintJson('marked-borders-v1', [...markedLengths]),
            },
        }),
    };
}
