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
    };
    async function send(type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) {
        await session.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: points.map(([x, y], id) => ({ x, y, id })),
        });
    }
}
