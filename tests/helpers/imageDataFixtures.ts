import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { readPngFixture, testAssetsRoot } from '../imageFixtures.ts';

export function sha256Rgba(data: Uint8ClampedArray): string {
    return createHash('sha256').update(data).digest('hex');
}

export function roccoImageData(): ImageData {
    const png = readPngFixture(resolve(testAssetsRoot, 'rocco__source.png'));
    return {
        data: new Uint8ClampedArray(png.rgba),
        width: png.width,
        height: png.height,
    } as ImageData;
}

export function createGradientImageData(width = 128, height = 128): ImageData {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4;
            data[offset] = Math.round((x / (width - 1)) * 255);
            data[offset + 1] = Math.round((y / (height - 1)) * 255);
            data[offset + 2] = Math.round(((x + y) / (width + height - 2)) * 255);
            data[offset + 3] = 255;
        }
    }
    return { data, width, height } as ImageData;
}

export function countVisibleColors(data: Uint8ClampedArray): number {
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    }
    return colors.size;
}

export function imageFrom(
    width: number,
    height: number,
    pixel: (x: number, y: number) => [number, number, number, number]
): ImageData {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
    }
    return { data, width, height } as ImageData;
}

export function copyImageData(image: ImageData): ImageData {
    return {
        data: new Uint8ClampedArray(image.data),
        width: image.width,
        height: image.height,
    } as ImageData;
}
