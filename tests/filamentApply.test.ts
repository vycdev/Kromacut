import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadViteModule } from './helpers/viteModule.ts';

// Typed by hand: the hook's module imports components, which this project's test types do not
// compile.
interface AppHandlers {
    onApplyColorReplacements: (replacements: Record<string, string>) => boolean;
}
interface AppHandlersModule {
    useAppHandlers: (params: object) => AppHandlers;
}

const REPLACEMENTS = { '#c83228ff': '#C12E1F' };

/**
 * Renders the handlers around a canvas whose worker render is held until `finish` is called,
 * and records what the Apply did.
 */
async function setup() {
    const { useAppHandlers } = await loadViteModule<AppHandlersModule>(
        '/src/hooks/useAppHandlers.ts'
    );
    const log = {
        renders: [] as unknown[][],
        images: [] as [string, boolean | undefined][],
        invalidated: 0,
        locks: 0,
        unlocks: 0,
        busy: [] as boolean[],
        alerts: [] as string[],
    };
    let imageCurrent = true;
    let finish!: (blob: Blob | null) => void;
    let rendered!: Promise<void>;
    const preview = {
        hasPendingTouchUps: () => false,
        exportAdjustedImageBlob: (...args: unknown[]) => {
            log.renders.push(args);
            const result = new Promise<Blob | null>((resolve) => (finish = resolve));
            rendered = result.then(() => new Promise((resolve) => setTimeout(resolve, 0)));
            return result;
        },
    };
    let lockFree = true;
    let handlers!: AppHandlers;
    function Probe() {
        handlers = useAppHandlers({
            beginExclusiveEdit: () => {
                if (!lockFree) return null;
                lockFree = false;
                log.locks++;
                return () => imageCurrent;
            },
            endExclusiveEdit: () => {
                lockFree = true;
                log.unlocks++;
            },
            canvasPreviewRef: { current: preview },
            imageSrc: 'blob:image',
            invalidate: () => log.invalidated++,
            setImage: (url: string, push?: boolean) => log.images.push([url, push]),
            setExportingSTL: () => {},
            setExportProgress: () => {},
            exportingSTL: false,
            threeDBuildBusy: false,
            exportObjectToStlBlob: async () => new Blob(),
            exportObjectTo3MFBlob: async () => new Blob(),
            onSwatchRemapBusyChange: (busy: boolean) => log.busy.push(busy),
        });
        return null;
    }
    renderToStaticMarkup(createElement(Probe));
    return {
        handlers,
        log,
        finish: async (blob: Blob | null) => {
            finish(blob);
            await rendered;
        },
        changeImage: () => (imageCurrent = false),
        holdLock: () => (lockFree = false),
    };
}

/** Records `alert` calls instead of needing a browser. */
async function withAlerts<T>(alerts: string[], run: () => Promise<T>) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'alert');
    Object.defineProperty(globalThis, 'alert', {
        configurable: true,
        value: (message: string) => alerts.push(message),
    });
    const warn = console.warn;
    console.warn = () => {};
    try {
        return await run();
    } finally {
        console.warn = warn;
        if (descriptor) Object.defineProperty(globalThis, 'alert', descriptor);
        else Reflect.deleteProperty(globalThis, 'alert');
    }
}

test('an Apply whose image changes while it renders drops the stale result', async () => {
    const { handlers, log, finish, changeImage } = await setup();
    await withAlerts(log.alerts, async () => {
        assert.equal(handlers.onApplyColorReplacements(REPLACEMENTS), true);
        // Only the chosen colors are baked in: default adjustments, the exact replacements.
        assert.deepEqual(log.renders, [[{}, REPLACEMENTS]]);
        // A second Apply can't start while the first one holds the lock.
        assert.equal(handlers.onApplyColorReplacements(REPLACEMENTS), false);

        changeImage();
        await finish(new Blob(['stale']));
    });
    assert.deepEqual(log.images, [], 'the stale render never becomes the image');
    assert.equal(log.invalidated, 0);
    assert.deepEqual(log.alerts, [], 'a cancelled Apply is not an error');
    assert.deepEqual([log.locks, log.unlocks], [1, 1], 'the lock is released');
    assert.deepEqual(log.busy, [true, false]);
});

test('an Apply whose render yields nothing on the same image tells the user', async () => {
    const { handlers, log, finish } = await setup();
    await withAlerts(log.alerts, async () => {
        assert.equal(handlers.onApplyColorReplacements(REPLACEMENTS), true);
        await finish(null);
    });
    assert.deepEqual(log.images, []);
    assert.deepEqual(log.alerts, ['The filament colors could not be applied. Try again.']);
    assert.deepEqual([log.locks, log.unlocks], [1, 1]);
    assert.deepEqual(log.busy, [true, false]);
});

test('a finished Apply commits one Undo step, and a held lock refuses to start', async () => {
    const { handlers, log, finish } = await setup();
    await withAlerts(log.alerts, async () => {
        assert.equal(handlers.onApplyColorReplacements(REPLACEMENTS), true);
        await finish(new Blob(['png'], { type: 'image/png' }));
    });
    assert.equal(log.images.length, 1);
    assert.equal(log.images[0][1], true, 'pushed as a new history step');
    assert.equal(log.invalidated, 1);
    assert.deepEqual(log.alerts, []);

    const blocked = await setup();
    blocked.holdLock();
    assert.equal(blocked.handlers.onApplyColorReplacements(REPLACEMENTS), false);
    assert.deepEqual(blocked.log.renders, []);
    assert.deepEqual(blocked.log.busy, []);
    // Nothing chosen is nothing to apply.
    const empty = await setup();
    assert.equal(empty.handlers.onApplyColorReplacements({}), false);
});
