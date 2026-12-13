import type { Locator, Page } from '@playwright/test';

export type CanvasRect = readonly [x: number, y: number, width: number, height: number, color: string];

interface PngFilePayload {
    name: string;
    mimeType: 'image/png';
    buffer: Buffer;
}

/** Renders filled rectangles on an offscreen browser canvas and returns the PNG buffer. */
export async function renderRectsPng(
    page: Page,
    width: number,
    height: number,
    rects: readonly CanvasRect[]
): Promise<Buffer> {
    const base64 = await page.evaluate(
        ({ width, height, rects }) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d')!;
            for (const [x, y, w, h, color] of rects) {
                ctx.fillStyle = color;
                ctx.fillRect(x, y, w, h);
            }
            return canvas.toDataURL('image/png').split(',')[1];
        },
        { width, height, rects }
    );
    return Buffer.from(base64, 'base64');
}

export async function makeRectsPngFile(
    page: Page,
    name: string,
    width: number,
    height: number,
    rects: readonly CanvasRect[]
): Promise<PngFilePayload> {
    return {
        name,
        mimeType: 'image/png',
        buffer: await renderRectsPng(page, width, height, rects),
    };
}

export async function uploadRectsPng(
    page: Page,
    name: string,
    width: number,
    height: number,
    rects: readonly CanvasRect[]
): Promise<void> {
    await page
        .getByTestId('image-file-input')
        .setInputFiles(await makeRectsPngFile(page, name, width, height, rects));
}

/** Renders equal-width vertical color stripes and uploads them via `image-file-input`. */
export async function uploadStripesPng(
    page: Page,
    name: string,
    width: number,
    height: number,
    colors: readonly string[]
): Promise<void> {
    const stripeWidth = width / colors.length;
    await uploadRectsPng(
        page,
        name,
        width,
        height,
        colors.map((color, index) => [index * stripeWidth, 0, stripeWidth, height, color] as const)
    );
}

/** Dispatches a file drop (and optional dragover) with a synthetic DataTransfer. */
export async function dropFile(
    page: Page,
    target: Locator,
    file: { name: string; mimeType: string; buffer: Buffer | Uint8Array },
    options?: { dragover?: boolean }
): Promise<void> {
    const dataTransfer = await page.evaluateHandle(
        ({ bytes, name, type }) => {
            const transfer = new DataTransfer();
            transfer.items.add(new File([new Uint8Array(bytes)], name, { type }));
            return transfer;
        },
        { bytes: [...file.buffer], name: file.name, type: file.mimeType }
    );
    try {
        if (options?.dragover) await target.dispatchEvent('dragover', { dataTransfer });
        await target.dispatchEvent('drop', { dataTransfer });
    } finally {
        await dataTransfer.dispose();
    }
}
