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

/** The filament's name, its brand, or the suggested name. For display only. */
export function filamentOrBrandName(filament: Pick<Filament, 'name' | 'brand' | 'color'>): string {
    return filament.name || filament.brand || suggestedFilamentName(filament.color);
}

/**
 * The name of the filament printing `color`, for a build that knows only colors. Filaments that
 * share a color under different names get the plain color name, and so do Manual mode's colors.
 */
export function filamentNameForColor(
    color: string,
    filaments: ReadonlyArray<Pick<Filament, 'name' | 'color'>> = []
): string {
    const key = color.toLowerCase();
    const names = new Set(
        filaments
            .filter((filament) => filament.color.toLowerCase() === key)
            .map((filament) => filamentDisplayName(filament))
    );
    return names.size === 1 ? [...names][0] : suggestedFilamentName(color);
}
