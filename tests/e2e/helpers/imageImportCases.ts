import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { testAssetPath } from './workspace';

// Every format from the table in #140, imported with its MIME type and with an empty one, as some
// platforms and desktop WebViews report. Each fixture is a 64x40 image with a red top-left, green
// top-right, blue bottom-left and yellow bottom-right quarter, so the preview shows whether it
// arrived upright. The quadrants-exif-N files are the same JPEG tagged with EXIF orientation N.
// Shared by the browser check (Chromium, Firefox and WebKit) and the Windows desktop check
// (WebView2). WebKit, which the macOS and Linux desktop apps use, decodes a few more formats.
export type Expected =
    | { accepted: string; corners: string }
    | { rejected: 'notImage' | 'undecodable' }
    | { rejected: 'unsupported'; format: string };

const UPRIGHT = 'red TL, green TR, blue BL, yellow BR';
const opened = (corners = UPRIGHT, size = '64×40'): Expected => ({ accepted: size, corners });
const undecodable: Expected = { rejected: 'undecodable' };
const notImage: Expected = { rejected: 'notImage' };
// A known format the browser cannot open is named, so the message can suggest PNG or JPEG.
const unsupported = (format: string): Expected => ({ rejected: 'unsupported', format });

type Format = {
    file: string;
    type: string;
    typed: Expected;
    untyped: Expected;
    /** Where WebKit's result differs. */
    webkit?: { typed?: Expected; untyped?: Expected };
};

const FORMATS: Format[] = [
    { file: 'quadrants.jpg', type: 'image/jpeg', typed: opened(), untyped: opened() },
    { file: 'quadrants.png', type: 'image/png', typed: opened(), untyped: opened() },
    // Bytes flipped inside IDAT (#289). Current Firefox and WebKit decode it to a blank image.
    {
        file: 'quadrants-damaged.png',
        type: 'image/png',
        typed: undecodable,
        untyped: undecodable,
    },
    { file: 'quadrants.bmp', type: 'image/bmp', typed: opened(), untyped: opened() },
    { file: 'quadrants.gif', type: 'image/gif', typed: opened(), untyped: opened() },
    { file: 'quadrants.webp', type: 'image/webp', typed: opened(), untyped: opened() },
    { file: 'quadrants.avif', type: 'image/avif', typed: opened(), untyped: opened() },
    // Chromium and Firefox cannot decode HEIC; the refusal names the format.
    {
        file: 'quadrants.heic',
        type: 'image/heic',
        typed: unsupported('HEIC'),
        untyped: unsupported('HEIC'),
        webkit: { typed: opened(), untyped: opened() },
    },
    // Without a type, only the extensions in isImageFile count as images; well-known formats
    // are still named.
    {
        file: 'quadrants.tiff',
        type: 'image/tiff',
        typed: unsupported('TIFF'),
        untyped: unsupported('TIFF'),
        webkit: { typed: opened() },
    },
    {
        file: 'quadrants.jp2',
        type: 'image/jp2',
        typed: unsupported('JPEG 2000'),
        untyped: unsupported('JPEG 2000'),
    },
    {
        file: 'quadrants.psd',
        type: 'image/vnd.adobe.photoshop',
        typed: unsupported('PSD'),
        untyped: unsupported('PSD'),
    },
    { file: 'quadrants.tga', type: 'image/x-tga', typed: undecodable, untyped: notImage },
    {
        file: 'quadrants.pdf',
        type: 'application/pdf',
        typed: unsupported('PDF'),
        untyped: unsupported('PDF'),
    },
    { file: 'quadrants.svg', type: 'image/svg+xml', typed: opened(), untyped: notImage },
    // Phone photos stored sideways must load as an <img> shows them.
    {
        file: 'quadrants-exif-3.jpg',
        type: 'image/jpeg',
        typed: opened('red BR, green BL, blue TR, yellow TL'),
        untyped: opened('red BR, green BL, blue TR, yellow TL'),
    },
    {
        file: 'quadrants-exif-6.jpg',
        type: 'image/jpeg',
        typed: opened('red TR, green BR, blue TL, yellow BL', '40×64'),
        untyped: opened('red TR, green BR, blue TL, yellow BL', '40×64'),
    },
    {
        file: 'quadrants-exif-8.jpg',
        type: 'image/jpeg',
        typed: opened('red BL, green TL, blue BR, yellow TR', '40×64'),
        untyped: opened('red BL, green TL, blue BR, yellow TR', '40×64'),
    },
];

export interface ImportCase {
    /** The test title, such as "quadrants.png with its type: opens at 64×40". */
    title: string;
    file: string;
    mimeType: string;
    expected: Expected;
    /** WebKit's result, where it differs from expected. */
    webkitExpected?: Expected;
}

const outcome = (expected: Expected) =>
    'accepted' in expected ? `opens at ${expected.accepted}` : `is refused as ${expected.rejected}`;

/** Every format, once with its MIME type and once with an empty one. */
export const IMPORT_CASES: ImportCase[] = FORMATS.flatMap(
    ({ file, type, typed, untyped, webkit }) =>
        (
            [
                ['with its type', type, typed, webkit?.typed],
                ['without a type', '', untyped, webkit?.untyped],
            ] as const
        ).map(([label, mimeType, expected, webkitExpected]) => ({
            title: `${file} ${label}: ${outcome(expected)}${
                webkitExpected ? ` (WebKit: ${outcome(webkitExpected)})` : ''
            }`,
            file,
            mimeType,
            expected,
            webkitExpected,
        }))
);

/** Where each quarter's color sits in the preview, relative to the middle of all four. */
export async function previewCorners(page: Page): Promise<string> {
    const canvas = page.getByTestId('canvas-preview').locator('canvas').first();
    return canvas.evaluate((element: HTMLCanvasElement) => {
        const { width, height } = element;
        const data = element.getContext('2d')!.getImageData(0, 0, width, height).data;
        const colors = {
            red: [220, 30, 30],
            green: [30, 180, 40],
            blue: [30, 60, 220],
            yellow: [240, 210, 30],
        };
        const sums = Object.fromEntries(Object.keys(colors).map((name) => [name, [0, 0, 0]]));
        for (let i = 0; i < data.length; i += 4) {
            for (const [name, [r, g, b]] of Object.entries(colors)) {
                const distance =
                    Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b);
                if (distance < 45) {
                    const pixel = i / 4;
                    sums[name][0] += pixel % width;
                    sums[name][1] += Math.floor(pixel / width);
                    sums[name][2] += 1;
                }
            }
        }
        const found = Object.values(sums).filter(([, , count]) => count > 0);
        const centerX = found.reduce((sum, [x, , count]) => sum + x / count, 0) / found.length;
        const centerY = found.reduce((sum, [, y, count]) => sum + y / count, 0) / found.length;
        return Object.entries(sums)
            .map(([name, [x, y, count]]) =>
                count === 0
                    ? `${name} missing`
                    : `${name} ${y / count < centerY ? 'T' : 'B'}${x / count < centerX ? 'L' : 'R'}`
            )
            .join(', ');
    });
}

/**
 * Imports the case's fixture over the loaded sample and checks the outcome. The File is built in
 * the page, because setInputFiles fills in a type from the file name.
 */
export async function importAndCheck(
    page: Page,
    { file, mimeType, expected: defaultExpected, webkitExpected }: ImportCase,
    browserName?: string
) {
    const expected = (browserName === 'webkit' && webkitExpected) || defaultExpected;
    const bytes = [...readFileSync(testAssetPath(`image-formats/${file}`))];
    await page.getByTestId('image-file-input').evaluate(
        (input: HTMLInputElement, { bytes, file, mimeType }) => {
            const transfer = new DataTransfer();
            transfer.items.add(new File([new Uint8Array(bytes)], file, { type: mimeType }));
            input.files = transfer.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
        },
        { bytes, file, mimeType }
    );

    const error = page.getByTestId('image-import-error');
    if ('accepted' in expected) {
        await expect(
            page.getByText(`${expected.accepted.replace('×', ' × ')} px`, { exact: true })
        ).toBeVisible();
        await expect(error).toHaveCount(0);
        await expect.poll(() => previewCorners(page)).toBe(expected.corners);
    } else {
        await expect(error).toBeVisible();
        await expect(error).toContainText(
            expected.rejected === 'unsupported'
                ? `“${file}” is a ${expected.format} file, which this browser can't open.`
                : expected.rejected === 'notImage'
                  ? 'Please upload an image file'
                  : `“${file}” could not be read as an image. Your current image was kept.`
        );
        await expect(page.getByText('1024 × 1024 px', { exact: true })).toBeVisible();
    }
}
