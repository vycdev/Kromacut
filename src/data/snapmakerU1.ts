import { type AppearanceProfileV1, sanitizeAppearanceProfile } from '../lib/appearanceProfile.ts';

export function parseSnapmakerAppearance(matrices: unknown) {
    const appearance = sanitizeAppearanceProfile(matrices);
    if (appearance?.stackMatrices?.length !== 4) throw new Error('Invalid Snapmaker U1 matrices');
    return appearance;
}

// Fetch the bundled asset on demand. A failed dynamic import would stay failed until reload.
let cached: AppearanceProfileV1 | undefined;
export async function loadSnapmakerAppearance() {
    if (cached) return cached;
    const response = await fetch(new URL('./snapmakerU1Matrices.json', import.meta.url));
    if (!response.ok) throw new Error('Could not load Snapmaker U1 matrices');
    cached = parseSnapmakerAppearance(await response.json());
    return cached;
}
