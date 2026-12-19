/**
 * Lower envelope of squared distances to sites on a line. Each site q adds
 * values[q] to its squared distance. Infinity means there is no site.
 * On ties the earlier site wins. The caller reuses both scratch arrays.
 */
export function buildDistanceEnvelope(
    values: Float64Array,
    locations: Int32Array,
    intersections: Float64Array,
    length: number
): boolean {
    let last = -1;
    for (let q = 0; q < length; q++) {
        if (values[q] === Infinity) continue;
        let start = -Infinity;
        while (last >= 0) {
            const p = locations[last];
            start = (values[q] + q * q - (values[p] + p * p)) / (2 * (q - p));
            if (start > intersections[last]) break;
            last--;
        }
        last++;
        locations[last] = q;
        intersections[last] = start;
    }
    intersections[last + 1] = Infinity;
    return last >= 0;
}

export function distanceTransformLine(
    values: Float64Array,
    output: Float64Array,
    locations: Int32Array,
    intersections: Float64Array,
    length: number
) {
    if (!buildDistanceEnvelope(values, locations, intersections, length)) {
        output.fill(Infinity, 0, length);
        return;
    }
    let j = 0;
    for (let q = 0; q < length; q++) {
        while (intersections[j + 1] < q) j++;
        const nearest = locations[j];
        const delta = q - nearest;
        output[q] = delta * delta + values[nearest];
    }
}
