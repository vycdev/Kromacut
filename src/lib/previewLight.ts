import { STORAGE_KEYS } from './storageKeys.ts';
import { readJsonStorage, removeStorage, writeJsonStorage } from './storedPreference.ts';

/**
 * Where the main light of the 3D preview stands, as a spot on a half ball over the bed seen from
 * above: 0, 0 is straight overhead and a distance of 1 is just above the horizon. Positive `x` is
 * to the right of the print and positive `y` is behind it.
 */
export interface PreviewLight {
    x: number;
    y: number;
}

/** Any lower and even a flat print would go dark. */
const LOWEST_DEGREES = 8;

/** From behind on the right, 29° above the bed. */
const DEFAULT_DIRECTION = [2, 3, 2] as const;
export const DEFAULT_PREVIEW_LIGHT: PreviewLight = lightFrom(...DEFAULT_DIRECTION);

function lightFrom(x: number, y: number, z: number): PreviewLight {
    const across = Math.hypot(x, y);
    const degrees = (Math.atan2(z, across) * 180) / Math.PI;
    const reach = (90 - degrees) / (90 - LOWEST_DEGREES);
    return { x: (x / across) * reach, y: (y / across) * reach };
}

/** The light's height above the bed in degrees, and its turn in degrees clockwise from the back. */
export function previewLightAngles({ x, y }: PreviewLight): { height: number; turn: number } {
    const height = 90 - Math.min(1, Math.hypot(x, y)) * (90 - LOWEST_DEGREES);
    return { height, turn: ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360 };
}

/** The direction from the print toward the light. */
export function previewLightDirection(light: PreviewLight): [number, number, number] {
    // The untouched light shades exactly as it always did.
    if (light === DEFAULT_PREVIEW_LIGHT) return [...DEFAULT_DIRECTION];
    const { height, turn } = previewLightAngles(light);
    const [up, around] = [(height * Math.PI) / 180, (turn * Math.PI) / 180];
    return [Math.cos(up) * Math.sin(around), Math.cos(up) * Math.cos(around), Math.sin(up)];
}

function load(): PreviewLight {
    const stored = readJsonStorage(STORAGE_KEYS.previewLight) as Partial<PreviewLight> | null;
    const { x, y } = stored ?? {};
    if (!Number.isFinite(x) || !Number.isFinite(y)) return DEFAULT_PREVIEW_LIGHT;
    return withinReach(x as number, y as number);
}

function withinReach(x: number, y: number): PreviewLight {
    const reach = Math.max(1, Math.hypot(x, y));
    return { x: x / reach, y: y / reach };
}

let current: PreviewLight | null = null;
const listeners = new Set<() => void>();

export const getPreviewLight = (): PreviewLight => (current ??= load());

/** Moves the light to a spot, or to the nearest one it can reach. */
export function setPreviewLight(x: number, y: number): void {
    current = withinReach(x, y);
    writeJsonStorage(STORAGE_KEYS.previewLight, current);
    listeners.forEach((listener) => listener());
}

export function resetPreviewLight(): void {
    current = DEFAULT_PREVIEW_LIGHT;
    removeStorage(STORAGE_KEYS.previewLight);
    listeners.forEach((listener) => listener());
}

export function subscribePreviewLight(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
