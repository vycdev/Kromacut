/**
 * A filament color written as `#f00` prints and exports exactly like `#ff0000` (#468). Every check
 * runs both spellings; imported profiles keep the one they came with.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectFilaments } from '../cli/inputs.ts';
import { fitAppearanceRankModel } from '../src/lib/appearanceModel.ts';
import {
    fingerprintAppearanceFilaments,
    sanitizeAppearanceProfile,
} from '../src/lib/appearanceProfile.ts';
import { generateAutoLayers } from '../src/lib/autoPaint.ts';
import { describeBaseLayer } from '../src/lib/baseLayer.ts';
import {
    activeFrontlitCalibration,
    channelHds,
    channelHdsForSubstrate,
    computeFrontlitCalibration,
} from '../src/lib/calibration.ts';
import { calibrationArchive } from '../src/lib/calibration3mf.ts';
import { expandShortHex, normalizeHexColor } from '../src/lib/colorUtils.ts';
import { colorEditUpdateForFilament } from '../src/lib/filamentUpdates.ts';
import { resolveFillerChoice } from '../src/lib/fillerFilament.ts';
import { buildFlatPaintLayout } from '../src/lib/flatPaint.ts';
import { generateCalibration3mf } from '../src/lib/generateCalibrationPrint.ts';
import { buildMultiHeadSchedule } from '../src/lib/multiHeadSchedule.ts';
import { customGcodePerLayerXml } from '../src/lib/multiHeadSlicerSettings.ts';
import {
    importProfiles,
    parseHueForgeCSV,
    sanitizeProfileFilament,
} from '../src/lib/profileManager.ts';
import { buildRegionStackLayout, planRegionStacks } from '../src/lib/regionStacks.ts';
import {
    buildStackMatrixCalibration,
    completeStackMatrixCalibration,
} from '../src/lib/stackMatrixCalibration.ts';
import { generateStackMatrix3mf } from '../src/lib/stackMatrixExport.ts';
import { buildSwapPlan } from '../src/lib/swapPlan.ts';
import { orcaPausesXml, prusaColorChangesXml } from '../src/lib/swapPauses.ts';
import type { Filament } from '../src/types/index.ts';
import { read3mfArchive } from './helpers/archive3mf.ts';

const SHORT: Filament[] = [
    { id: 'black', color: '#000', td: 0.06, name: 'Black' },
    { id: 'red', color: '#f00', td: 0.3, name: 'Red' },
    { id: 'blue', color: '#08c', td: 0.25, name: 'Blue' },
    { id: 'white', color: '#fff', td: 0.5, name: 'White' },
];
const LONG: Filament[] = SHORT.map((filament, index) => ({
    ...filament,
    color: ['#000000', '#ff0000', '#0088cc', '#ffffff'][index],
}));
const LAYER_HEIGHT = 0.12;
const FIRST_LAYER = 0.2;

/** Archive text without the random ids and dates two exports never share. */
const comparable = (text: string) =>
    text.replace(/UUID="[^"]*"/g, '').replace(/stack-matrix-[0-9a-f-]+/g, 'stack-matrix');

async function archiveText(blob: Blob) {
    const { zip } = await read3mfArchive(blob);
    const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
    return Object.fromEntries(
        await Promise.all(
            names.map(async (name) => [name, comparable(await zip.files[name].async('string'))])
        )
    ) as Record<string, string>;
}

test('three digits expand to six; anything else is left to the fallback', () => {
    assert.equal(normalizeHexColor('#f00', '#888888'), '#FF0000');
    assert.equal(normalizeHexColor('08C', '#888888'), '#0088CC');
    assert.equal(normalizeHexColor('#ff0000', '#888888'), '#FF0000');
    for (const bad of [
        undefined,
        '',
        '#',
        '#f0',
        '#f00f',
        '#ff000',
        '#ff0000ff',
        '#ggg',
        ' #f00',
    ]) {
        assert.equal(normalizeHexColor(bad, '#888888'), '#888888', String(bad));
    }
    // Six digits keep the case they were typed in.
    assert.equal(expandShortHex('#Fa0'), '#FFaa00');
    assert.equal(expandShortHex('#Ff00aA'), '#Ff00aA');
    assert.equal(expandShortHex('red'), 'red');
});

test('swap pauses, color changes and head swap markers name the real color', () => {
    const swaps = (color: string) => [{ layer: 3, color }];
    for (const write of [orcaPausesXml, prusaColorChangesXml, customGcodePerLayerXml]) {
        const xml = write(swaps('#f00'), 0.1, 0.2);
        assert.equal(xml, write(swaps('#ff0000'), 0.1, 0.2), write.name);
        assert.match(xml!, /color="#FF0000"/, write.name);
    }
    assert.match(orcaPausesXml(swaps('#f00'), 0.1, 0.2)!, /extra="Load #FF0000"/);
});

test('Print Instructions name the color their pauses do', () => {
    const plan = (filaments: Filament[]) =>
        buildSwapPlan({
            paintMode: 'autopaint',
            autoPaintLayers: filaments.map(({ id, color }, index) => ({
                filamentId: id,
                filamentColor: color,
                startHeight: index * 0.4,
                endHeight: (index + 1) * 0.4,
            })),
            layerHeight: 0.1,
            slicerFirstLayerHeight: 0.2,
            colorOrder: [],
            colorSliceHeights: [],
            filteredSwatches: [],
        } as unknown as Parameters<typeof buildSwapPlan>[0]);
    assert.deepEqual(plan(SHORT), plan(LONG));
    assert.equal(plan(SHORT)[1].swatch.hex, '#ff0000');
});

test('per-region stacks keep each filament’s own color', () => {
    const layout = (filaments: Filament[], orientation: 'relief' | 'face-down') => {
        const [black, red, blue] = filaments;
        const stack = (top: Filament, targetHex: string) => ({
            targetHex,
            predictedHex: targetHex,
            runs: [black, top].map(({ id, color }) => ({
                filamentId: id,
                filamentColor: color,
                layerCount: 2,
            })),
        });
        return buildRegionStackLayout({
            plan: {
                stacks: [stack(red, '#C01010'), stack(blue, '#1070A0')],
                layerHeight: LAYER_HEIGHT,
                firstLayerHeight: FIRST_LAYER,
            } as unknown as Parameters<typeof buildRegionStackLayout>[0]['plan'],
            labels: Uint16Array.from([1, 2, 1, 2]),
            orientation,
            carrierThickness: orientation === 'relief' ? 0 : 0.2,
        });
    };
    for (const orientation of ['relief', 'face-down'] as const) {
        assert.deepEqual(layout(SHORT, orientation), layout(LONG, orientation));
    }
    const hexes = new Set(layout(SHORT, 'relief').parts.map((part) => part.filamentHex));
    assert.deepEqual([...hexes].sort(), ['#000000', '#0088CC', '#FF0000']);
});

test('Flat Paint slabs, the filler and the base layer keep their colors', () => {
    const layout = (filaments: Filament[]) => {
        const hexes = filaments.map(({ color }) => color);
        return buildFlatPaintLayout({
            layerCounts: Uint16Array.from([1, 2, 3, 4]),
            width: 2,
            height: 2,
            layerCount: 4,
            layerHeight: LAYER_HEIGHT,
            carrierThickness: 0.2,
            orientation: 'face-down',
            layerVirtualHexes: hexes,
            layerFilamentHexes: hexes,
        } as Parameters<typeof buildFlatPaintLayout>[0]);
    };
    assert.deepEqual(layout(SHORT), layout(LONG));

    const stack = (filaments: Filament[]) => ({
        layers: filaments.map(({ id, color }) => ({
            filamentId: id,
            filamentColor: color,
            thickness: 0.2,
        })),
        settings: { baseFilamentId: 'black' },
    });
    const filler = (filaments: Filament[]) =>
        resolveFillerChoice(
            'white',
            filaments,
            stack(filaments) as unknown as Parameters<typeof resolveFillerChoice>[2]
        );
    // An unreadable color turns the filler off, which is what `#fff` used to do.
    assert.equal(filler(SHORT)?.hex, '#FFFFFF');
    assert.deepEqual(filler(SHORT), filler(LONG));
    assert.equal(describeBaseLayer(stack(SHORT), SHORT)?.hex, '#000000');
    assert.deepEqual(describeBaseLayer(stack(SHORT), SHORT), describeBaseLayer(stack(LONG), LONG));
});

test('the multi-head schedule loads the same colors', () => {
    const schedule = (filaments: Filament[]) =>
        buildMultiHeadSchedule({
            multiHeadWindows: [{ windowStart: 0, windowEnd: 4 }],
            nozzleAssignments: [[0, 1]],
            windowRunFilaments: [['black', 'red']],
            filaments: filaments.map(({ id, color, td }) => ({ id, color, td })),
        } as unknown as Parameters<typeof buildMultiHeadSchedule>[0]);
    const events = schedule(SHORT);
    // An unnamed filament goes by its color.
    assert.deepEqual(
        events?.[0].nozzles.map(({ filamentHex, filamentName }) => [filamentHex, filamentName]),
        [
            ['#000000', '#000000'],
            ['#ff0000', '#ff0000'],
        ]
    );
    assert.deepEqual(events, schedule(LONG));
});

test('calibration prints declare the real colors', async () => {
    const wedge = (filaments: Filament[], multiHead?: { heads: number }) =>
        generateCalibration3mf(
            [
                {
                    filamentId: 'red',
                    color: filaments[1].color,
                    baseFilamentId: 'black',
                    baseColor: filaments[0].color,
                    name: 'Red',
                },
            ],
            {
                layerHeight: 0.08,
                firstLayerHeight: 0.2,
                maxLayers: 4,
                baseLayers: 2,
                patchSize: 12,
                gap: 1.5,
            },
            filaments.map(({ id, color, name }) => ({ id, color, name: name! })),
            multiHead
        );
    for (const heads of [undefined, { heads: 4 }]) {
        const files = await archiveText(await wedge(SHORT, heads));
        assert.deepEqual(files, await archiveText(await wedge(LONG, heads)));
        assert.match(files['3D/3dmodel.model'], /displaycolor="#FF0000FF"/);
        assert.doesNotMatch(files['3D/3dmodel.model'], /#808080/);
    }
    const heads = async (colors: string[]) =>
        (
            await read3mfArchive(
                await calibrationArchive('<model/>', '<config/>', colors, 0.08, 0.2, undefined, {
                    heads: 2,
                })
            )
        ).projectSettings.filament_colour;
    assert.deepEqual(await heads(['#f00', '#08c']), ['#FF0000', '#0088CC']);
});

test('a Stack Matrix prints, reloads and is matched with its real colors', async () => {
    const board = (filaments: Filament[]) =>
        buildStackMatrixCalibration(
            filaments,
            {
                layerHeight: LAYER_HEIGHT,
                firstLayerHeight: FIRST_LAYER,
                stackLayerCount: 2,
                maximumSamples: 8,
                backingFilamentId: 'white',
                ownerProfileFingerprint: 'same-profile',
            } as Parameters<typeof buildStackMatrixCalibration>[1],
            '2026-08-07T10:00:00.000Z'
        );
    const short = board(SHORT);
    assert.deepEqual({ ...short, id: '' }, { ...board(LONG), id: '' });
    // An unnamed filament goes by its color.
    const unnamed = board(SHORT.map(({ id, color, td }) => ({ id, color, td })));
    assert.deepEqual(
        unnamed.filaments.map(({ name }) => name).sort(),
        LONG.map(({ color }) => color).sort()
    );
    const { projectSettings } = await read3mfArchive(await generateStackMatrix3mf(short, {}));
    assert.ok((projectSettings.filament_colour as string[]).includes('#ff0000'));

    const measured = completeStackMatrixCalibration(
        short,
        short.samples.map((sample) => [...sample.predictedColor.rgb] as [number, number, number]),
        'matrix.jpg',
        false,
        '2026-08-07T11:00:00.000Z'
    );
    const reload = (color: string) =>
        sanitizeAppearanceProfile({
            schemaVersion: 1,
            proofs: [],
            viewingSessions: [],
            targetJudgments: [],
            stackMatrices: [
                {
                    ...measured,
                    filaments: measured.filaments.map((filament) =>
                        filament.id === 'red' ? { ...filament, color } : filament
                    ),
                },
            ],
        })?.stackMatrices?.[0];
    // A board made before this fix holds the short code; its measurements still load.
    for (const color of ['#ff0000', '#f00']) {
        assert.equal(reload(color)?.filaments.find(({ id }) => id === 'red')?.color, '#ff0000');
    }
    assert.equal(reload('#ff00'), undefined);
});

test('per-region stacks use the colors a Stack Matrix measured', () => {
    const swatches = ['#101010', '#C01010', '#1070A0', '#F4F4F4', '#808080'].map((hex) => ({
        hex,
        count: 10,
    }));
    const board = buildStackMatrixCalibration(
        LONG,
        {
            layerHeight: LAYER_HEIGHT,
            firstLayerHeight: FIRST_LAYER,
            stackLayerCount: 2,
            maximumSamples: 64,
            backingFilamentId: 'black',
        } as Parameters<typeof buildStackMatrixCalibration>[1],
        '2026-08-07T10:00:00.000Z'
    );
    // The board printed lighter than predicted.
    const lighter = (value: number) => Math.min(255, value + 45);
    const measured = completeStackMatrixCalibration(
        board,
        board.samples.map(({ predictedColor: { rgb } }): [number, number, number] => [
            lighter(rgb[0]),
            lighter(rgb[1]),
            lighter(rgb[2]),
        ]),
        'matrix.jpg',
        true,
        '2026-08-07T11:00:00.000Z'
    );
    const { finalStack } = generateAutoLayers(LONG, swatches, LAYER_HEIGHT, FIRST_LAYER);
    const appearanceModel = fitAppearanceRankModel(
        {
            schemaVersion: 1,
            proofs: [],
            viewingSessions: [],
            targetJudgments: [],
            stackMatrices: [measured],
        } as unknown as Parameters<typeof fitAppearanceRankModel>[0],
        {
            filamentProfileFingerprint: fingerprintAppearanceFilaments(LONG),
            filaments: LONG,
            layerHeight: LAYER_HEIGHT,
            firstLayerHeight: FIRST_LAYER,
            transitionOpacity: finalStack.settings.transitionOpacity,
        } as Parameters<typeof fitAppearanceRankModel>[1]
    );
    assert.ok(appearanceModel.empiricalLuts.length > 0);
    const plan = (filaments: Filament[]) =>
        planRegionStacks({
            result: { finalStack: { ...finalStack, appearanceModel } },
            filaments,
            alignment: 'bottom',
        });
    assert.deepEqual(plan(SHORT), plan(LONG));
});

test('light passes through a filament the same way, so Auto-paint plans the same print', () => {
    SHORT.forEach((filament, index) => {
        assert.deepEqual(channelHds(filament), channelHds(LONG[index]));
        assert.deepEqual(
            channelHdsForSubstrate(filament, '#000'),
            channelHdsForSubstrate(LONG[index], '#000000')
        );
    });
    const swatches = ['#101010', '#C01010', '#1070A0', '#F4F4F4', '#808080'].map((hex) => ({
        hex,
        count: 10,
    }));
    const plan = (filaments: Filament[], enhanced: boolean) => {
        const result = generateAutoLayers(
            filaments,
            swatches,
            LAYER_HEIGHT,
            FIRST_LAYER,
            undefined,
            enhanced
        );
        return result.finalStack!.layers;
    };
    for (const enhanced of [false, true]) {
        assert.deepEqual(plan(SHORT, enhanced), plan(LONG, enhanced));
    }
});

test('a calibration belongs to both spellings of its color and survives a reload', () => {
    const measure = (filamentColor: string, baseColor: string) => {
        const result = computeFrontlitCalibration({
            filamentColor,
            baseColor,
            opacityLayers: 7,
            layerHeight: 0.08,
            firstLayerHeight: 0.2,
        });
        assert.ok(result.ok, filamentColor);
        return result.calibration;
    };
    const long = measure('#ff0000', '#000000');
    const short = measure('#f00', '#000');
    assert.deepEqual(short.td, long.td);

    for (const calibration of [long, short]) {
        for (const [color, other] of [
            ['#f00', '#ff0000'],
            ['#ff0000', '#f00'],
        ]) {
            const filament = { id: 'red', color, td: calibration.tdSingleValue, calibration };
            assert.ok(activeFrontlitCalibration(filament), color);
            // Changing only the spelling keeps the measured hiding distance.
            const update = colorEditUpdateForFilament(filament, other);
            assert.deepEqual(update, { color: other, td: calibration.tdSingleValue });
            assert.ok(activeFrontlitCalibration({ ...filament, ...update }));
            const loaded = sanitizeProfileFilament(JSON.parse(JSON.stringify(filament)));
            assert.equal(loaded?.color, color);
            assert.equal(loaded?.calibration?.filamentColor, calibration.filamentColor);
        }
        const edited = { id: 'red', color: '#f01', td: 0.3, calibration };
        assert.equal(activeFrontlitCalibration(edited), undefined);
    }

    // Records from before the color was stored get it on load, and must load again after saving.
    const legacy = { ...long, filamentColor: undefined };
    const once = sanitizeProfileFilament({
        id: 'red',
        color: '#f00',
        td: 0.3,
        calibration: legacy,
    });
    assert.equal(once?.calibration?.filamentColor, '#f00');
    assert.ok(sanitizeProfileFilament(JSON.parse(JSON.stringify(once)))?.calibration);
});

test('imports take short codes and profiles keep them as written', () => {
    const csv = (color: string) =>
        parseHueForgeCSV(`Brand,Name,Color,TD,Uuid\nAcme,Red,${color},3,red`)?.[0].filaments;
    assert.equal(csv('#f00')?.length, 1);
    assert.deepEqual(csv('#f00'), csv('#ff0000'));

    const incoming = {
        id: 'p',
        name: 'P',
        version: 3,
        filaments: SHORT,
        createdAt: 1,
        updatedAt: 1,
    };
    const { profiles } = importProfiles([], [incoming]);
    assert.deepEqual(
        profiles[0].filaments.map(({ color }) => color),
        SHORT.map(({ color }) => color)
    );
});

test('--filaments finds a color in either spelling', () => {
    const profile = (filaments: Filament[]) => ({
        ...{ id: 'p', name: 'P', version: 3, createdAt: 1, updatedAt: 1 },
        filaments,
    });
    for (const filaments of [SHORT, LONG]) {
        for (const item of ['#f00', '#FF0000', 'ff0000']) {
            assert.deepEqual(
                selectFilaments(profile(filaments), [item]).map(({ id }) => id),
                ['red'],
                `${item} in ${filaments[1].color}`
            );
        }
    }
    // Without a `#`, three letters are a name first, and a color only when nothing has that name.
    for (const color of ['#fab', '#ffaabb']) {
        for (const [name, chosen] of [
            ['Fab', 'black'],
            ['Black', 'red'],
        ]) {
            const filaments = [
                { ...LONG[0], name },
                { ...LONG[1], color },
            ];
            assert.deepEqual(
                selectFilaments(profile(filaments), ['fab']).map(({ id }) => id),
                [chosen],
                `${name}, ${color}`
            );
        }
    }
});
