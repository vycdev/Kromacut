import { expect, type Page } from '@playwright/test';
import { UnzipInflate, Unzip } from 'fflate';
import { createHash, type Hash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { build3DModel } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';
import { readExported, watchWasmJobs, type WorkerJob } from './helpers/wasmJobs';
import { openFreshApp, test } from './helpers/webview2Test';
import {
    currentSize,
    initAppStorage,
    setWasmEnabled,
    swatchTitles,
    testAssetPath,
    undoButton,
} from './helpers/workspace';

requirePlaywrightConfig('playwright.webview2.config.ts', 'test:e2e:webview2');

// The WebAssembly kernels in the Windows desktop app's WebView2 (#68): each step runs with
// WebAssembly and with JavaScript in the same app, must give the same result, and must really have
// called its kernel. Release builds give timings that mean something:
// `npx tauri build --no-bundle`, with KROMACUT_WEBVIEW2_APP=src-tauri/target/release/kromacut.exe.
// KROMACUT_E2E_LARGE_IMAGE=1 adds an 11-megapixel photo, which takes about three minutes and
// 2 GB of memory.

const PHOTO = testAssetPath('3888x2916p.jpg');
const SMALL = { width: 1024, height: 1024 };
const LARGE = { width: 3888, height: 2916 };
/** The longest a step may take. */
const stepTimeout = (size: typeof SMALL) => (size === LARGE ? 15 : 2) * 60 * 1000;

/** Kernel functions that do the work of each step, so a step in WebAssembly calls all of them. */
const KERNELS = {
    'median-cut': ['mediancut_step', 'colorlookup_apply'],
    wu: ['colorhistogram_add', 'colorlookup_apply'],
    octree: ['colorhistogram_add', 'colorlookup_apply'],
    kmeans: ['kmeans_step', 'colorlookup_apply'],
    dedither: ['dedither_step'],
    cleanEdges: ['edgeclean_step'],
    mergeStats: ['edgeclean_step'],
    mergeSmallColors: ['edgeclean_step'],
    export: ['zipentry_vertices', 'zipentry_triangles', 'zipentry_finish'],
};
type Step = keyof typeof KERNELS;
const ALGORITHMS = [
    ['median-cut', 'Median-cut'],
    ['wu', 'Wu'],
    ['octree', 'Octree'],
    ['kmeans', 'K-means'],
] as const;

interface StepResult {
    job: WorkerJob;
    /** What the app then shows, or the parts of the exported file. */
    shown: unknown;
}
type Results = Record<Step, StepResult>;

/** Why a step does not count as run by WebAssembly; empty when it does. */
function wasmProblems(step: Step, { job }: StepResult): string[] {
    const problems: string[] = [];
    if (!job.askedForWasm) problems.push('did not ask for WebAssembly');
    if (job.fallback) problems.push(`fell back to JavaScript: ${job.fallback}`);
    if (job.error) problems.push(`failed: ${job.error}`);
    for (const kernel of KERNELS[step]) {
        if (!job.kernelCalls[kernel]) problems.push(`never called ${kernel}`);
    }
    return problems;
}

/** The part of the photo in the middle, as a PNG. */
async function photoCrop(page: Page, { width, height }: typeof SMALL) {
    const base64 = await page.evaluate(
        async ({ photo, width, height }) => {
            const bytes = Uint8Array.from(atob(photo), (char) => char.charCodeAt(0));
            const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            canvas
                .getContext('2d')!
                .drawImage(image, (width - image.width) >> 1, (height - image.height) >> 1);
            return canvas.toDataURL('image/png').split(',')[1];
        },
        { photo: readFileSync(PHOTO, 'base64'), width, height }
    );
    return { name: 'photo-crop.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

/**
 * Answers the desktop app's native dialogs: Save as is canceled, and messages are closed. Tauri
 * sends commands with `fetch`, or as JSON messages when the app's CSP refuses that.
 */
async function dismissNativeDialogs(page: Page) {
    return page.addInitScript(() => {
        const host = window as unknown as {
            chrome: { webview: { postMessage(message: unknown): void } };
            __TAURI_INTERNALS__: { runCallback(id: number, result: unknown): void };
        };
        const answer = (command: string) => (command === 'plugin:dialog|save' ? null : 'Ok');
        const { webview } = host.chrome;
        const send = webview.postMessage.bind(webview);
        webview.postMessage = (message) => {
            if (typeof message === 'string' && message.startsWith('{"cmd":"plugin:dialog|')) {
                const { cmd, callback } = JSON.parse(message);
                host.__TAURI_INTERNALS__.runCallback(callback, answer(cmd));
            } else send(message);
        };
        const request = window.fetch.bind(window);
        window.fetch = async (input, init) => {
            const url = decodeURIComponent(input instanceof Request ? input.url : String(input));
            const command = url.startsWith('http://ipc.localhost/') ? url.slice(21) : '';
            if (!command.startsWith('plugin:dialog|')) return request(input, init);
            return new Response(JSON.stringify(answer(command)), {
                headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' },
            });
        };
    });
}

/**
 * SHA-256 of every file in the exported 3MF, without the random p:UUIDs of the model, which has
 * more text than fits in one string for a large image.
 */
async function exportedParts(page: Page): Promise<Record<string, string>> {
    const parts: Record<string, string> = {};
    const unzip = new Unzip((file) => {
        const hash: Hash = createHash('sha256');
        const isModel = file.name.endsWith('.model');
        let rest = '';
        file.ondata = (error, data, final) => {
            if (error) throw error;
            if (isModel) {
                const text = rest + Buffer.from(data).toString('latin1');
                const end = final ? text.length : text.lastIndexOf('>') + 1;
                hash.update(text.slice(0, end).replace(/ p:UUID="[^"]*"/g, ''), 'latin1');
                rest = text.slice(end);
            } else hash.update(data);
            if (final) parts[file.name] = hash.digest('hex');
        };
        file.start();
    });
    unzip.register(UnzipInflate);
    await readExported(page, (piece) => unzip.push(piece));
    unzip.push(new Uint8Array(0), true);
    return parts;
}

async function openImage(page: Page, size: typeof SMALL) {
    const file = size === LARGE ? PHOTO : await photoCrop(page, size);
    await page.getByTestId('image-file-input').setInputFiles(file);
    await expect(currentSize(page)).toContainText(`${size.width} × ${size.height}`);
    await expect(page.getByTestId('quantize-apply')).toBeEnabled();
}

async function chooseColors(page: Page, colors: number) {
    await page.locator('#final-colors').fill(String(colors));
    await page.locator('#final-colors').press('Tab');
}

/** Opens the image and runs every step on it. */
async function runSteps(
    page: Page,
    watch: Awaited<ReturnType<typeof watchWasmJobs>>,
    size: typeof SMALL
): Promise<Results> {
    await openImage(page, size);
    const results: Partial<Results> = {};
    /** Waits for the step's job, on the whole image, after `start`. */
    const run = async (
        step: Step,
        isStep: (request: Record<string, unknown>) => boolean,
        start: () => Promise<void>,
        shown: (job: WorkerJob) => Promise<unknown>
    ) => {
        const seen = (await watch.jobs()).length;
        await start();
        let job: WorkerJob | undefined;
        await expect
            .poll(
                async () => (job = (await watch.jobs()).slice(seen).find((j) => isStep(j.request))),
                { message: `${step} finishes`, timeout: stepTimeout(size) }
            )
            .toBeTruthy();
        results[step] = { job: job!, shown: await shown(job!) };
    };
    const whole = (request: Record<string, unknown>) =>
        request.width === size.width && request.height === size.height;
    const apply = page.getByTestId('quantize-apply');
    const settled = async () => {
        await expect(undoButton(page)).toBeEnabled();
        await expect(apply).toBeEnabled();
    };
    const undo = async () => {
        await undoButton(page).click();
        await expect(apply).toBeEnabled();
    };
    const shownSwatches = async () => {
        await settled();
        return swatchTitles(page);
    };

    await run(
        'dedither',
        whole,
        () => page.getByTestId('dedither-apply').click(),
        async () => settled()
    );
    await undo();

    const cleanEdges = page.getByTestId('color-cleanup-clean-edges');
    await chooseColors(page, 64);
    for (const [algorithm, label] of ALGORITHMS) {
        await page.locator('#algorithm').click();
        await page.getByRole('option', { name: label, exact: true }).click();
        await run(algorithm, whole, () => apply.click(), shownSwatches);
        // The cleanup steps below continue from K-means.
        if (algorithm !== 'kmeans') await undo();
    }

    await expect(cleanEdges).toBeEnabled();
    const reduced = await swatchTitles(page);
    const backToReduced = async () => {
        await undo();
        await expect.poll(() => swatchTitles(page)).toEqual(reduced);
        await expect(cleanEdges).toBeEnabled();
    };
    const kind = (name: string) => (request: Record<string, unknown>) =>
        whole(request) && request.kind === name;
    await run('cleanEdges', kind('cleanEdges'), () => cleanEdges.click(), shownSwatches);
    await backToReduced();

    const mergeToggle = page.getByTestId('color-cleanup-merge-toggle');
    const count = page.getByTestId('merge-result-count');
    await run(
        'mergeStats',
        kind('mergeStats'),
        () => mergeToggle.click(),
        async () => {
            await expect(count).toHaveText(/^→ \d+ colors?$/);
            return count.textContent();
        }
    );
    await run(
        'mergeSmallColors',
        kind('mergeSmallColors'),
        () => page.getByTestId('merge-apply').click(),
        shownSwatches
    );
    await backToReduced();
    await mergeToggle.click();
    await expect(count).toBeHidden();

    // A model of fewer colors, since photos already need millions of triangles for those.
    await undo();
    await chooseColors(page, 8);
    await apply.click();
    await settled();
    await expect.poll(async () => (await swatchTitles(page)).length).toBe(8);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
    const requests = watch.requests();
    const askedForWasm = results.kmeans!.job.askedForWasm;
    const building = build3DModel(page, { timeout: stepTimeout(size) });
    // The app asks before it builds a model of a large image.
    if (size === LARGE) await page.getByRole('button', { name: 'Build anyway' }).click();
    const { triangleCount, settings } = await building;
    expect(triangleCount).toBeGreaterThan(50_000);
    // The build gets the kernels ready; an export would not wait long for them.
    if (askedForWasm) await expect.poll(watch.requests).toBeGreaterThan(requests);
    await run(
        'export',
        (request) => request.format === '3mf',
        async () => {
            await page.getByTestId('download-3d-model').click();
            await page.getByTestId('download-3mf').click();
        },
        async () => {
            const parts = await exportedParts(page);
            await expect(page.getByTestId('download-3d-model')).toBeEnabled();
            return { triangleCount, settings, parts };
        }
    );
    return results as Results;
}

function expectSameResults(wasm: Results, js: Results) {
    for (const step of Object.keys(KERNELS) as Step[]) {
        const [a, b] = [wasm[step], js[step]];
        // The count changes no pixels, and the export returns a file.
        if (step !== 'mergeStats' && step !== 'export') {
            expect.soft(a.job.pixels, `${step} returns pixels`).toMatch(/^[0-9a-f]{64}$/);
        }
        expect.soft(a.job.pixels, `${step}: same pixels`).toBe(b.job.pixels);
        expect.soft(a.job.details, `${step}: same statistics`).toBe(b.job.details);
        expect.soft(a.shown, `${step}: same result in the app`).toEqual(b.shown);
    }
}

function report(title: string, wasm: Results, js: Results, problems: string[]) {
    const rows = (Object.keys(KERNELS) as Step[]).map((step) => ({
        step,
        'JavaScript ms': Math.round(js[step].job.ms),
        'WebAssembly ms': Math.round(wasm[step].job.ms),
        kernels: KERNELS[step]
            .map((name) => `${name} ×${wasm[step].job.kernelCalls[name] ?? 0}`)
            .join(', '),
    }));
    console.log(title);
    console.table(rows);
    console.log('Export', wasm.export.shown);
    console.log('Console', new Set(problems.map((text) => text.slice(0, 160))));
}

for (const size of process.env.KROMACUT_E2E_LARGE_IMAGE ? [SMALL, LARGE] : [SMALL]) {
    test(`WebAssembly runs every kernel and matches JavaScript at ${size.width}×${size.height}`, async ({
        appPage: page,
    }) => {
        test.setTimeout(6 * stepTimeout(size));
        const watch = await watchWasmJobs(page, 'served');
        const dialogs = await dismissNativeDialogs(page);
        await initAppStorage(page, { clearStorage: false, e2eHook: true });
        try {
            // On by default. Each backend gets a fresh app, because the print order of colors that
            // come back is kept from one edit to the next, and it decides the model.
            await openFreshApp(page);
            const wasm = await runSteps(page, watch, size);
            const requests = watch.requests();
            expect(requests).toBeGreaterThan(0);
            await openFreshApp(page);
            await setWasmEnabled(page, false);
            const js = await runSteps(page, watch, size);
            report(`${size.width}×${size.height}`, wasm, js, watch.consoleProblems);

            for (const step of Object.keys(KERNELS) as Step[]) {
                expect.soft(wasmProblems(step, wasm[step]), `${step} in WebAssembly`).toEqual([]);
                expect.soft(js[step].job.kernelCalls, `${step} in JavaScript`).toEqual({});
                expect.soft(js[step].job.askedForWasm, `${step} in JavaScript`).toBe(false);
            }
            expect(watch.requests(), 'JavaScript loads no kernels').toBe(requests);
            expect(watch.responses.length).toBeGreaterThan(0);
            for (const response of watch.responses) {
                expect(response).toMatchObject({ status: 200, type: 'application/wasm' });
            }
            expectSameResults(wasm, js);
            const unexpected = /WebAssembly|wasm|worker|uncaught/i;
            expect(watch.consoleProblems.filter((text) => unexpected.test(text))).toEqual([]);
        } finally {
            await watch.dispose();
            await dialogs.dispose();
        }
    });
}

test('without the .wasm file, every step reports a fallback to JavaScript', async ({
    appPage: page,
}) => {
    const watch = await watchWasmJobs(page, 'blocked');
    const dialogs = await dismissNativeDialogs(page);
    await initAppStorage(page, { clearStorage: false, e2eHook: true });
    try {
        await openFreshApp(page);
        const results = await runSteps(page, watch, SMALL);
        for (const step of Object.keys(KERNELS) as Step[]) {
            const { job } = results[step];
            expect.soft(wasmProblems(step, results[step]), step).not.toEqual([]);
            expect.soft(job.kernelCalls, step).toEqual({});
            // After the first failure the app no longer asks for the quantize kernels.
            if (!['wu', 'octree', 'kmeans'].includes(step)) {
                expect.soft(job.fallback, step).toBeTruthy();
            }
        }
        for (const name of ['Quantize', 'Dedither', 'Color cleanup', '3MF export']) {
            expect
                .soft(watch.consoleProblems.join('\n'))
                .toContain(`${name} used JavaScript instead of WebAssembly`);
        }
    } finally {
        await watch.dispose();
        await dialogs.dispose();
    }
});
