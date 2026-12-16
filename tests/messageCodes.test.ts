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
import { importSummaryMessage } from '../src/lib/importSummary.ts';
import { meshStepLabel } from '../src/lib/meshing.ts';
import { exportModelTo3MFBlob } from '../src/lib/export3mf.ts';
import { exportModelToStlBlob } from '../src/lib/exportStl.ts';
import {
    isMessageCode,
    messageCode,
    messageList,
    renderMessage,
    type MessageTranslator,
} from '../src/lib/messageCode.ts';
import {
    englishMessageText,
    errorFromWorker,
    errorMessage,
    MessageError,
    workerErrorFields,
} from '../src/lib/messageError.ts';
import { translateMessage, translateRuntimeMessage } from '../src/lib/runtimeMessages.ts';
import { buildStackMatrixCalibration } from '../src/lib/stackMatrixCalibration.ts';
import { createProjectiveMapper } from '../src/lib/stackMatrixPhotoAlignment.ts';
import {
    buildPrintInstructionsText,
    type PrintInstructionsTextOptions,
} from '../src/lib/swapPlan.ts';
import type { MessageCode, RuntimeMessage, Swatch } from '../src/types/index.ts';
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
            '3D print instructions',
            '---------------------',
            'Layer height: 0.120 mm',
            'First layer height: 0.200 mm',
            'Smooth meshing: Medium',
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
            'Kromacut Palette Proof print instructions',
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

/** Every leaf key of the English messages catalog, with plural forms folded into the base key. */
function messagesCatalogKeys(): { key: string; slots: string[]; plural: boolean }[] {
    const catalog = JSON.parse(readFileSync('src/locales/en/messages.json', 'utf8')) as Record<
        string,
        unknown
    >;
    const keys = new Map<string, { key: string; slots: string[]; plural: boolean }>();
    const walk = (node: Record<string, unknown>, path: string) => {
        for (const [name, value] of Object.entries(node)) {
            const key = path ? `${path}.${name}` : name;
            if (value && typeof value === 'object') {
                walk(value as Record<string, unknown>, key);
                continue;
            }
            const plural = /_(one|other)$/.test(key);
            const base = `messages:${key.replace(/_(one|other)$/, '')}`;
            const slots = [...String(value).matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]);
            const entry = keys.get(base) ?? { key: base, slots: [], plural };
            entry.slots = [...new Set([...entry.slots, ...slots])];
            entry.plural ||= plural;
            keys.set(base, entry);
        }
    };
    walk(catalog, '');
    return [...keys.values()];
}

test('message errors: catalog English without i18next matches englishT for every messages key', () => {
    const entries = messagesCatalogKeys();
    assert.ok(entries.length > 200, `${entries.length} keys`);
    for (const { key, slots, plural } of entries) {
        const counts = plural ? [1, 2, 0] : [7];
        for (const count of counts) {
            const params = Object.fromEntries(
                slots.map((slot, index) => [slot, slot === 'count' ? count : `v${index}`])
            );
            if (plural) params.count = count;
            const code = messageCode(key, slots.length || plural ? params : undefined);
            assert.equal(englishMessageText(code), formatEnglishMessage(code), key);
        }
    }
});

test('message errors: a MessageError keeps its code and English text across a worker message', () => {
    const error = new MessageError('messages:matrix.invalidThickness', { layers: 64 });
    assert.equal(
        error.message,
        'Choose a maximum recipe thickness between one and 64 regular print layers.'
    );
    assert.deepEqual(errorMessage(error), {
        key: 'messages:matrix.invalidThickness',
        params: { layers: 64 },
    });
    assert.equal(errorMessage(new Error('Disk full')), 'Disk full');
    assert.equal(errorMessage('thrown text'), 'thrown text');
    const fallback = messageCode('calibration:runtime.proofExportFailed');
    assert.equal(errorMessage(42, fallback), fallback);
    assert.equal(errorMessage(new Error('Disk full'), fallback), 'Disk full');

    // What a worker posts survives structured cloning and is rebuilt with its code.
    const posted = structuredClone(workerErrorFields(error));
    const rebuilt = errorFromWorker(posted);
    assert.ok(rebuilt instanceof MessageError);
    assert.equal(rebuilt.message, error.message);
    assert.deepEqual(errorMessage(rebuilt), error.code);
    const plain = errorFromWorker(structuredClone(workerErrorFields(new RangeError('Too big'))));
    assert.ok(!(plain instanceof MessageError));
    assert.equal(errorMessage(plain), 'Too big');
    assert.deepEqual(workerErrorFields('odd'), { error: 'odd' });
});

test('message errors: lib errors keep the English the command line printed before', () => {
    const filaments = [
        { id: 'black', color: '#101010', td: 0.45, name: 'Black' },
        { id: 'white', color: '#f4f2ea', td: 1.2, name: 'White' },
    ];
    const options = {
        layerHeight: 0.04,
        firstLayerHeight: 0.1,
        maximumRecipeThickness: 0.4,
        maximumSamples: 16,
        backingFilamentId: 'black',
    };
    const failure = (run: () => unknown): MessageError => {
        try {
            run();
        } catch (error) {
            assert.ok(error instanceof MessageError, String(error));
            return error;
        }
        assert.fail('expected a MessageError');
    };
    const cases: [MessageError, string, string][] = [
        [
            failure(() => buildStackMatrixCalibration(filaments.slice(0, 1), options)),
            'messages:matrix.filamentsRequired',
            'Select at least two filaments for a Stack Matrix',
        ],
        [
            failure(() =>
                buildStackMatrixCalibration(filaments, { ...options, maximumSwapCycles: 1.5 })
            ),
            'messages:matrix.invalidBudget',
            'Choose a whole-number swap-cycle budget of zero or more, or leave it unlimited.',
        ],
        [
            failure(() => createProjectiveMapper([{ x: 0, y: 0 }])),
            'messages:matrix.pickCorners',
            'Pick all four Stack Matrix corner markers',
        ],
    ];
    for (const [error, key, english] of cases) {
        assert.equal(error.code.key, key);
        assert.equal(error.message, english);
    }

    const details = messageList(
        [messageCode('messages:proof.gap'), messageCode('messages:proof.columnRows', { id: 'C1' })],
        '; '
    );
    assert.equal(
        new MessageError('messages:proof.invalidSpecification', { details }).message,
        'Invalid Palette Proof specification: layout gap is inconsistent; column C1 does not contain the resolved row count'
    );
    assert.equal(
        new MessageError('messages:model.incompleteSeparation', {
            requested: 8,
            limit: 2.5,
            preserved: 6,
            merged: 2,
            error: messageCode('messages:separation.unavailable'),
        }).message,
        'Could not uniquely preserve all 8 image colors within ΔE 2.5. 6 can be preserved; 2 would be dropped and merged. Worst preserved ΔE unavailable. Raise the Unique-match limit if less accurate matches are acceptable, increase Max height or the total repeat limit, add a filament, or reduce the 2D palette.'
    );
});

test('message codes: build steps and export errors keep their English', async () => {
    // The smooth mesher's stages were the greedy text with "mesh" read as "smooth mesh".
    for (const stage of ['rectangles', 'caps', 'collectWalls', 'walls'] as const) {
        assert.equal(
            formatEnglishMessage(meshStepLabel('smooth', stage)),
            formatEnglishMessage(meshStepLabel('greedy', stage)).replace('mesh', 'smooth mesh')
        );
    }
    assert.equal(
        formatEnglishMessage(meshStepLabel('greedy', 'complete')),
        'Mesh geometry complete'
    );
    assert.equal(
        formatEnglishMessage(meshStepLabel('smooth', 'complete')),
        'Smooth mesh geometry complete'
    );
    const label = messageCode('printing:runtime.selectingPixels');
    assert.equal(
        formatEnglishMessage(
            messageCode('printing:runtime.layerProgress', { layer: 2, total: 9, label })
        ),
        'Layer 2 of 9: Selecting active pixels'
    );
    assert.equal(
        formatEnglishMessage(
            messageCode('printing:runtime.regionStackPartProgress', {
                part: 1,
                total: 3,
                label: meshStepLabel('smooth', 'caps'),
            })
        ),
        'Region stack mesh part 1 of 3: Building smooth mesh caps'
    );
    const failure = async (run: () => Promise<unknown>): Promise<MessageError> => {
        try {
            await run();
        } catch (error) {
            assert.ok(error instanceof MessageError, String(error));
            return error;
        }
        assert.fail('expected a MessageError');
    };
    const metadata = (...names: string[]) => ({
        metadataFiles: names.map((name) => ({
            name,
            contentType: name.includes('.') ? 'text/plain' : 'bad',
            content: '',
        })),
    });
    const triangle = { positions: new Float32Array(9), indices: [0, 1, 2] };
    const cases: [MessageError, string, string][] = [
        [
            await failure(() => exportModelToStlBlob({ meshes: [] })),
            'messages:files.noStlMeshes',
            'No meshes found to export',
        ],
        [
            await failure(() => exportModelTo3MFBlob({ meshes: [] })),
            'messages:files.noMeshes',
            'No meshes to export',
        ],
        [
            await failure(() => exportModelTo3MFBlob({ meshes: [] }, metadata('../x.txt'))),
            'messages:files.metadataFilename',
            'Invalid 3MF metadata filename: ../x.txt',
        ],
        [
            await failure(() => exportModelTo3MFBlob({ meshes: [] }, metadata('plain'))),
            'messages:files.metadataType',
            'Invalid 3MF metadata content type: bad',
        ],
        [
            await failure(() => exportModelTo3MFBlob({ meshes: [] }, metadata('a.txt', 'a.txt'))),
            'messages:files.metadataDuplicate',
            'Duplicate 3MF metadata filename: a.txt',
        ],
        [
            await failure(() => exportModelTo3MFBlob({ meshes: [] }, metadata('kromacut.config'))),
            'messages:files.metadataReserved',
            'Reserved 3MF metadata filename: kromacut.config',
        ],
        [
            await failure(() =>
                exportModelTo3MFBlob({ meshes: [{ ...triangle, exportGroup: 'g1' }] })
            ),
            'messages:files.groupColorMissing',
            'Export group "g1" is missing kromacutFilamentHex',
        ],
        [
            await failure(() =>
                exportModelTo3MFBlob({
                    meshes: [
                        { ...triangle, exportGroup: 'g1', filamentHex: '#111111' },
                        { ...triangle, exportGroup: 'g1', filamentHex: '#222222' },
                    ],
                })
            ),
            'messages:files.groupColorsMixed',
            'Export group "g1" contains multiple filament colors',
        ],
    ];
    for (const [error, key, english] of cases) {
        assert.equal(error.code.key, key);
        assert.equal(error.message, english);
    }
    assert.equal(
        new MessageError('messages:model.topology').message,
        'Unable to triangulate a smoothed cap without breaking topology'
    );
    assert.equal(
        new MessageError('messages:model.flatPaintTopology', { x: 4, y: 7 }).message,
        'Unable to triangulate a Flat Paint cap at pixel (4, 7) without breaking topology'
    );
});

test('message codes: import summaries keep their English and fall back to the empty message', () => {
    const none = messageCode('messages:profiles.none');
    const summary = importSummaryMessage(
        { imported: [1, 2], overwritten: [1], skipped: [1, 2, 3], renamed: [1] },
        none
    );
    assert.equal(
        formatEnglishMessage(summary),
        '2 imported, 1 overwritten, 3 skipped (duplicates), 1 renamed'
    );
    assert.equal(
        formatEnglishMessage(
            importSummaryMessage({ imported: [], overwritten: [], skipped: [], renamed: [1] }, none)
        ),
        '1 renamed'
    );
    assert.equal(
        importSummaryMessage({ imported: [], overwritten: [], skipped: [], renamed: [] }, none),
        none
    );
});

/** Every 3D build step label: the build's own steps, and each mesher stage inside a layer or part. */
function buildStepCodes(): MessageCode[] {
    const progress = JSON.parse(readFileSync('src/locales/en/messages.json', 'utf8')).progress;
    const meshLabels: MessageCode[] = [
        ...(['greedy', 'smooth'] as const).flatMap((mesher) =>
            (['rectangles', 'caps', 'collectWalls', 'walls', 'complete'] as const).map((stage) =>
                meshStepLabel(mesher, stage)
            )
        ),
        ...Object.keys(progress as Record<string, string>)
            .filter((name) => name.startsWith('solid'))
            .map((name) => messageCode(`messages:progress.${name}`)),
        messageCode('printing:threeDView.generatingSmoothMesh'),
    ];
    const buildLabels = [
        'preparingMeshInputs',
        'mappingImageColors',
        'mappingImageLuminance',
        'readingImageLayers',
        'selectingPixels',
        'preparingPreview',
        'layerMeshComplete',
        'partMeshComplete',
    ].map((name) => messageCode(`printing:runtime.${name}`));
    const codes: MessageCode[] = [
        ...meshLabels,
        ...buildLabels,
        messageCode('printing:runtime.buildingLayer', { layer: 2, total: 5 }),
    ];
    for (const label of [...meshLabels, ...buildLabels]) {
        codes.push(
            messageCode('printing:runtime.layerProgress', { layer: 2, total: 5, label }),
            messageCode('printing:runtime.flatPaintPartProgress', { part: 2, total: 5, label }),
            messageCode('printing:runtime.regionStackPartProgress', { part: 2, total: 5, label })
        );
    }
    return codes;
}

/** Codes the hooks, components and lib errors now hand to the UI, one per message shape. */
function migratedCodes(): RuntimeMessage[] {
    const codes: RuntimeMessage[] = [];
    for (const { key, slots, plural } of messagesCatalogKeys()) {
        const section = key.split(':')[1].split('.')[0];
        if (
            ![
                'progress',
                'files',
                'model',
                'matrix',
                'proof',
                'profiles',
                'palettes',
                'import',
                'performance',
                'workers',
            ].includes(section)
        ) {
            continue;
        }
        const params = Object.fromEntries(
            slots.map((slot) => [
                slot,
                ['count', 'layers', 'pass', 'x', 'y'].includes(slot) ? 3 : 'Low',
            ])
        );
        if (plural) params.count = 3;
        codes.push(messageCode(key, slots.length || plural ? params : undefined));
    }
    const runtime = JSON.parse(readFileSync('src/locales/en/calibration.json', 'utf8')).runtime;
    for (const name of Object.keys(runtime as Record<string, string>)) {
        const key = `calibration:runtime.${name.replace(/_(one|other)$/, '')}`;
        codes.push(messageCode(key, { count: 2, color: '#AABBCC', error: 'disk full' }));
    }
    codes.push(
        importSummaryMessage(
            { imported: [1], overwritten: [1, 2], skipped: [], renamed: [1] },
            messageCode('messages:profiles.none')
        ),
        messageCode('messages:proof.invalidSpecification', {
            details: messageList(
                [
                    messageCode('messages:proof.gap'),
                    messageCode('messages:proof.cellIds', { id: 'B2' }),
                ],
                '; '
            ),
        }),
        messageCode('calibration:runtime.proofTrackingFailed', {
            error: messageCode('messages:profiles.proofOwner'),
        }),
        messageCode('calibration:runtime.matrixPlanSessionOnly', {
            error: 'Not enough browser storage to retain this Stack Matrix',
        }),
        messageCode('printing:runtime.minimumValue', { minimum: 0.04 })
    );
    codes.push(...buildStepCodes());
    return codes;
}

test('message codes: migrated messages translate at least as fully as the English matcher did', async () => {
    const codes = migratedCodes();
    assert.ok(codes.length > 180, `${codes.length} codes`);
    for (const language of LOCALES) {
        for (const namespace of [...NAMESPACES, 'common', 'workspace']) {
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
            for (const code of codes) {
                const translated = translateMessage(code);
                const label = `${language} ${JSON.stringify(code).slice(0, 80)}`;
                assert.doesNotMatch(translated, /\{\{|messages:|calibration:|printing:/, label);
                // The matcher read the English text back into the same key and values.
                assert.equal(
                    translated,
                    translateRuntimeMessage(formatEnglishMessage(code)),
                    label
                );
            }
        }
    } finally {
        await i18n.changeLanguage('en');
    }
});
