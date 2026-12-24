import type { Page } from '@playwright/test';

type Point = readonly [x: number, y: number];

/** Real fingers, which the browser may turn into a scroll or a pinch. Chromium only. */
export async function fingers(page: Page) {
    const session = await page.context().newCDPSession(page);
    return {
        /** Where the fingers are now, one point each. */
        down: (...points: Point[]) => send('touchStart', points),
        move: (...points: Point[]) => send('touchMove', points),
        lift: () => send('touchEnd', []),
        /** The browser takes the fingers over, as when it starts to scroll. */
        cancel: () => send('touchCancel', []),
    };
    async function send(
        type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
        points: Point[]
    ) {
        await session.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: points.map(([x, y], id) => ({ x, y, id })),
        });
    }
}
