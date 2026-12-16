import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ENGLISH_PRINTING } from '../cli/instructions.ts';
import { computeFrontlitCalibration, confidenceLabelMessage } from '../src/lib/calibration.ts';
import type { ColorSeparationReport } from '../src/lib/autoPaint.ts';
import {
    colorSeparationStatusMessages,
    formatColorSeparationStatus,
} from '../src/lib/colorSeparationStatus.ts';
import { englishT, formatEnglishMessage, i18n } from '../src/lib/i18n.ts';
import {
    isMessageCode,
    messageCode,
    renderMessage,
    type MessageTranslator,
} from '../src/lib/messageCode.ts';
import { translateMessage } from '../src/lib/runtimeMessages.ts';
import {
    buildPrintInstructionsText,
    type PrintInstructionsTextOptions,
} from '../src/lib/swapPlan.ts';
import type { MessageCode, Swatch } from '../src/types/index.ts';
import { buildPaletteProofSnapshot } from './helpers/paletteProofFixture.ts';
import { withViteTestServer } from './helpers/viteModule.ts';

const LOCALES = ['bn', 'de', 'es', 'fr', 'hi', 'it', 'ja', 'pt-PT', 'ro', 'uk', 'zh-CN'];
const NAMESPACES = ['messages', 'printing', 'calibration'];

const swatch = (hex: string): Swatch => ({ hex, a: 255, count: 1 });
const baseLayer = { filamentId: 'white', hex: '#F5F5F5', name: 'White', thickness: 0.16 };
const filler = { filamentId: 'gray', hex: '#808080', name: 'Gray', startLayer: 2 };

const printCases: Record<string, PrintInstructionsTextOptions> = {
    manual: {
        swapPlan: [
            { type: 'start', swatch: swatch('#112233') },
            { type: 'swap', swatch: swatch('#445566'), layer: 3, height: 0.44 },
        ],
        layerHeight: 0.12,
        firstLayerHeight: 0.2,
        smoothMeshingStrength: 'medium',
        baseLayer,
    },
    single: {
        swapPlan: [{ type: 'start', swatch: swatch('#112233') }],
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
    },
    flatFaceDown: {
        swapPlan: [],
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
        flatPaint: true,
        filler: {
            ...filler,
            summary: { filamentId: 'gray', share: 0.25, alsoVisible: false },
        },
    },
    flatFaceUp: {
        swapPlan: [],
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
        flatPaint: true,
        flatPaintFaceUp: true,
    },
    regionStacks: { swapPlan: [], layerHeight: 0.08, firstLayerHeight: 0.16, regionStacks: true },
    pendingMultiHead: {
        swapPlan: [],
        multiHeadMode: true,
        layerHeight: 0.12,
        firstLayerHeight: 0.2,
        filler,
    },
};

function separationReport(overrides: Partial<ColorSeparationReport> = {}): ColorSeparationReport {
    return {
        requestedColorCount: 8,
        printableColorCount: 12,
        assignedDistinctColorCount: 7,
        uniquelyPreservedWithinThresholdCount: 6,
        unacceptableColorCount: 0,
        mappedWithinThresholdCount: 6,
        overThresholdColorCount: 0,
        unmappedColorCount: 2,
        reusedPrintableColorCount: 0,
        maximumDeltaE: 3,
        maximumPreservedDeltaE: Number.NaN,
        preservedTargetWeight: 1,
        preservedWeightedMeanDeltaE: 1,
        mergedColorCount: 3,
        maximumAllowedDeltaE: 2.5,
        satisfied: false,
        ...overrides,
    };
}

function calibrationErrors(): MessageCode[] {
    const base = { filamentColor: '#ff0000', layerHeight: 0.08, firstLayerHeight: 0.16 };
    const inputs = [
        { ...base, reads: [] },
        { ...base, reads: [{ baseColor: 'not a color', opacityLayers: 3 }] },
        { ...base, opacityLayers: 0, baseColor: '#000000' },
        { ...base, layerHeight: 0, opacityLayers: 4, baseColor: '#000000' },
        { ...base, firstLayerHeight: -1, opacityLayers: 4, baseColor: '#000000' },
        { ...base, filamentColor: '#000000', opacityLayers: 4, baseColor: '#000000' },
    ];
    return inputs.map((input) => {
        const result = computeFrontlitCalibration(input);
        assert.equal(result.ok, false);
        return (result as { ok: false; error: MessageCode }).error;
    });
}

/** Every message the migrated producers give, in English, with the keys they used. */
function englishMessages(): { keys: Set<string>; texts: string[]; codes: MessageCode[] } {
    const keys = new Set<string>();
    const recording: MessageTranslator = (key, params) => {
        keys.add(key);
        return englishT(key, params);
    };
    const codes = [
        ...colorSeparationStatusMessages(separationReport(), 2),
        ...colorSeparationStatusMessages(
            separationReport({ mergedColorCount: 1, unmappedColorCount: 1 }),
            1
        ),
        ...colorSeparationStatusMessages(
            separationReport({ maximumPreservedDeltaE: 2.5, mergedColorCount: 0 })
        ),
        ...[0, 0.6, 0.8, 1].map(confidenceLabelMessage),
        ...calibrationErrors(),
    ];
    const texts = [
        ...Object.values(printCases).map((options) =>
            buildPrintInstructionsText(options, { t: recording })
        ),
        ...codes.map((code) => renderMessage(code, recording)),
    ];
    return { keys, texts, codes };
}

function catalogValue(language: string, key: string): unknown {
    const [namespace, path] = key.split(':');
    const catalog = JSON.parse(
        readFileSync(`src/locales/${language}/${namespace}.json`, 'utf8')
    ) as Record<string, unknown>;
    return path
        .split('.')
        .reduce<unknown>(
            (node, part) =>
                node && typeof node === 'object'
                    ? (node as Record<string, unknown>)[part]
                    : undefined,
            catalog
        );
}

test('message codes: a code carries a namespace-qualified key and renders nested values', () => {
    const code = messageCode('messages:separation.worst', {
        error: messageCode('messages:separation.unavailable'),
    });
    assert.ok(isMessageCode(code));
    assert.ok(!isMessageCode('worst preserved ΔE unavailable'));
    assert.deepEqual(messageCode('messages:confidence.good'), { key: 'messages:confidence.good' });
    assert.equal(formatEnglishMessage(code), 'worst preserved ΔE unavailable');
    assert.equal(formatEnglishMessage('Plain OS error'), 'Plain OS error');
    assert.equal(
        formatEnglishMessage(
            messageCode('messages:instructions.swapStep', {
                step: 2,
                color: '#445566',
                layer: 3,
                height: '0.440',
            })
        ),
        '2. Swap to #445566 at layer 3 (~0.440 mm)'
    );
});

test('message codes: every key the migrated producers use exists in English and every locale', () => {
    const { keys } = englishMessages();
    assert.ok(keys.size > 20, `recorded ${keys.size} keys`);
    for (const key of keys) {
        assert.ok(NAMESPACES.includes(key.split(':')[0]), `${key} is namespace-qualified`);
        const plural = (language: string) =>
            catalogValue(language, `${key}_other`) ?? catalogValue(language, key);
        assert.equal(typeof plural('en'), 'string', `en: ${key}`);
        for (const language of LOCALES) {
            assert.equal(typeof plural(language), 'string', `${language}: ${key}`);
        }
    }
});

test('message codes: values are interpolated in English and every locale', async () => {
    const { texts, codes } = englishMessages();
    for (const text of texts) assert.doesNotMatch(text, /\{\{|messages:|printing:/);
    for (const language of LOCALES) {
        for (const namespace of NAMESPACES) {
            i18n.addResourceBundle(
                language,
                namespace,
                JSON.parse(readFileSync(`src/locales/${language}/${namespace}.json`, 'utf8')),
                true,
                true
            );
        }
    }
    try {
        for (const language of LOCALES) {
            await i18n.changeLanguage(language);
            const t = i18n.getFixedT(language) as unknown as MessageTranslator;
            for (const [name, options] of Object.entries(printCases)) {
                const text = buildPrintInstructionsText(options, { t });
                assert.doesNotMatch(text, /\{\{|messages:|printing:/, `${language} ${name}`);
                assert.notEqual(text, buildPrintInstructionsText(options, ENGLISH_PRINTING));
            }
            for (const code of codes) {
                const text = translateMessage(code);
                assert.doesNotMatch(text, /\{\{|messages:/, `${language} ${code.key}`);
            }
            const status = formatColorSeparationStatus(separationReport(), 2, t);
            for (const value of ['6', '8', '2.5', '12']) assert.ok(status.includes(value), status);
        }
    } finally {
        await i18n.changeLanguage('en');
    }
});

test('message codes: the command line prints the same English as before', () => {
    assert.equal(
        buildPrintInstructionsText(printCases.manual, ENGLISH_PRINTING),
        [
            '3D Print Instructions',
            '---------------------',
            'Layer height: 0.120 mm',
            'First layer height: 0.200 mm',
            'Smooth Meshing: Medium',
            'Recommended: Layer loops: 1; Infill: 100%',
            '',
            'Start with color: #112233',
            '',
            'Color swap plan:',
            '1. Start with #112233',
            '2. Swap to #445566 at layer 3 (~0.440 mm)',
            '',
            'Base layer:',
            '- White prints the 0.16 mm base layer under the whole model.',
            '',
            'Notes: Heights are approximate. Confirm in slicer before printing.',
            '',
            '---------------------',
            'Made with Kromacut by vycdev!',
        ].join('\n')
    );
    assert.equal(
        buildPrintInstructionsText(printCases.flatFaceUp, ENGLISH_PRINTING)
            .split('\n')
            .slice(7, 13)
            .join('\n'),
        [
            'Flat Paint mode (face-up, no clear layer):',
            '- Export as 3MF: the model contains one object per filament.',
            '- Assign each object to its filament in the slicer (multi-material printer required).',
            '- No clear/transparent carrier is included.',
            '- Print as-is and face-up. Do not mirror the model in the slicer.',
            '- The artwork is exposed on the top surface.',
        ].join('\n')
    );
    assert.match(
        buildPrintInstructionsText(printCases.single, ENGLISH_PRINTING),
        /Color swap plan:\n- No swaps — only one color configured\./
    );
    assert.equal(
        formatColorSeparationStatus(separationReport(), 2, englishT),
        '6/8 colors preserved within ΔE 2.5 · 3 colors dropped and merged into preserved colors · 7 printable surface colors used from 12 available · 2 image colors have no printable mapping · worst preserved ΔE unavailable · 2 additional filament runs used'
    );
    assert.deepEqual(calibrationErrors().map(formatEnglishMessage), [
        'Enter at least one opacity read.',
        'Each opacity read needs a valid base color and layer count.',
        // A zero layer count fails read validation before the layer count check.
        'Each opacity read needs a valid base color and layer count.',
        'Layer height must be a positive number.',
        'First-layer height must be a positive number.',
        'Too little contrast with one selected base to calibrate. Pick a base with stronger contrast for this filament.',
    ]);
    assert.deepEqual(
        [0, 0.6, 0.8, 1].map((value) => formatEnglishMessage(confidenceLabelMessage(value))),
        ['Low', 'Fair', 'Good', 'Excellent']
    );
});

test('message codes: Palette Proof instructions keep their English text and translate the head schedule', async () => {
    await withViteTestServer(async (server) => {
        const { buildPaletteProofSpec } = (await server.ssrLoadModule(
            '/src/lib/paletteProof.ts'
        )) as typeof import('../src/lib/paletteProof.ts');
        const { buildPaletteProofPrintInstructions } = (await server.ssrLoadModule(
            '/src/lib/paletteProofExport.ts'
        )) as typeof import('../src/lib/paletteProofExport.ts');
        const proofI18n = (
            (await server.ssrLoadModule('/src/lib/i18n.ts')) as typeof import('../src/lib/i18n.ts')
        ).i18n;
        const snapshot = buildPaletteProofSnapshot(6, 4);
        const spec = buildPaletteProofSpec(snapshot);
        const english = buildPaletteProofPrintInstructions(snapshot, spec, 2).split('\n');
        assert.deepEqual(english.slice(0, 6), [
            'Kromacut Palette Proof Print Instructions',
            '------------------------------------------',
            `Proof ID: ${spec.id}`,
            `Final stack: ${snapshot.fingerprint}`,
            'Target color source: Original image',
            'Coupon size: 44.0 x 36.0 mm',
        ]);
        assert.ok(english.includes('1. Start with #003cb4 (filament-0) at layer 1.'));
        assert.ok(
            english.includes('2. Change to #2f5bc7 (filament-1) before layer 2 at Z 0.160 mm.')
        );
        assert.ok(english.includes('Head schedule (2 heads):'));
        assert.ok(english.includes('Before printing, load:'));
        assert.ok(english.includes('- A1: foundation margin, prefix 1, incumbent'));
        assert.ok(english.some((line) => /^- B1: matrix cell B1, prefix 2, /.test(line)));
        for (const namespace of NAMESPACES) {
            proofI18n.addResourceBundle(
                'de',
                namespace,
                JSON.parse(readFileSync(`src/locales/de/${namespace}.json`, 'utf8')),
                true,
                true
            );
        }
        await proofI18n.changeLanguage('de');
        try {
            const german = buildPaletteProofPrintInstructions(snapshot, spec, 2);
            assert.ok(german.includes('Druckkopfplan (2 Druckköpfe):'));
            assert.doesNotMatch(german, /Druckkopf schedule|\{\{|messages:/);
        } finally {
            await proofI18n.changeLanguage('en');
        }
    });
});
