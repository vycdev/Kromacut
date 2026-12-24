import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { englishMessageText } from '../src/lib/messageError.ts';
import type { MessageCode } from '../src/types/index.ts';
import { loadViteModule } from './helpers/viteModule.ts';

// Typed by hand: the hook's module imports components, which this project's test types do not
// compile.
interface AppHandlers {
    onExportStl: () => Promise<void>;
    onExport3MF: () => Promise<void>;
}
interface AppHandlersModule {
    useAppHandlers: (params: object) => AppHandlers;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Replaces the browser globals an export touches, so it runs to a browser download. */
function stubBrowser() {
    const names = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
    const descriptors = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    const values = {
        window: { __KROMACUT_LAST_MESH: { userData: {} } },
        document: {
            createElement: () => ({ click() {}, remove() {} }),
            body: { appendChild() {} },
            addEventListener() {},
            removeEventListener() {},
        },
        requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
        cancelAnimationFrame: clearTimeout,
    };
    for (const name of names) {
        Object.defineProperty(globalThis, name, { configurable: true, value: values[name] });
    }
    return () =>
        names.forEach((name, index) => {
            const descriptor = descriptors[index];
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        });
}

for (const [handler, title] of [
    ['onExportStl', 'Exporting STL'],
    ['onExport3MF', 'Exporting 3MF'],
] as const) {
    test(`${handler} started right after another export keeps its own progress title`, async () => {
        const { useAppHandlers } = await loadViteModule<AppHandlersModule>(
            '/src/hooks/useAppHandlers.ts'
        );
        const restore = stubBrowser();
        try {
            const titles: string[] = [];
            let hold: Promise<void> | null = null;
            const exportBlob = async () => {
                await hold;
                return new Blob(['model']);
            };
            let handlers!: AppHandlers;
            function Probe() {
                handlers = useAppHandlers({
                    beginEdit: () => null,
                    canvasPreviewRef: { current: null },
                    invalidate: () => {},
                    setImage: () => {},
                    setExportingSTL: () => {},
                    setExportProgress: () => {},
                    setExportStep: (step: { title: MessageCode }) =>
                        titles.push(englishMessageText(step.title)),
                    exportingSTL: false,
                    threeDBuildBusy: false,
                    exportObjectToStlBlob: exportBlob,
                    exportObjectTo3MFBlob: exportBlob,
                    applyQuantize: async () => {},
                    swatches: [],
                });
                return null;
            }
            renderToStaticMarkup(createElement(Probe));

            await handlers[handler]();

            // The next export starts before the first one's 300 ms reset fires, and holds its
            // progress on screen past that reset.
            let release!: () => void;
            hold = new Promise((resolve) => (release = resolve));
            const second = handlers[handler]();
            await wait(450);
            assert.equal(titles.at(-1), title);

            release();
            await second;
            await wait(350);
            assert.equal(titles.at(-1), 'Exporting model', 'the finished export still resets');
        } finally {
            restore();
        }
    });
}
