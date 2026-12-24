import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildStateSwapPlan,
    DEFAULT_HEADLESS_AUTO_PAINT,
    DEFAULT_HEADLESS_PRINT_SETTINGS,
    modelBuildSettingsFromState,
    planAutoPaintBuild,
    type AutoPaintPlanRequest,
} from '../src/lib/headlessBuild.ts';
import { autoPaintPixelHeights, stackLayerTops } from '../src/lib/pixelColumns.ts';

/** Vertical bars of the colors, `share` cells of 6 px each. */
function bars(colors: [string, number][]) {
    const cells = colors.flatMap(([hex, share]) => Array<string>(share).fill(hex));
    const width = cells.length * 6;
    const height = 16;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        const hex = cells[Math.floor((i % width) / 6)];
        const rgb = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
        data.set([...rgb, 255], i * 4);
    }
    return { data, width, height };
}

const FILAMENTS = [
    { id: 'purple', color: '#8c54bd', td: 0.22099005577154457 },
    { id: 'pink', color: '#ff83e8', td: 0.5564163201209157 },
    { id: 'black', color: '#27231c', td: 0.45689473535865543 },
    { id: 'blue', color: '#3c06ca', td: 0.43752997542731464 },
    { id: 'green', color: '#08a024', td: 0.23862934882752596 },
];

/** Builds the bars, and checks which planned swaps are listed against the heights they print. */
async function checkSwaps(
    colors: [string, number][],
    request: Partial<Pick<AutoPaintPlanRequest, 'filaments' | 'autoPaint'>>
) {
    const image = bars(colors);
    const { state } = planAutoPaintBuild({
        image,
        filtered: colors.map(([hex, share]) => ({ hex, a: 255, count: share * 96 })),
        filaments: request.filaments ?? FILAMENTS,
        print: DEFAULT_HEADLESS_PRINT_SETTINGS,
        autoPaint: {
            ...DEFAULT_HEADLESS_AUTO_PAINT,
            keepShading: false,
            heightDithering: false,
            preserveSeparation: false,
            ...request.autoPaint,
        },
    });
    const settings = modelBuildSettingsFromState(state);
    const pixels = state.printableFeaturePixels!;
    const heights = await autoPaintPixelHeights(
        { data: pixels.data, width: image.width, height: image.height } as ImageData,
        { minX: 0, minY: 0, boxW: image.width, boxH: image.height },
        settings,
        stackLayerTops(settings)
    );
    const top = Math.max(...heights!);
    const swapHeights = (plan: ReturnType<typeof buildStateSwapPlan>) =>
        plan.flatMap((entry) => (entry.type === 'swap' ? [entry.height] : []));

    const planned = swapHeights(buildStateSwapPlan({ ...state, printedTop: undefined }));
    const printed = planned.filter((height) => height < top - 1e-6);
    assert.deepEqual(swapHeights(buildStateSwapPlan(state)), printed);
    return { planned: planned.length, printed: printed.length };
}

test('no swap is listed above the top of the print', async () => {
    const swaps = await checkSwaps(
        [
            ['#071c6c', 4],
            ['#bce852', 10],
            ['#3ca24a', 2],
            ['#7da027', 1],
        ],
        {
            autoPaint: {
                ...DEFAULT_HEADLESS_AUTO_PAINT,
                optimizerAlgorithm: 'thorough',
                maxRepeatedSwaps: 2,
                maxHeight: 1.1,
                keepShading: false,
            },
        }
    );
    // The plan has a filament no color of this image reaches.
    assert.ok(swaps.printed < swaps.planned);
});

test('without Enhanced color matching, no swap is listed above the top of the print', async () => {
    const autoPaint = { ...DEFAULT_HEADLESS_AUTO_PAINT, enhancedColorMatch: false };
    // One color has no brightness range, so the print ends where the darkest colors go: the first
    // filament, or the darkest one over a base layer.
    const single: [string, number][] = [['#3ca24a', 6]];
    const plain = await checkSwaps(single, { autoPaint });
    assert.ok(plain.printed === 0 && plain.planned > 0);
    const based = await checkSwaps(single, {
        autoPaint: { ...autoPaint, baseFilamentId: 'pink' },
    });
    assert.ok(based.printed > 0 && based.printed < based.planned);

    // The lightest of several colors reaches the top of the stack.
    const several = await checkSwaps(
        [
            ['#071c6c', 4],
            ['#bce852', 10],
        ],
        { autoPaint }
    );
    assert.equal(several.printed, several.planned);
});
