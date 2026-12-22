import { colorNameKey } from './colorNames.ts';
import { translate } from './i18n.ts';
import type { Filament } from '../types/index.ts';

/**
 * A plain name for a filament color in the interface language, such as "Olive". For display only:
 * never store it, export it, or compare it with a real name.
 */
export function suggestedFilamentName(color: string): string {
    const key = colorNameKey(color);
    return key ? translate(`printing:colorNames.${key}`) : color;
}

/** The filament's own name, or the suggested one while it has none. For display only. */
export function filamentDisplayName(filament: Pick<Filament, 'name' | 'color'>): string {
    return filament.name?.trim() || suggestedFilamentName(filament.color);
}
