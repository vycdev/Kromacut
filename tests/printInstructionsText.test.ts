import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { i18n } from '../src/lib/i18n.ts';
import {
    buildPrintInstructionsText,
    buildSwapPlan,
    type PrintInstructionsTextOptions,
} from '../src/lib/swapPlan.ts';
import { ENGLISH_PRINTING } from '../cli/instructions.ts';
import type { Swatch } from '../src/types/index.ts';
import { withViteTestServer } from './helpers/viteModule.ts';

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
    assert.match(manual, /Smooth meshing: Medium/);
    assert.match(manual, /2\. Swap to #445566 at layer 3 \(~0\.44 mm\)/);
    const multi = buildPrintInstructionsText(cases.multiHead, ENGLISH_PRINTING);
    assert.match(multi, /Head schedule/);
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
    assert.match(text, /Build 3D model/);
    assert.match(text, /\nBase layer:\n- .*White/);
    assert.match(text, /\nFiller:\n- .*Gray/);
});

/** Two whites under different names around a black, as Auto-paint can plan them. */
const sharedColor = {
    filaments: [
        { id: 'a', name: 'Matte white', color: '#FFFFFF', td: 0.5 },
        { id: 'b', name: 'Silk white', color: '#ffffff', td: 0.3 },
        { id: 'k', name: 'Black', color: '#111111', td: 0.1 },
    ],
    swapPlan: buildSwapPlan({
        colorOrder: [],
        colorSliceHeights: [],
        filtered: [],
        layerHeight: 0.1,
        slicerFirstLayerHeight: 0.2,
        paintMode: 'autopaint',
        autoPaintLayers: [
            { filamentId: 'b', filamentColor: '#ffffff', startHeight: 0, endHeight: 0.4 },
            { filamentId: 'k', filamentColor: '#111111', startHeight: 0.4, endHeight: 0.5 },
            { filamentId: 'a', filamentColor: '#FFFFFF', startHeight: 0.5, endHeight: 0.8 },
        ],
    }),
};

test('print instructions tell apart filaments that share a color', () => {
    const options = { ...sharedColor, layerHeight: 0.1, firstLayerHeight: 0.2 };
    const text = buildPrintInstructionsText(options, ENGLISH_PRINTING);
    assert.match(text, /Start with color: #ffffff \(Silk white\)/);
    assert.match(text, /1\. Start with #ffffff \(Silk white\)/);
    // A color only one filament has stays as it was.
    assert.match(text, /2\. Swap to #111111 at layer 4/);
    assert.match(text, /3\. Swap to #FFFFFF \(Matte white\) at layer 5/);
});

test('the Print Instructions card names the filament of each swap', async () => {
    const markup = await withViteTestServer(async (server) => {
        const { i18n: instance } = (await server.ssrLoadModule(
            '/src/lib/i18n.ts'
        )) as typeof import('../src/lib/i18n.ts');
        const { default: PrintInstructions } = (await server.ssrLoadModule(
            '/src/components/PrintInstructions.tsx'
        )) as { default: ComponentType<Record<string, unknown>> };
        return renderToStaticMarkup(
            createElement(
                I18nextProvider,
                { i18n: instance },
                createElement(PrintInstructions, {
                    ...sharedColor,
                    layerHeight: 0.1,
                    slicerFirstLayerHeight: 0.2,
                    // Names that read like tags or entities.
                    filaments: sharedColor.filaments.map((f) =>
                        f.id === 'a' ? { ...f, name: 'White <1> & "2" &lt;' } : f
                    ),
                    baseLayer: { filamentId: 'a', hex: '#ffffff', name: 'W <1>', thickness: 0.2 },
                    filler: { filamentId: 'k', hex: '#111111', name: 'B <0>x</0>' },
                    copied: false,
                    onCopy: () => {},
                })
            )
        );
    });
    const text = markup.replace(/<[^>]+>/g, '');
    assert.match(text, /Silk white #ffffff/);
    assert.match(text, /Swap to Black #111111/);
    assert.match(text, /Swap to White &lt;1&gt; &amp; &quot;2&quot; &amp;lt; #ffffff/);
    assert.match(text, /W &lt;1&gt; #ffffff prints the/);
    assert.match(text, /B &lt;0&gt;x&lt;\/0&gt; #111111/);
});
