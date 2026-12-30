import { expect, test, type Page } from '@playwright/test';
import { STORAGE_KEYS } from './helpers/appStorage';
import { uploadStripesPng } from './helpers/testImages';
import { initAppStorage } from './helpers/workspace';

const COLORS = Array.from({ length: 24 }, (_, i) => `rgb(${i * 10}, ${i * 10}, ${i * 10})`);

/**
 * Counts how often React renders a row of the Manual tab, the same way React's developer tools
 * see it. A row is the only component with both an `fi` and a `hex`.
 */
async function countRowRenders(page: Page) {
    await page.addInitScript(() => {
        interface Fiber {
            type: unknown;
            flags: number;
            memoizedProps: object | null;
            memoizedState: unknown;
            alternate: Fiber | null;
            child: Fiber | null;
            sibling: Fiber | null;
        }
        const PERFORMED_WORK = 1;
        const counter = { rows: 0 };
        const walk = (first: Fiber | null) => {
            for (let fiber = first; fiber; fiber = fiber.sibling) {
                const { alternate: before, memoizedProps: props } = fiber;
                const isRow =
                    typeof fiber.type === 'function' && props && 'fi' in props && 'hex' in props;
                if (
                    isRow &&
                    fiber.flags & PERFORMED_WORK &&
                    (before?.memoizedProps !== props ||
                        before.memoizedState !== fiber.memoizedState)
                ) {
                    counter.rows++;
                }
                // An unchanged child belongs to a part this commit did not render.
                if (fiber.child !== before?.child) walk(fiber.child);
            }
        };
        Object.assign(window, {
            __rowRenders: counter,
            __REACT_DEVTOOLS_GLOBAL_HOOK__: {
                renderers: new Map(),
                supportsFiber: true,
                inject: () => 1,
                onScheduleFiberRoot() {},
                onCommitFiberUnmount() {},
                onPostCommitFiberRoot() {},
                onCommitFiberRoot: (_: number, root: { current: Fiber }) => walk(root.current),
            },
        });
    });
    /** Row renders since the last call, once the page is idle. */
    return () =>
        page.evaluate(async () => {
            await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 50)));
            const counter = (window as unknown as { __rowRenders: { rows: number } }).__rowRenders;
            const { rows } = counter;
            counter.rows = 0;
            return rows;
        });
}

async function openControls(page: Page, paintMode: 'autopaint' | 'manual') {
    await initAppStorage(page, {
        storage: {
            [STORAGE_KEYS.autoPaint]: { schemaVersion: 2, filaments: [], paintMode },
            'kromacut:3d-print-settings': { layerHeight: 0.12, slicerFirstLayerHeight: 0.2 },
        },
    });
    const rowRenders = await countRowRenders(page);
    await page.goto('/app');
    await uploadStripesPng(page, 'grays.png', 96, 8, COLORS);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(rows(page)).toHaveCount(COLORS.length);
    await expect.poll(rowRenders).toBe(0);
    return rowRenders;
}

const rows = (page: Page) =>
    page.locator('[data-card="color-slice-heights"] [data-slot="sortable-item"]');
const heights = (page: Page) =>
    rows(page)
        .locator('input')
        .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));

test('@smoke typing a layer height behind Auto-paint redraws the hidden Manual rows once, afterwards', async ({
    page,
}) => {
    const rowRenders = await openControls(page, 'autopaint');
    await expect(rows(page).first()).toBeHidden();

    // Type without letting a timer run, so a slow machine cannot reach the catch-up in between.
    const whileTyping = await page.getByTestId('print-layer-height').evaluate(async (input) => {
        const counter = (window as unknown as { __rowRenders: { rows: number } }).__rowRenders;
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        for (const typed of ['0.1', '0.14', '0.1', '0.16']) {
            setValue.call(input, typed);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            for (let i = 0; i < 20; i++) await Promise.resolve();
        }
        return counter.rows;
    });
    expect(whileTyping).toBe(0);

    // The hidden rows then follow once, so the switch has nothing left to redraw.
    const expected = ['0.20', ...COLORS.slice(1).map(() => '0.16')];
    await expect.poll(() => heights(page)).toEqual(expected);
    await expect(rows(page).first()).toBeHidden();
    expect(await rowRenders()).toBe(COLORS.length);
    await page.getByRole('tab', { name: 'Manual', exact: true }).click();
    expect(await heights(page)).toEqual(expected);
    expect(await rowRenders()).toBe(0);

    // Heights set by hand are still there after a look at Auto-paint.
    await rows(page).nth(2).locator('input').fill('0.48');
    await page.getByRole('tab', { name: 'Auto-paint', exact: true }).click();
    await expect(rows(page).first()).toBeHidden();
    await page.getByRole('tab', { name: 'Manual', exact: true }).click();
    const kept = await heights(page);
    expect(kept[2]).toBe('0.48');
    expect(kept[3]).toBe('0.16');

    // A new image behind Auto-paint mounts its rows, ready for the switch.
    await page.getByRole('tab', { name: 'Auto-paint', exact: true }).click();
    await uploadStripesPng(page, 'fewer.png', 80, 8, COLORS.slice(0, 10));
    await page.getByRole('button', { name: "Don't save", exact: true }).click();
    await expect(rows(page)).toHaveCount(10);
    await expect(rows(page).first()).toBeHidden();
});

test('@smoke typing a layer height in Manual redraws every row at most twice', async ({ page }) => {
    const rowRenders = await openControls(page, 'manual');
    await page.getByTestId('print-layer-height').fill('0.16');
    await expect.poll(() => heights(page)).toEqual(['0.20', ...COLORS.slice(1).map(() => '0.16')]);
    // Once for the new layer height and once for the heights it resets.
    const renders = await rowRenders();
    expect(renders).toBeGreaterThanOrEqual(COLORS.length);
    expect(renders).toBeLessThanOrEqual(2 * COLORS.length);

    // Settings the heights do not depend on leave the rows alone.
    await page.getByTestId('print-pixel-size').fill('0.2');
    expect(await rowRenders()).toBe(0);
});
