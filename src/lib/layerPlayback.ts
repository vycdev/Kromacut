import { STORAGE_KEYS } from './storageKeys.ts';
import { createEnumPreference } from './storedPreference.ts';

/** How fast Play layers runs, as a multiple of the normal speed. */
export const PLAY_SPEEDS = ['1', '2', '4'] as const;
export type PlaySpeed = (typeof PLAY_SPEEDS)[number];

const playSpeed = createEnumPreference(STORAGE_KEYS.playSpeed, PLAY_SPEEDS, '1');
export const loadPlaySpeed = (): PlaySpeed => playSpeed.load();
export const savePlaySpeed = (speed: PlaySpeed): void => playSpeed.save(speed);

export const nextPlaySpeed = (speed: PlaySpeed): PlaySpeed =>
    PLAY_SPEEDS[(PLAY_SPEEDS.indexOf(speed) + 1) % PLAY_SPEEDS.length];

/** At normal speed Play runs about this long, whatever the layer count, within the step limits. */
const LAYER_PLAY_MS = 5000;
const LAYER_PLAY_STEP_MS = { min: 40, max: 350 };

/**
 * One tick of playback: how long to wait and how many layers to add then. A tick never gets
 * shorter than the smallest step, so fast playback of tall prints adds several layers at once
 * instead of drawing more often.
 */
export function layerPlayTick(layerCount: number, speed: PlaySpeed) {
    const { min, max } = LAYER_PLAY_STEP_MS;
    const layerMs = Math.max(min, Math.min(max, LAYER_PLAY_MS / layerCount)) / Number(speed);
    const layers = Math.max(1, Math.ceil(min / layerMs));
    return { ms: layerMs * layers, layers };
}
