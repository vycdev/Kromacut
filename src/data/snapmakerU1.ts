import { sanitizeAppearanceProfile } from '../lib/appearanceProfile.ts';
import matrices from './snapmakerU1Matrices.json' with { type: 'json' };

// Parsed once, even when the template is reselected or the 3D panel remounts.
export const appearance = sanitizeAppearanceProfile(matrices);
if (appearance?.stackMatrices?.length !== 4) throw new Error('Invalid Snapmaker U1 matrices');
