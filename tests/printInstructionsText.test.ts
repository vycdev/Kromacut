import test from 'node:test';
import assert from 'node:assert/strict';
import { i18n } from '../src/lib/i18n.ts';
import { translateRuntimeMessage } from '../src/lib/runtimeMessages.ts';
import {
    buildPrintInstructionsText,
    type PrintInstructionsTextOptions,
} from '../src/lib/swapPlan.ts';
import { ENGLISH_PRINTING } from '../cli/instructions.ts';
import type { Swatch } from '../src/types/index.ts';

const swatch = (hex: string): Swatch => ({ hex, a: 255, count: 1 });

const cases: Record<string, PrintInstructionsTextOptions> = {
    manual: {
        swapPlan: [
            { type: 'start', swatch: swatch('#112233') },
            { type: 'swap', swatch: swatch('#445566'), layer: 3, height: 0.44 },
        ],
        layerHeight: 0.12,
        firstLayerHeight: 0.2,
        smoothMeshingStrength: 'medium',
    },
    flatPaint: { swapPlan: [], layerHeight: 0.08, firstLayerHeight: 0.16, flatPaint: true },
    regionStacks: { swapPlan: [], layerHeight: 0.08, firstLayerHeight: 0.16, regionStacks: true },
    multiHead: {
        swapPlan: [],
        multiHeadMode: true,
        multiHeadPlan: [
            {
                startLayer: 1,
                isPrePrint: true,
                swapCount: 0,
                nozzles: [
                    {
                        nozzle: 1,
                        filamentId: 'a',
                        filamentName: 'Black',
                        filamentHex: '#000000',
                        changed: false,
                    },
                    {
                        nozzle: 2,
                        filamentId: '',
                        filamentName: '',
                        filamentHex: '#000000',
                        changed: false,
                        empty: true,
                    },
                ],
            },
            {
                startLayer: 9,
                swapCount: 1,
                nozzles: [
                    {
                        nozzle: 1,
                        filamentId: 'a',
                        filamentName: 'Black',
                        filamentHex: '#000000',
                        changed: false,
                    },
                    {
                        nozzle: 2,
                        filamentId: 'b',
                        filamentName: 'White',
                        filamentHex: '#FFFFFF',
                        changed: true,
                    },
                ],
            },
        ] as PrintInstructionsTextOptions['multiHeadPlan'],
        layerHeight: 0.12,
        firstLayerHeight: 0.2,
    },
    pendingMultiHead: {
        swapPlan: [],
        multiHeadMode: true,
        layerHeight: 0.12,
        firstLayerHeight: 0.2,
    },
};

test('print instructions: the app translator and the command line give the same English text', async () => {
    await i18n.changeLanguage('en');
    const appTranslator = {
        t: i18n.getFixedT('en', 'printing') as (
            key: string,
            values?: Record<string, string | number>
        ) => string,
        translate: translateRuntimeMessage,
    };
    for (const [name, options] of Object.entries(cases)) {
        const app = buildPrintInstructionsText(options, appTranslator);
        const cli = buildPrintInstructionsText(options, ENGLISH_PRINTING);
        assert.equal(cli, app, name);
        assert.doesNotMatch(
            app,
            /printing:|multiHead\.|printSettingsCard\./,
            `${name}: every key resolves`
        );
    }
    const manual = buildPrintInstructionsText(cases.manual, ENGLISH_PRINTING);
    assert.match(manual, /Smooth Meshing: Medium/);
    assert.match(manual, /2\. Swap to #445566 at layer 3 \(~0\.440 mm\)/);
    const multi = buildPrintInstructionsText(cases.multiHead, ENGLISH_PRINTING);
    assert.match(multi, /Head Schedule/);
    assert.match(multi, /Head 2: White ← swap/);
    assert.match(multi, /Head 2: EMPTY/);
});

test('print instructions: a pending multi-head build still lists the base layer and filler', () => {
    // The panel shows the Base layer and Filler boxes in every mode, including while the
    // multi-head schedule waits for a build; the copied text has to match.
    const text = buildPrintInstructionsText(
        {
            swapPlan: [],
            multiHeadMode: true,
            multiHeadPlan: null,
            layerHeight: 0.08,
            firstLayerHeight: 0.16,
            baseLayer: { filamentId: 'white', hex: '#F5F5F5', name: 'White', thickness: 0.16 },
            filler: { filamentId: 'gray', hex: '#808080', name: 'Gray', startLayer: 2 },
        },
        ENGLISH_PRINTING
    );
    assert.match(text, /Build 3D Model/);
    assert.match(text, /\nBase layer:\n- .*White/);
    assert.match(text, /\nFiller:\n- .*Gray/);
});
