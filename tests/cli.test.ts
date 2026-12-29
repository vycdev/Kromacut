/**
 * Integration tests for the headless command line (cli/). Commands run in-process through
 * runCli with captured streams; a few run through cli/kromacut.mjs to check real exit codes.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    chmodSync,
    lstatSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { runCli } from '../cli/main.ts';
import { EXIT_CODES } from '../cli/errors.ts';
import { decodeImageBytes, encodePng, type RgbaImage } from '../cli/image.ts';
import { inspect3mf, inspectStl, inspectTopology } from '../cli/meshReport.ts';
import { encodeProject, readProjectState } from '../src/lib/projectFile.ts';
import { areaFromMask } from '../src/lib/importantArea.ts';
import { exportCustomPaletteBlob } from '../src/lib/paletteManager.ts';
import { hexLuminance } from '../src/lib/colorUtils.ts';
import { applyImageStyle, type ImageStyle } from '../src/lib/imageStyles.ts';
import { resampleImage } from '../src/lib/resample.ts';
import {
    PLATE_SMALL_THUMBNAIL_PATH,
    PLATE_THUMBNAIL_PATH,
    SOURCE_IMAGE_PATH,
    THUMBNAIL_PATH,
} from '../src/lib/export3mf.ts';
import { unzipSync } from 'fflate';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const profilePath = join(repoRoot, 'tests/assets/filament-profiles/4_Colors.kapp');
let dir = '';

interface Run {
    code: number;
    stdout: string;
    stderr: string;
}

async function cli(...argv: string[]): Promise<Run> {
    let stdout = '';
    let stderr = '';
    const code = await runCli(argv, {
        cwd: dir,
        streams: {
            stdout: (text) => {
                stdout += text;
            },
            stderr: (text) => {
                stderr += text;
            },
        },
    });
    return { code, stdout, stderr };
}

/** Parsed command output; tests check its shape field by field. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

/** Run with --json and parse the single JSON document on stdout. */
async function cliJson(...argv: string[]) {
    const run = await cli(...argv, '--json');
    let parsed: {
        ok: boolean;
        command: string | null;
        result?: Json;
        error?: Json;
        warnings: string[];
    };
    try {
        parsed = JSON.parse(run.stdout);
    } catch {
        assert.fail(`stdout is not one JSON document:\n${run.stdout}\nstderr:\n${run.stderr}`);
    }
    return { ...run, json: parsed };
}

/** A 60×40 image: three vertical color bands with a transparent top-left corner. */
function stripes(): RgbaImage {
    const width = 60;
    const height = 40;
    const data = new Uint8ClampedArray(width * height * 4);
    const colors = [
        [30, 40, 120],
        [220, 200, 60],
        [200, 60, 50],
    ];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const [r, g, b] = colors[Math.min(2, Math.floor(x / 20))];
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
            data[i + 3] = x < 4 && y < 4 ? 0 : 255;
        }
    }
    return { width, height, data };
}

/** A smooth gradient with many colors, for process tests. */
function gradient(): RgbaImage {
    const width = 64;
    const height = 48;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            data[i] = Math.round((x / (width - 1)) * 255);
            data[i + 1] = Math.round((y / (height - 1)) * 255);
            data[i + 2] = 128;
            data[i + 3] = 255;
        }
    }
    return { width, height, data };
}

before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'kromacut-cli-'));
    writeFileSync(join(dir, 'stripes.png'), encodePng(stripes()));
    writeFileSync(join(dir, 'gradient.png'), encodePng(gradient()));
    writeFileSync(join(dir, 'not-an-image.png'), 'hello');
    const palette = exportCustomPaletteBlob({
        id: 'test-palette',
        name: 'Test palette',
        colors: ['#000000', '#ffffff', '#ff0000'],
        createdAt: 0,
        updatedAt: 0,
    } as Parameters<typeof exportCustomPaletteBlob>[0]);
    writeFileSync(join(dir, 'test.kpal'), new Uint8Array(await palette.arrayBuffer()));
    const filaments = [
        { id: 'black', name: 'Black', color: '#111111', td: 0.06 },
        { id: 'white', name: 'White', color: '#F5F5F5', td: 0.3 },
        { id: 'yellow', name: 'Yellow', color: '#F2C400', td: 0.25 },
        { id: 'red', name: 'Red', color: '#C8102E', td: 0.15 },
        { id: 'blue', name: 'Blue', color: '#1E3C8C', td: 0.1 },
    ];
    const manualState = readProjectState({
        name: 'Manual stripes',
        working3D: { paintMode: 'manual' },
    });
    const autoState = readProjectState({
        name: 'Auto stripes',
        print: { layerHeight: 0.08, slicerFirstLayerHeight: 0.16, pixelSize: 0.2 },
        working3D: { paintMode: 'autopaint', filaments },
    });
    const fillerState = readProjectState({
        name: 'Flat Paint stripes with a filler',
        print: { layerHeight: 0.08, slicerFirstLayerHeight: 0.16, pixelSize: 0.2 },
        working3D: { paintMode: 'autopaint', filaments, flatPaint: true, fillerFilamentId: 'red' },
    });
    const baseState = readProjectState({
        name: 'Stripes on a white base layer with a filler',
        print: { layerHeight: 0.08, slicerFirstLayerHeight: 0.16, pixelSize: 0.2 },
        working3D: {
            paintMode: 'autopaint',
            filaments,
            baseFilamentId: 'white',
            fillerFilamentId: 'red',
        },
    });
    const image = new Blob([encodePng(stripes())], { type: 'image/png' });
    for (const [name, state] of [
        ['manual.kproj', manualState],
        ['auto.kproj', autoState],
        ['filler.kproj', fillerState],
        ['base.kproj', baseState],
    ] as const) {
        const blob = await encodeProject({ state, image });
        writeFileSync(join(dir, name), new Uint8Array(await blob.arrayBuffer()));
    }
});

after(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('cli: help, version and schema', () => {
    test('root help lists every command and exits 0', async () => {
        const run = await cli('--help');
        assert.equal(run.code, 0);
        for (const name of [
            'inspect',
            'process',
            'autopaint',
            'export',
            'profiles',
            'palettes',
            'schema',
        ]) {
            assert.match(run.stdout, new RegExp(`\\b${name}\\b`));
        }
    });

    test('no command prints help and exits with the usage code', async () => {
        const run = await cli();
        assert.equal(run.code, EXIT_CODES.USAGE);
        assert.match(run.stdout, /Usage: kromacut/);
    });

    test('--json with no command reports ok: false and the usage error', async () => {
        const { code, json } = await cliJson();
        assert.equal(code, EXIT_CODES.USAGE);
        assert.equal(json.ok, false);
        assert.equal(json.error.code, 'USAGE');
        assert.equal(json.error.exitCode, EXIT_CODES.USAGE);
        assert.ok(json.result.commands.length > 0, 'the help schema is still included');
        const help = await cliJson('--help');
        assert.equal(help.code, 0);
        assert.equal(help.json.ok, true);
        assert.equal(help.json.error, undefined);
    });

    test('every command has --help with its options and JSON shape', async () => {
        const { json } = await cliJson('schema');
        for (const command of json.result.commands) {
            const run = await cli(command.name, '--help');
            assert.equal(run.code, 0, command.name);
            assert.match(run.stdout, new RegExp(`Usage: kromacut ${command.name}`));
            assert.match(run.stdout, /JSON result \(--json\):/);
            for (const option of command.options) {
                assert.ok(
                    run.stdout.includes(`--${option.name}`),
                    `${command.name} --${option.name}`
                );
            }
        }
    });

    test('--version prints the package version', async () => {
        const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
        const run = await cli('--version');
        assert.equal(run.code, 0);
        assert.equal(run.stdout.trim(), pkg.version);
    });

    test('schema describes commands, options, exit codes and error codes', async () => {
        const { code, json } = await cliJson('schema');
        assert.equal(code, 0);
        assert.equal(json.ok, true);
        assert.equal(json.command, 'schema');
        const { result } = json;
        assert.equal(result.name, 'kromacut');
        assert.equal(typeof result.jsonSchemaVersion, 'number');
        assert.deepEqual(result.exitCodes, {
            OK: 0,
            INTERNAL: 1,
            USAGE: 2,
            IO: 3,
            INVALID_INPUT: 4,
            FAILED: 5,
        });
        const names = result.commands.map((c: { name: string }) => c.name);
        assert.deepEqual(names, [
            'inspect',
            'process',
            'autopaint',
            'export',
            'profiles',
            'palettes',
            'schema',
        ]);
        const exportCommand = result.commands.find((c: { name: string }) => c.name === 'export');
        const output = exportCommand.options.find((o: { name: string }) => o.name === 'output');
        assert.equal(output.required, true);
        assert.equal(output.alias, 'o');
        const mode = exportCommand.options.find((o: { name: string }) => o.name === 'mode');
        assert.deepEqual(mode.choices, [
            'relief',
            'flat-paint',
            'per-region',
            'per-region-flat',
            'multi-head',
        ]);
        const single = await cliJson('schema', 'process');
        assert.deepEqual(
            single.json.result.commands.map((c: { name: string }) => c.name),
            ['process']
        );
    });
});

describe('cli: errors and exit codes', () => {
    const cases: Array<[string, string[], number, string]> = [
        ['unknown command', ['frobnicate'], EXIT_CODES.USAGE, 'USAGE'],
        ['unknown option', ['inspect', 'stripes.png', '--frob'], EXIT_CODES.USAGE, 'USAGE'],
        ['missing argument', ['inspect'], EXIT_CODES.USAGE, 'USAGE'],
        ['bad number', ['inspect', 'stripes.png', '--top', 'many'], EXIT_CODES.USAGE, 'USAGE'],
        [
            'out of range',
            ['export', 'stripes.png', '-o', 'a.3mf', '--layer-height', '9'],
            EXIT_CODES.USAGE,
            'USAGE',
        ],
        [
            'bad choice',
            ['export', 'stripes.png', '-o', 'a.3mf', '--smoothing', 'max'],
            EXIT_CODES.USAGE,
            'USAGE',
        ],
        ['wrong output type', ['export', 'stripes.png', '-o', 'a.obj'], EXIT_CODES.USAGE, 'USAGE'],
        ['missing file', ['inspect', 'missing.png'], EXIT_CODES.IO, 'IO'],
        [
            'corrupt image',
            ['inspect', 'not-an-image.png'],
            EXIT_CODES.INVALID_INPUT,
            'UNSUPPORTED_FORMAT',
        ],
        [
            'unknown community profile',
            ['autopaint', 'stripes.png', '-p', 'tpl_nope'],
            EXIT_CODES.INVALID_INPUT,
            'NOT_FOUND',
        ],
        [
            'unknown palette',
            ['process', 'gradient.png', '--palette', 'nope', '-o', 'x.png'],
            EXIT_CODES.INVALID_INPUT,
            'NOT_FOUND',
        ],
        [
            'too many colors',
            ['export', 'gradient.png', '-o', 'g.3mf', '--max-colors', '16'],
            EXIT_CODES.INVALID_INPUT,
            'INVALID_INPUT',
        ],
        [
            'manual flags in Auto-paint',
            ['autopaint', 'stripes.png', '-p', profilePath, '--order', '0,1,2'],
            EXIT_CODES.USAGE,
            'USAGE',
        ],
    ];
    for (const [name, argv, exitCode, errorCode] of cases) {
        test(`${name}: exit ${exitCode}, error ${errorCode}`, async () => {
            const { code, json, stderr } = await cliJson(...argv);
            assert.equal(code, exitCode);
            assert.equal(json.ok, false);
            assert.equal(json.error.code, errorCode);
            assert.equal(json.error.exitCode, exitCode);
            assert.equal(typeof json.error.message, 'string');
            assert.match(stderr, /^error: /m);
        });
    }

    test('without --json, errors go to stderr only', async () => {
        const run = await cli('inspect', 'missing.png');
        assert.equal(run.code, EXIT_CODES.IO);
        assert.equal(run.stdout, '');
        assert.match(run.stderr, /error: Cannot read missing\.png: no such file/);
    });

    test('--quiet keeps stderr empty, even for errors with --json', async () => {
        const ok = await cli(
            'process',
            'gradient.png',
            '--colors',
            '4',
            '-o',
            'quiet.png',
            '--quiet'
        );
        assert.equal(ok.code, 0);
        assert.equal(ok.stderr, '');
        const failed = await cli('inspect', 'missing.png', '--json', '-q');
        assert.equal(failed.code, EXIT_CODES.IO);
        assert.equal(failed.stderr, '');
        assert.equal(JSON.parse(failed.stdout).ok, false);
    });
});

describe('cli: inspect', () => {
    test('image: size, alpha and swatches', async () => {
        const { code, json } = await cliJson('inspect', 'stripes.png');
        assert.equal(code, 0);
        const r = json.result;
        assert.equal(r.type, 'image');
        assert.equal(r.format, 'png');
        assert.equal(r.width, 60);
        assert.equal(r.height, 40);
        assert.equal(r.transparentPixels, 16);
        assert.equal(r.opaquePixels, 60 * 40 - 16);
        assert.equal(r.hasAlpha, true);
        assert.equal(r.colorCount, 3);
        assert.deepEqual(r.opaqueBounds, { x: 0, y: 0, width: 60, height: 40 });
        assert.deepEqual(r.swatches.map((s: { color: string }) => s.color).sort(), [
            '#1E2878',
            '#C83C32',
            '#DCC83C',
        ]);
        const total = r.swatches.reduce((sum: number, s: { count: number }) => sum + s.count, 0);
        assert.equal(total, r.opaquePixels);
        const top1 = await cliJson('inspect', 'stripes.png', '--top', '1');
        assert.equal(top1.json.result.swatches.length, 1);
    });

    test('JPEG fixture decodes', async () => {
        const { code, json } = await cliJson(
            'inspect',
            join(repoRoot, 'tests/assets/3888x2916p.jpg'),
            '--top',
            '0'
        );
        assert.equal(code, 0);
        assert.equal(json.result.format, 'jpeg');
        assert.equal(json.result.width, 3888);
        assert.equal(json.result.height, 2916);
        assert.ok(json.result.colorCount > 16384, 'exact count, not capped at the swatch limit');
    });

    test('project, profile and palette files', async () => {
        const project = await cliJson('inspect', 'auto.kproj');
        assert.equal(project.json.result.type, 'project');
        assert.equal(project.json.result.name, 'Auto stripes');
        assert.equal(project.json.result.filaments.length, 5);
        assert.equal(project.json.result.image.colorCount, 3);
        assert.equal(project.json.result.print.layerHeight, 0.08);

        const profile = await cliJson('inspect', profilePath);
        assert.equal(profile.json.result.type, 'profile');
        assert.ok(profile.json.result.profiles[0].filamentCount >= 4);
        for (const filament of profile.json.result.profiles[0].filaments) {
            assert.match(filament.color, /^#[0-9A-F]{6}$/);
            assert.ok(filament.hidingDistance > 0);
        }

        const palette = await cliJson('inspect', 'test.kpal');
        assert.equal(palette.json.result.type, 'palette');
        assert.deepEqual(palette.json.result.palettes[0].colors, ['#000000', '#FFFFFF', '#FF0000']);
    });
});

describe('cli: profiles and palettes', () => {
    test('profiles lists the community catalog and shows one', async () => {
        const list = await cliJson('profiles');
        assert.equal(list.code, 0);
        const profiles = list.json.result.profiles;
        assert.ok(
            profiles.some((p: { id: string }) => p.id === 'snapmaker/snapspeed-pla/u1-four-color')
        );
        const [first] = profiles;
        const show = await cliJson('profiles', first.id);
        assert.equal(show.json.result.profiles[0].filaments.length, first.filamentCount);
        assert.equal(show.json.result.profiles[0].source, 'community');
        // The ids of the former built-in templates still work.
        const legacy = await cliJson('profiles', 'tpl_snapmaker-u1-snapspeed-pla');
        assert.equal(legacy.code, 0);
        assert.equal(legacy.json.result.profiles[0].appearanceEvidence, true);
        const unprefixed = await cliJson('profiles', 'bambu-pla-basic');
        assert.equal(unprefixed.code, 0);
        const file = await cliJson('profiles', profilePath);
        assert.equal(file.json.result.profiles[0].source, 'file');
    });

    test('palettes lists built-ins and shows one', async () => {
        const list = await cliJson('palettes');
        assert.ok(list.json.result.palettes.some((p: { id: string }) => p.id === 'p8'));
        assert.ok(!list.json.result.palettes.some((p: { id: string }) => p.id === 'auto'));
        const show = await cliJson('palettes', 'p8');
        assert.equal(show.json.result.palettes[0].colors.length, 8);
        // Supplier palettes come from the community folder on disk.
        assert.ok(
            list.json.result.palettes.some(
                (p: { id: string; group: string }) =>
                    p.id === 'sup_bambu-pla-basic' && p.group === 'supplier'
            )
        );
        const bambu = await cliJson('palettes', 'bambu-pla-basic');
        assert.equal(bambu.json.result.palettes[0].colors.length, 30);
        const missing = await cliJson('palettes', 'nope');
        assert.equal(missing.code, EXIT_CODES.INVALID_INPUT);
    });
});

describe('cli: process', () => {
    test('quantize to N colors, with a JSON summary', async () => {
        const { code, json } = await cliJson(
            'process',
            'gradient.png',
            '--colors',
            '5',
            '-o',
            'out/g5.png',
            '--summary',
            'out/g5.json'
        );
        assert.equal(code, 0);
        assert.equal(json.result.image.colorCount <= 5, true);
        assert.deepEqual(
            json.result.steps.map((s: { step: string }) => s.step),
            ['quantize']
        );
        const written = decodeImageBytes(readFileSync(join(dir, 'out/g5.png')), 'g5.png');
        assert.equal(written.width, 64);
        assert.equal(written.height, 48);
        const summary = JSON.parse(readFileSync(join(dir, 'out/g5.json'), 'utf8'));
        assert.equal(summary.image.colorCount, json.result.image.colorCount);
    });

    test('resize, dedither and palette mapping in a fixed order', async () => {
        const { json } = await cliJson(
            'process',
            'gradient.png',
            '--resize',
            '50',
            '--dedither',
            '--palette',
            'p8',
            '-o',
            'mapped.png'
        );
        assert.deepEqual(
            json.result.steps.map((s: { step: string }) => s.step),
            ['resize', 'dedither', 'quantize']
        );
        assert.deepEqual(json.result.steps[0].to, { width: 32, height: 24 });
        assert.equal(json.result.steps[2].target.kind, 'palette');
        const show = await cliJson('palettes', 'p8');
        const allowed = new Set(
            show.json.result.palettes[0].colors.map((c: { color: string }) => c.color.toUpperCase())
        );
        for (const swatch of json.result.image.swatches)
            assert.ok(allowed.has(swatch.color), swatch.color);
    });

    test('resize gives the same pixels as the app Resize, Smooth by default or Sharp', async () => {
        const source = gradient();
        for (const mode of ['smooth', 'sharp'] as const) {
            const args = mode === 'smooth' ? [] : ['--resize-mode', 'sharp'];
            const { code, json } = await cliJson(
                'process',
                'gradient.png',
                '--resize',
                '50',
                ...args,
                '-o',
                `resized-${mode}.png`
            );
            assert.equal(code, 0, JSON.stringify(json.error));
            const written = decodeImageBytes(readFileSync(join(dir, `resized-${mode}.png`)));
            const app = await resampleImage(source, 32, 24, mode);
            assert.deepEqual(written.data, app, mode);
            assert.equal(json.result.steps[0].mode, mode);
        }
    });

    test('a style gives the same pixels as the app and runs before color reduction', async () => {
        const style: ImageStyle = {
            id: 'twoColors',
            strength: 60,
            colors: { dark: '#9d2235', light: '#f7e6de' },
        };
        const { code, json } = await cliJson(
            'process',
            'gradient.png',
            '--style',
            'two-colors',
            '--style-colors',
            '#9D2235,F7E6DE',
            '--style-strength',
            '60',
            '-o',
            'styled.png'
        );
        assert.equal(code, 0, JSON.stringify(json.error));
        assert.deepEqual(json.result.steps, [
            { step: 'style', style: 'two-colors', strength: 60, colors: style.colors },
        ]);
        const expected = new Uint8ClampedArray(gradient().data);
        applyImageStyle(expected, style);
        assert.deepEqual(decodeImageBytes(readFileSync(join(dir, 'styled.png'))).data, expected);

        const reduced = await cliJson(
            'process',
            'gradient.png',
            '--colors',
            '4',
            '--style',
            'black-and-white',
            '-o',
            'gray.png'
        );
        assert.deepEqual(
            reduced.json.result.steps.map((s: { step: string }) => s.step),
            ['style', 'quantize']
        );
        for (const { color } of reduced.json.result.image.swatches)
            assert.match(color, /^#(..)\1\1$/i);

        for (const wrong of [
            ['--style-strength', '50'],
            ['--style', 'sepia', '--style-colors', '#000000,#ffffff'],
            ['--style', 'two-colors', '--style-colors', '#000000'],
            ['--style', 'vivid'],
        ]) {
            const refused = await cliJson('process', 'gradient.png', ...wrong, '-o', 'x.png');
            assert.equal(refused.code, EXIT_CODES.USAGE, wrong.join(' '));
        }
    });

    test('max-size keeps the aspect ratio; cleanups need a reduced image', async () => {
        const small = await cliJson(
            'process',
            'gradient.png',
            '--max-size',
            '16',
            '-o',
            'small.png'
        );
        assert.deepEqual(small.json.result.steps[0].to, { width: 16, height: 12 });
        const clean = await cliJson(
            'process',
            'gradient.png',
            '--colors',
            '6',
            '--clean-edges',
            '--merge-small',
            '0.5',
            '-o',
            'clean.png'
        );
        assert.equal(clean.code, 0);
        assert.deepEqual(
            clean.json.result.steps.map((s: { step: string }) => s.step),
            ['quantize', 'clean-edges', 'merge-small']
        );
        const refused = await cliJson('process', 'gradient.png', '--clean-edges', '-o', 'x.png');
        assert.equal(
            refused.code,
            EXIT_CODES.INVALID_INPUT,
            'the 3072-color gradient is not reduced'
        );
        assert.match(refused.json.error.message, /at most 256 colors/);
    });

    test('the same input and flags give the same pixels', async () => {
        await cli('process', 'gradient.png', '--dedither', '--colors', '7', '-o', 'd1.png');
        await cli('process', 'gradient.png', '--dedither', '--colors', '7', '-o', 'd2.png');
        assert.deepEqual(readFileSync(join(dir, 'd1.png')), readFileSync(join(dir, 'd2.png')));
    });
});

describe('cli: autopaint', () => {
    test('--filaments retains compatible measurements from the full U1 profile', async () => {
        const { code, json } = await cliJson(
            'autopaint',
            'stripes.png',
            '-p',
            'snapmaker/snapspeed-pla/u1-four-color',
            '--filaments',
            'White,Yellow,Red',
            '--layer-height',
            '0.08',
            '--first-layer-height',
            '0.2'
        );
        assert.equal(code, 0, JSON.stringify(json.error));
        assert.equal(json.result.profile.filamentCount, 3);
        assert.ok(
            json.result.colors.some((color: { predictionMethod: string }) =>
                ['exact', 'fitted', 'interpolated'].includes(color.predictionMethod)
            )
        );
    });

    test('plans a stack with predicted colors, ΔE00 and a swap plan', async () => {
        const { code, json } = await cliJson(
            'autopaint',
            'stripes.png',
            '-p',
            profilePath,
            '--save-plan',
            'plan.json',
            '--instructions',
            'plan.txt'
        );
        assert.equal(code, 0, JSON.stringify(json.error));
        const r = json.result;
        assert.equal(r.paintMode, 'autopaint');
        assert.equal(r.mode, 'relief');
        assert.ok(r.stack.length > 0);
        for (let i = 1; i < r.stack.length; i++) {
            assert.ok(Math.abs(r.stack[i].startHeight - r.stack[i - 1].endHeight) < 1e-6);
        }
        assert.ok(Math.abs(r.stack.at(-1).endHeight - r.totalHeight) < 1e-6);
        assert.equal(r.colors.length, 3);
        for (const color of r.colors) {
            assert.match(color.target, /^#[0-9A-F]{6}$/);
            assert.match(color.predicted, /^#[0-9A-F]{6}$/);
            assert.ok(Number.isFinite(color.deltaE00));
        }
        assert.ok(r.deltaE00.average >= 0 && r.deltaE00.p95 >= r.deltaE00.median);
        assert.equal(r.swapPlan[0].type, 'start');
        assert.match(r.instructions, /3D print instructions/);
        assert.match(r.instructions, /Color swap plan:/);
        const saved = JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8'));
        assert.deepEqual(saved.stack, r.stack);
        assert.equal(readFileSync(join(dir, 'plan.txt'), 'utf8').trim(), r.instructions.trim());
    });

    test('a fixed seed gives identical results', async () => {
        const args = [
            'autopaint',
            'stripes.png',
            '-p',
            profilePath,
            '--optimizer',
            'thorough',
            '--seed',
            '1234',
        ];
        const first = await cliJson(...args);
        const second = await cliJson(...args);
        assert.equal(first.code, 0);
        // The second run may reuse the first one's search.
        delete first.json.result.optimizer.cacheHit;
        delete second.json.result.optimizer.cacheHit;
        assert.deepEqual(first.json.result, second.json.result);
        assert.equal(first.json.result.autoPaint.optimizerSeed, 1234);
    });

    test('flat-paint and multi-head layouts', async () => {
        const flat = await cliJson(
            'autopaint',
            'stripes.png',
            '-p',
            profilePath,
            '--mode',
            'flat-paint'
        );
        assert.equal(flat.code, 0);
        assert.equal(flat.json.result.mode, 'flat-paint');
        assert.match(flat.json.result.instructions, /Flat Paint mode/);
        const multi = await cliJson(
            'autopaint',
            'stripes.png',
            '-p',
            'tpl_bambu-pla-basic',
            '--mode',
            'multi-head',
            '--heads',
            '2',
            // A well matched stack for three colors has no swaps for a second head to save.
            '--no-enhanced-match'
        );
        assert.equal(multi.code, 0);
        assert.equal(multi.json.result.multiHead.heads, 2);
        assert.ok(multi.json.result.multiHead.headSchedule.length > 0);
        assert.match(multi.json.result.instructions, /Head schedule/);
    });

    test('a project supplies its own filaments and print settings', async () => {
        const { code, json } = await cliJson('autopaint', 'auto.kproj');
        assert.equal(code, 0);
        assert.equal(json.result.profile.source, 'project');
        assert.equal(json.result.print.layerHeight, 0.08);
        assert.equal(json.result.print.pixelSize, 0.2);
        const overridden = await cliJson('autopaint', 'auto.kproj', '--layer-height', '0.1');
        assert.equal(overridden.json.result.print.layerHeight, 0.1);
    });

    test('an important area comes from a mask image or the project', async () => {
        const image = stripes();
        const mask = { ...image, data: new Uint8ClampedArray(image.data.length) };
        for (let i = 0; i < image.width * image.height; i++) {
            const white = i % image.width < 20 ? 255 : 0;
            mask.data.set([white, white, white, 255], i * 4);
        }
        writeFileSync(join(dir, 'mask.png'), encodePng(mask));
        const area = areaFromMask(
            Uint8Array.from({ length: image.width * image.height }, (_, i) =>
                i % image.width < 20 ? 1 : 0
            ),
            image.width,
            image.height
        )!;
        const marked = await encodeProject({
            state: readProjectState({
                name: 'Marked',
                working3D: {
                    paintMode: 'autopaint',
                    enhancedColorMatch: true,
                    keepShading: true,
                    importantAreaStrength: 80,
                },
            }),
            image: new Blob([encodePng(image)], { type: 'image/png' }),
            area,
        });
        writeFileSync(join(dir, 'marked.kproj'), new Uint8Array(await marked.arrayBuffer()));

        const run = (input: string, ...flags: string[]) =>
            cliJson('autopaint', input, '--profile', profilePath, '--enhanced-match', ...flags);
        const plain = (await run('stripes.png')).json.result;
        assert.equal('importantArea' in plain, false);
        assert.equal('importantAreaStrength' in plain.autoPaint, false);
        const strength = ['--important-strength', '80'];
        const fromMask = await run('stripes.png', '--important-area', 'mask.png', ...strength);
        assert.deepEqual(fromMask.json.warnings, []);
        assert.equal(fromMask.json.result.autoPaint.importantAreaStrength, 80);
        const { before, after } = fromMask.json.result.importantArea;
        assert.ok(after.marked <= before.marked);
        const fromProject = (await run('marked.kproj')).json.result;
        assert.deepEqual(fromProject.importantArea, fromMask.json.result.importantArea);

        const text = await cli(
            ...['autopaint', 'stripes.png', '--profile', profilePath],
            ...['--important-area', 'mask.png', '--no-enhanced-match']
        );
        assert.doesNotMatch(text.stdout, /Important area/);
        assert.match(text.stderr, /changes nothing without --enhanced-match/);

        // The image's top left corner is transparent.
        const corner = { ...mask, data: new Uint8ClampedArray(mask.data.length) };
        corner.data.fill(255, 0, 4);
        writeFileSync(join(dir, 'corner.png'), encodePng(corner));
        const empty = await run('stripes.png', '--important-area', 'corner.png');
        assert.match(empty.json.warnings.join(), /covers no pixels that print/);

        writeFileSync(join(dir, 'black.png'), encodePng({ ...mask, data: mask.data.fill(0) }));
        for (const [file, message] of [
            ['black.png', /marks nothing/],
            ['gradient.png', /is 64 × 48 px, but the image is 60 × 40 px/],
        ] as const) {
            const refused = await run('stripes.png', '--important-area', file);
            assert.equal(refused.code, EXIT_CODES.USAGE ?? 2);
            assert.match(refused.json.error.message, message);
        }
    });
});

describe('cli: export', () => {
    function assertClosed(report: {
        watertight: boolean;
        boundaryEdges: number;
        nonManifoldEdges: number;
    }) {
        assert.equal(report.boundaryEdges, 0);
        assert.equal(report.nonManifoldEdges, 0);
        assert.equal(report.watertight, true);
    }

    test('manual 3MF: one closed object per color, with instructions', async () => {
        const { code, json } = await cliJson(
            'export',
            'stripes.png',
            '-o',
            'manual.3mf',
            '--order',
            '#C83C32,0,1',
            '--heights',
            '#C83C32=0.44',
            '--instructions',
            'manual.json'
        );
        assert.equal(code, 0, JSON.stringify(json.error));
        const r = json.result;
        assert.equal(r.format, '3mf');
        assert.equal(r.model.watertight, true);
        assert.equal(r.build.layers.length, 3);
        assert.equal(r.build.layers[0].color, '#C83C32');
        assert.ok(Math.abs(r.build.layers[0].thickness - 0.44) < 1e-9);
        const report = await inspect3mf(readFileSync(join(dir, 'manual.3mf')), 'manual.3mf');
        assert.equal(report.objects.length, 3);
        report.objects.forEach(assertClosed);
        assert.equal(report.layerHeight, 0.12);
        const instructions = JSON.parse(readFileSync(join(dir, 'manual.json'), 'utf8'));
        assert.match(instructions.instructions, /Swap to #/);
        assert.equal(instructions.build.layers.length, 3);
    });

    test('manual heights snap to the layer grid', async () => {
        const { json } = await cliJson(
            'export',
            'stripes.png',
            '-o',
            'snapped.3mf',
            '--heights',
            '0.3,0.13,0.5'
        );
        for (const layer of json.result.build.layers) {
            const above = (layer.endHeight - 0.2) / 0.12;
            assert.ok(
                Math.abs(above - Math.round(above)) < 1e-6,
                `${layer.endHeight} is on the grid`
            );
        }
    });

    test('manual default order stacks colors darkest first, as the app does', async () => {
        const { code, json } = await cliJson('export', 'stripes.png', '-o', 'default-order.3mf');
        assert.equal(code, 0, JSON.stringify(json.error));
        const colors = json.result.build.layers.map((layer: { color: string }) => layer.color);
        const luminance = colors.map(hexLuminance);
        assert.deepEqual(
            luminance,
            [...luminance].sort((a, b) => a - b),
            `${colors.join(', ')} runs dark to light`
        );
    });

    test('soft transparent edges add no layers or swaps to a manual print', async () => {
        const logo = stripes();
        for (let i = 3; i < logo.data.length; i += 4 * 7) logo.data[i] = 96;
        writeFileSync(join(dir, 'soft-edges.png'), encodePng(logo));
        // Both transparencies of a color carry the index that --order takes.
        const { swatches } = (await cliJson('inspect', 'soft-edges.png')).json.result;
        const order = ['#C83C32', '#1E2878', '#DCC83C'];
        const indexes = order.map((color) => [
            ...new Set(
                swatches
                    .filter((swatch: { color: string }) => swatch.color === color)
                    .map((swatch: { index: number }) => swatch.index)
            ),
        ]);
        const { code, json } = await cliJson(
            'export',
            'soft-edges.png',
            '-o',
            'soft-edges.3mf',
            '--order',
            indexes.join()
        );
        assert.equal(code, 0, JSON.stringify(json.error));
        assert.deepEqual(
            json.result.build.layers.map((layer: { color: string }) => layer.color),
            order
        );
    });

    test('a color listed twice in --order is a usage error', async () => {
        const { code, json } = await cliJson(
            'export',
            'stripes.png',
            '-o',
            'twice.3mf',
            '--order',
            '0,#C83C32,2'
        );
        assert.equal(code, EXIT_CODES.USAGE);
        assert.equal(json.error.code, 'USAGE');
        assert.match(json.error.message, /listed more than once/);
    });

    test('manual STL is one closed body', async () => {
        const { code, json } = await cliJson(
            'export',
            'stripes.png',
            '-o',
            'manual.stl',
            '--smoothing',
            'medium'
        );
        assert.equal(code, 0);
        assert.equal(json.result.format, 'stl');
        const report = inspectStl(readFileSync(join(dir, 'manual.stl')), 'manual.stl');
        assertClosed(report);
        assert.equal(report.inconsistentWindingEdges, 0);
        assert.equal(report.degenerateTriangles, 0);
    });

    for (const mode of ['relief', 'flat-paint', 'per-region', 'multi-head']) {
        test(`Auto-paint ${mode} 3MF is closed and manifold`, async () => {
            const { code, json } = await cliJson(
                'export',
                'stripes.png',
                '-p',
                mode === 'multi-head' ? 'tpl_bambu-pla-basic' : profilePath,
                '--mode',
                mode,
                ...(mode === 'multi-head' ? ['--heads', '2', '--no-enhanced-match'] : []),
                '-o',
                `${mode}.3mf`
            );
            assert.equal(code, 0, JSON.stringify(json.error));
            const report = await inspect3mf(readFileSync(join(dir, `${mode}.3mf`)), mode);
            assert.ok(report.objects.length > 0);
            for (const object of report.objects) {
                assertClosed(object);
                assert.equal(object.inconsistentWindingEdges, 0, `${mode} #${object.id}`);
                assert.equal(object.duplicateTriangles, 0, `${mode} #${object.id}`);
            }
            if (mode === 'multi-head') assert.equal(report.extruderCount, 2);
        });
    }

    test("a project's filler prints hidden material, as the app's build does (#275)", async () => {
        const { code, json } = await cliJson(
            'export',
            'filler.kproj',
            '-o',
            'filler.3mf',
            '--instructions',
            'filler.txt'
        );
        assert.equal(code, 0, JSON.stringify(json.error));
        assert.equal(json.result.model.watertight, true);
        const instructions = readFileSync(join(dir, 'filler.txt'), 'utf8');
        assert.match(instructions, /^Filler:$/m);
        assert.match(instructions, /Red/);
        // The model build reports what the filler prints, as the 3D view does.
        assert.match(instructions, /It fills \d+% and is never visible\.|Nothing hidden/);
    });

    for (const [mode, ...flags] of [
        ['relief'],
        ['flat-paint'],
        ['flat-paint', '--face-up'],
        ['per-region'],
        ['multi-head', '--heads', '3'],
    ]) {
        const label = [mode, ...flags.filter((flag) => flag.startsWith('--face'))].join('');
        test(`a project's base layer prints under the ${label} stack, closed and manifold (#95)`, async () => {
            const { code, json } = await cliJson(
                'export',
                'base.kproj',
                '--mode',
                mode,
                ...flags,
                '-o',
                `base-${label}.3mf`,
                '--instructions',
                `base-${label}.txt`
            );
            assert.equal(code, 0, JSON.stringify(json.error));
            const report = await inspect3mf(readFileSync(join(dir, `base-${label}.3mf`)), label);
            assert.ok(report.objects.length > 0);
            for (const object of report.objects) {
                assertClosed(object);
                assert.equal(object.inconsistentWindingEdges, 0, `${label} #${object.id}`);
                assert.equal(object.duplicateTriangles, 0, `${label} #${object.id}`);
            }
            // The base prints in its own physical filament, not a preview blend.
            const colors = [
                ...report.materials.map((material) => material.color),
                ...(report.filamentColors ?? []),
            ].map((color) => color.slice(0, 7).toUpperCase());
            assert.ok(colors.includes('#F5F5F5'), `${label}: ${colors.join(', ')}`);
            const instructions = readFileSync(join(dir, `base-${label}.txt`), 'utf8');
            assert.match(instructions, /^Base layer:$/m);
            assert.match(
                instructions,
                mode === 'flat-paint' && !flags.includes('--face-up')
                    ? /White prints the base layer on the back of the slab/
                    : /White prints the 0\.16 mm base layer under the whole model/
            );
            if (mode === 'relief') {
                // The swap plan starts on the base.
                assert.match(instructions, /^1\. Start with #F5F5F5$/im);
            }
        });
    }

    for (const [label, print, maxHeight] of [
        ['', { layerHeight: 0.08, slicerFirstLayerHeight: 0.16, pixelSize: 0.5 }, undefined],
        // Max Height leaves room for one black layer over the base.
        [
            ' under a tight Max Height',
            { layerHeight: 0.2, slicerFirstLayerHeight: 0.2, pixelSize: 0.5 },
            0.5,
        ],
    ] as const) {
        test(`standard Auto-paint over a light base keeps dark pixels dark${label} (#95)`, async () => {
            // Left half black, right half white, over a white base.
            const width = 40;
            const height = 20;
            const data = new Uint8ClampedArray(width * height * 4);
            for (let i = 0; i < width * height; i++) {
                const value = i % width < 20 ? 0 : 255;
                data.set([value, value, value, 255], i * 4);
            }
            const state = readProjectState({
                name: 'Half black on a white base',
                print,
                working3D: {
                    paintMode: 'autopaint',
                    filaments: [
                        { id: 'black', name: 'Black', color: '#111111', td: 0.06 },
                        { id: 'white', name: 'White', color: '#F5F5F5', td: 0.3 },
                    ],
                    baseFilamentId: 'white',
                    ...(maxHeight ? { autoPaintMaxHeight: maxHeight } : {}),
                },
            });
            const image = new Blob([encodePng({ width, height, data })], { type: 'image/png' });
            const blob = await encodeProject({ state, image });
            writeFileSync(join(dir, 'half.kproj'), new Uint8Array(await blob.arrayBuffer()));
            const { code, json } = await cliJson('export', 'half.kproj', '-o', 'half.3mf');
            assert.equal(code, 0, JSON.stringify(json.error));
            const archive = unzipSync(readFileSync(join(dir, 'half.3mf')));
            const xml = Object.entries(archive)
                .filter(([name]) => name.endsWith('.model'))
                .map(([, bytes]) => new TextDecoder().decode(bytes))
                .join('\n');
            const colors = [...xml.matchAll(/displaycolor="#([0-9A-Fa-f]{6})/g)].map((m) =>
                m[1].toUpperCase()
            );
            const black = { min: Infinity, max: -Infinity };
            for (const match of xml.matchAll(
                /<object\b[^>]*\bpindex="(\d+)"[^>]*>\s*<mesh>([\s\S]*?)<\/mesh>/g
            )) {
                if (colors[Number(match[1])] !== '111111') continue;
                for (const vertex of match[2].matchAll(/<vertex x="([-\d.e]+)"/g)) {
                    black.min = Math.min(black.min, Number(vertex[1]));
                    black.max = Math.max(black.max, Number(vertex[1]));
                }
            }
            // Black prints over the black pixels (x 0–10 mm).
            assert.ok(black.min < 1e-6, `black starts at x = ${black.min}`);
            if (maxHeight) {
                // Only one layer fits over the base: white pixels keep the white base.
                assert.ok(black.max < 10 + 1e-6, `black ends at x = ${black.max}`);
            }
        });
    }

    /** A 3MF's parts as text, without the image files and the random object ids. */
    const archiveText = (file: string) =>
        Object.fromEntries(
            Object.entries(unzipSync(readFileSync(join(dir, file))))
                .filter(([name]) => !name.endsWith('.png'))
                .map(([name, bytes]) => [
                    name,
                    new TextDecoder().decode(bytes).replace(/UUID="[^"]*"/g, ''),
                ])
        );

    for (const [name, input, ...flags] of [
        ['manual colors', 'stripes.png', '--heights', '0.44,0.24,0.24'],
        ['Auto-paint', 'auto.kproj', '--first-layer-height', '0.3'],
        ['repeated filaments', 'auto.kproj', '--enhanced-match', '--repeats', '4'],
        ['a base layer and a filler', 'base.kproj'],
    ]) {
        test(`swaps by hand: the 3MF of ${name} pauses where the instructions swap (#450)`, async () => {
            const automatic = await cliJson('export', input, ...flags, '-o', 'automatic.3mf');
            assert.equal(automatic.code, 0, JSON.stringify(automatic.json.error));
            assert.deepEqual(automatic.json.result.model.pauseHeights, []);
            const usual = archiveText('automatic.3mf');
            for (const part of Object.keys(usual)) assert.doesNotMatch(part, /slic3r|per_/i);
            assert.match(usual['3D/3dmodel.model'], /"Application">Kromacut_Print</);

            const byHand = ['--filament-swaps', 'by-hand'];
            const { code, json } = await cliJson(
                'export',
                input,
                ...flags,
                ...byHand,
                '-o',
                'p.3mf'
            );
            assert.equal(code, 0, JSON.stringify(json.error));
            const { model, instructions } = json.result;

            // One stop per listed swap, at the top of the layer it names, and nowhere else.
            const swaps = [...instructions.matchAll(/Swap to (#\w{6}) at layer (\d+)/g)];
            assert.ok(swaps.length > 0);
            const stops = swaps.map(([, hex, layer]) => ({
                z: Number(
                    (model.firstLayerHeight + (Number(layer) - 1) * model.layerHeight).toFixed(5)
                ),
                color: hex.toUpperCase(),
            }));
            const parts = archiveText('p.3mf');
            const read = (xml: string, z: string) =>
                [
                    ...xml.matchAll(
                        new RegExp(`${z}="([\\d.]+)" type="(\\d)".*color="(#\\w+)"`, 'g')
                    ),
                ].map(([, height, type, color]) => ({ z: Number(height), type, color }));
            assert.deepEqual(
                read(parts['Metadata/custom_gcode_per_layer.xml'], 'top_z'),
                stops.map((stop) => ({ ...stop, type: '1' }))
            );
            assert.deepEqual(
                read(parts['Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml'], 'print_z'),
                stops.map((stop) => ({ ...stop, type: '0' }))
            );
            assert.match(instructions, /The 3MF pauses at each swap\./);
            assert.doesNotMatch(automatic.json.result.instructions, /pauses/);

            // The same closed model as one object with the starting filament and its layer height.
            const report = await inspect3mf(readFileSync(join(dir, 'p.3mf')), 'p.3mf');
            assert.equal(report.objects.length, 1);
            assertClosed(report.objects[0]);
            assert.equal(report.totalTriangles, automatic.json.result.model.triangles);
            const [, start] = instructions.match(/Start with color: (#\w{6})/);
            assert.deepEqual(
                report.materials.map((material) => material.color.slice(0, 7).toUpperCase()),
                [start.toUpperCase()]
            );
            const height = new RegExp(`key="layer_height" value="${model.layerHeight}"`);
            assert.match(parts['Metadata/model_settings.config'], height);
            assert.match(parts['Metadata/Slic3r_PE_model.config'], height);
            assert.match(
                parts['Metadata/Slic3r_PE_model.config'],
                new RegExp(`firstid="0" lastid="${report.totalTriangles - 1}"`)
            );
        });
    }

    for (const mode of ['flat-paint', 'per-region', 'per-region-flat', 'multi-head']) {
        test(`swaps by hand change nothing in a ${mode} 3MF (#450)`, async () => {
            const args = ['export', 'base.kproj', '--mode', mode];
            if (mode === 'multi-head') args.push('--heads', '3');
            const automatic = await cliJson(...args, '-o', 'automatic.3mf');
            const byHand = await cliJson(...args, '--filament-swaps', 'by-hand', '-o', 'p.3mf');
            assert.equal(byHand.code, 0, JSON.stringify(byHand.json.error));
            assert.deepEqual(archiveText('p.3mf'), archiveText('automatic.3mf'));
            assert.equal(byHand.json.result.instructions, automatic.json.result.instructions);
        });
    }

    test('swaps stay automatic when per-region stacks fall back to one stack (#450)', async () => {
        // More colors than per-region stacks can plan.
        const [width, height] = [12, 12];
        const data = new Uint8ClampedArray(width * height * 4);
        for (let i = 0; i < width * height; i++) {
            data.set([(i % width) * 20, Math.floor(i / width) * 20, 90, 255], i * 4);
        }
        writeFileSync(join(dir, 'many.png'), encodePng({ width, height, data }));
        const args = ['export', 'many.png', '-p', profilePath, '--filament-swaps', 'by-hand'];
        const shared = await cliJson(...args, '--mode', 'per-region', '-o', 'p.3mf');
        assert.match(shared.json.warnings.join(), /uses the shared stack/);
        assert.deepEqual(shared.json.result.model.pauseHeights, []);
        assert.doesNotMatch(shared.json.result.instructions, /pauses at each swap/);
    });

    test('a project remembers that filament is swapped by hand (#450)', async () => {
        const state = readProjectState({
            name: 'By hand',
            print: { filamentSwaps: 'by-hand' },
            working3D: { paintMode: 'manual' },
        });
        const image = new Blob([encodePng(stripes())], { type: 'image/png' });
        const blob = await encodeProject({ state, image });
        writeFileSync(join(dir, 'by-hand.kproj'), new Uint8Array(await blob.arrayBuffer()));
        const saved = await cliJson('export', 'by-hand.kproj', '-o', 'p.3mf');
        assert.equal(saved.json.result.model.pauseHeights.length, 2);
        const automatic = ['--filament-swaps', 'automatic'];
        const changed = await cliJson('export', 'by-hand.kproj', ...automatic, '-o', 'p.3mf');
        assert.deepEqual(changed.json.result.model.pauseHeights, []);
    });

    test('3MF exports hold the processed image and its thumbnails, as the app does', async () => {
        await cliJson('export', 'stripes.png', '-o', 'image.3mf');
        const archive = unzipSync(readFileSync(join(dir, 'image.3mf')));
        for (const name of [
            SOURCE_IMAGE_PATH,
            THUMBNAIL_PATH,
            PLATE_THUMBNAIL_PATH,
            PLATE_SMALL_THUMBNAIL_PATH,
        ]) {
            assert.ok(archive[name], name);
        }
        const stored = decodeImageBytes(archive[SOURCE_IMAGE_PATH]);
        assert.deepEqual([stored.width, stored.height], [60, 40]);
        assert.deepEqual(stored.data, stripes().data);
    });

    test('Auto-paint relief STL works; flat-paint STL is refused', async () => {
        const relief = await cliJson(
            'export',
            'stripes.png',
            '-p',
            profilePath,
            '-o',
            'relief.stl'
        );
        assert.equal(relief.code, 0);
        assertClosed(inspectStl(readFileSync(join(dir, 'relief.stl')), 'relief.stl'));
        const flat = await cliJson(
            'export',
            'stripes.png',
            '-p',
            profilePath,
            '--mode',
            'flat-paint',
            '-o',
            'flat.stl'
        );
        assert.equal(flat.code, EXIT_CODES.INVALID_INPUT);
        assert.match(flat.json.error.message, /STL export is not available/);
    });

    test('a manual project exports in manual mode; exports are deterministic', async () => {
        const first = await cliJson('export', 'manual.kproj', '-o', 'p1.3mf');
        const second = await cliJson('export', 'manual.kproj', '-o', 'p2.3mf');
        assert.equal(first.code, 0);
        assert.equal(first.json.result.build.paintMode, 'manual');
        assert.deepEqual(first.json.result.build, second.json.result.build);
        const a = await inspect3mf(readFileSync(join(dir, 'p1.3mf')), 'p1');
        const b = await inspect3mf(readFileSync(join(dir, 'p2.3mf')), 'p2');
        assert.deepEqual(
            a.objects.map((o) => [o.name, o.triangleCount, o.bounds]),
            b.objects.map((o) => [o.name, o.triangleCount, o.bounds])
        );
    });

    test('--no-check=true skips the read-back; --no-check=false keeps it', async () => {
        const skipped = await cliJson(
            'export',
            'stripes.png',
            '-o',
            'nocheck.3mf',
            '--no-check=true'
        );
        assert.equal(skipped.code, 0, JSON.stringify(skipped.json.error));
        assert.equal(skipped.json.result.model, null);
        const checked = await cliJson(
            'export',
            'stripes.png',
            '-o',
            'check.3mf',
            '--no-check=false'
        );
        assert.equal(checked.code, 0, JSON.stringify(checked.json.error));
        assert.equal(checked.json.result.model.watertight, true);
    });

    test('inspect reads exported models back', async () => {
        const model = await cliJson('inspect', 'manual.3mf');
        assert.equal(model.json.result.type, '3mf');
        assert.equal(model.json.result.allWatertight, true);
        const stl = await cliJson('inspect', 'manual.stl');
        assert.equal(stl.json.result.type, 'stl');
        assert.equal(stl.json.result.watertight, true);
    });
});

describe('cli: writing files', () => {
    // Windows has neither file size limits nor these permissions.
    const posix = { skip: process.platform === 'win32' };

    test('a write that fails leaves the existing file as it was', posix, () => {
        const folder = mkdtempSync(join(dir, 'full-'));
        const output = join(folder, 'print.3mf');
        writeFileSync(output, 'the last good print');
        // A file size limit stops the write part way, as a full disk does.
        const run = spawnSync(
            'sh',
            ['-c', 'ulimit -f 1; exec "$@"', 'sh', process.execPath]
                .concat(['--no-warnings', '--experimental-strip-types'])
                .concat([join(repoRoot, 'cli/run.ts'), 'export', join(dir, 'stripes.png')])
                .concat(['-q', '-o', output]),
            { encoding: 'utf8' }
        );
        assert.equal(run.status, EXIT_CODES.IO, run.stderr);
        assert.equal(readFileSync(output, 'utf8'), 'the last good print');
        assert.deepEqual(readdirSync(folder), ['print.3mf']);
    });

    test('/dev/stdout can be a pipe or redirected to a file', posix, () => {
        // The last one's file has no name left by the time it is written.
        const removed = 'exec 3> "$0"; rm "$0"; "$@" >&3; echo "Color swap plan" > "$0"';
        for (const script of ['"$@" > "$0"', '"$@" | cat > "$0"', removed]) {
            const folder = mkdtempSync(join(dir, 'stdout-'));
            const run = spawnSync(
                'sh',
                ['-c', script, join(folder, 'print.txt'), process.execPath]
                    .concat(['--no-warnings', '--experimental-strip-types'])
                    .concat([join(repoRoot, 'cli/run.ts'), 'export', join(dir, 'stripes.png')])
                    .concat(['-q', '-o', join(folder, 'print.stl')])
                    .concat(['--instructions', '/dev/stdout']),
                { encoding: 'utf8' }
            );
            assert.equal(run.stderr, '', script);
            const text = readFileSync(join(folder, 'print.txt'), 'utf8');
            assert.match(text, /Color swap plan/, script);
        }
    });

    test(
        'replacing a file keeps its link and permissions, and a read-only file',
        posix,
        async () => {
            const folder = mkdtempSync(join(dir, 'links-'));
            writeFileSync(join(folder, 'real.stl'), 'old');
            chmodSync(join(folder, 'real.stl'), 0o640);
            symlinkSync('real.stl', join(folder, 'link.stl'));
            const linked = await cli('export', 'stripes.png', '-o', join(folder, 'link.stl'));
            assert.equal(linked.code, 0, linked.stderr);
            assert.ok(lstatSync(join(folder, 'link.stl')).isSymbolicLink());
            assert.equal(lstatSync(join(folder, 'real.stl')).mode & 0o777, 0o640);
            assert.ok(readFileSync(join(folder, 'real.stl')).length > 84);

            symlinkSync('new.stl', join(folder, 'ahead.stl'));
            assert.equal(
                (await cli('export', 'stripes.png', '-o', join(folder, 'ahead.stl'))).code,
                0
            );
            assert.ok(lstatSync(join(folder, 'ahead.stl')).isSymbolicLink());
            assert.ok(readFileSync(join(folder, 'new.stl')).length > 84);

            // Root may write anywhere.
            if (process.getuid?.() === 0) return;
            writeFileSync(join(folder, 'locked.stl'), 'locked');
            chmodSync(join(folder, 'locked.stl'), 0o444);
            const locked = await cli('export', 'stripes.png', '-o', join(folder, 'locked.stl'));
            assert.equal(locked.code, EXIT_CODES.IO);
            assert.equal(readFileSync(join(folder, 'locked.stl'), 'utf8'), 'locked');
        }
    );
});

describe('cli: topology checker', () => {
    const cube = {
        positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1],
        indices: [
            0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7,
            6, 3, 0, 4, 3, 4, 7,
        ],
    };

    test('a closed cube is watertight', () => {
        const report = inspectTopology(cube.positions, cube.indices);
        assert.equal(report.watertight, true);
        assert.equal(report.triangleCount, 12);
        assert.deepEqual(report.bounds, { min: [0, 0, 0], max: [1, 1, 1] });
    });

    test('holes, flipped faces and extra faces are reported', () => {
        const open = inspectTopology(cube.positions, cube.indices.slice(3));
        assert.equal(open.watertight, false);
        assert.equal(open.boundaryEdges, 3);

        const flipped = [...cube.indices];
        [flipped[1], flipped[2]] = [flipped[2], flipped[1]];
        const wound = inspectTopology(cube.positions, flipped);
        assert.equal(wound.watertight, false);
        assert.ok(wound.inconsistentWindingEdges > 0);

        const extra = inspectTopology(cube.positions, [...cube.indices, 0, 2, 1]);
        assert.equal(extra.duplicateTriangles, 1);
        assert.ok(extra.nonManifoldEdges > 0);
    });
});

describe('cli: launcher', () => {
    const bin = join(repoRoot, 'cli/kromacut.mjs');

    test('exit codes and JSON pass through the bin launcher', () => {
        const ok = spawnSync(process.execPath, [bin, 'inspect', 'stripes.png', '--json'], {
            cwd: dir,
            encoding: 'utf8',
        });
        assert.equal(ok.status, 0, ok.stderr);
        assert.equal(JSON.parse(ok.stdout).result.width, 60);

        const usageError = spawnSync(process.execPath, [bin, 'nope'], {
            cwd: dir,
            encoding: 'utf8',
        });
        assert.equal(usageError.status, EXIT_CODES.USAGE);
        assert.match(usageError.stderr, /Unknown command "nope"/);

        const ioError = spawnSync(process.execPath, [bin, 'inspect', 'missing.png', '--json'], {
            cwd: dir,
            encoding: 'utf8',
        });
        assert.equal(ioError.status, EXIT_CODES.IO);
        assert.equal(JSON.parse(ioError.stdout).error.code, 'IO');
    });
});

describe('print profiles', () => {
    const settingsIn = (path: string) =>
        JSON.parse(
            new TextDecoder().decode(
                unzipSync(readFileSync(join(dir, path)))['Metadata/project_settings.config']
            )
        ) as Record<string, unknown>;
    const kprint = (...profiles: { name: string; settings: object }[]) =>
        JSON.stringify({ format: 'kromacut-print-profile', version: 1, profiles });

    test('--print-profile sets the heights and the slicer settings, and flags win', async () => {
        writeFileSync(
            join(dir, 'mine.kprint'),
            kprint(
                { name: 'Fine', settings: { layerHeight: 0.08, walls: 2, brim: 'outer_only' } },
                { name: 'Fast', settings: { layerHeight: 0.24, firstLayerHeight: 0.28 } }
            )
        );
        const ambiguous = await cli(
            'export',
            'stripes.png',
            '-o',
            'a.3mf',
            '--print-profile',
            'mine.kprint'
        );
        assert.equal(ambiguous.code, EXIT_CODES.USAGE);
        assert.match(ambiguous.stderr, /--print-profile-name/);

        const args = ['--print-profile', 'mine.kprint', '--print-profile-name'];
        const fine = await cliJson('export', 'stripes.png', '-o', 'fine.3mf', ...args, 'Fine');
        assert.equal(fine.json.result.model.layerHeight, 0.08);
        const settings = settingsIn('fine.3mf');
        assert.equal(settings.wall_loops, '2');
        assert.equal(settings.brim_type, 'outer_only');
        assert.equal('sparse_infill_density' in settings, false);

        const flagged = await cliJson(
            'export',
            'stripes.png',
            '-o',
            'flag.3mf',
            ...args,
            'Fast',
            '--layer-height',
            '0.2'
        );
        assert.equal(flagged.json.result.model.layerHeight, 0.2);
        assert.equal(flagged.json.result.model.firstLayerHeight, 0.28);

        const missing = await cli('export', 'stripes.png', '-o', 'a.3mf', ...args, 'Nope');
        assert.equal(missing.code, EXIT_CODES.INVALID_INPUT);
    });

    test('a file that is no print profile is refused', async () => {
        writeFileSync(join(dir, 'bad.kprint'), '{}');
        for (const file of ['bad.kprint', 'stripes.png']) {
            const run = await cli('export', 'stripes.png', '-o', 'a.3mf', '--print-profile', file);
            assert.equal(run.code, EXIT_CODES.INVALID_INPUT, file);
        }
        const own = await cli('export', 'stripes.png', '-o', 'own.3mf');
        assert.equal(own.code, 0);
        // Kromacut's own 3MF names no presets of a slicer.
        const run = await cli('export', 'stripes.png', '-o', 'a.3mf', '--print-profile', 'own.3mf');
        assert.equal(run.code, EXIT_CODES.INVALID_INPUT);
        assert.match(run.stderr, /no printer and process preset/);
    });
});
