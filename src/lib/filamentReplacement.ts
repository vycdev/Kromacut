/**
 * Replacing one of the working filaments with one the user owns (#452): which owned filaments to
 * suggest, and the build settings with the replacement in place. Nothing here applies anything.
 */
import type { BuildSettings, Filament } from '../types/index.ts';
import { activeFrontlitCalibration } from './calibration.ts';
import { deltaE2000Lab, srgbChannelsToLab } from './colorDifference.ts';
import { parseHexRgb } from './colorSpace.ts';
import {
    filamentKey,
    sameFilament,
    toLibraryFilament,
    withLibrarySlicerSettings,
    type LibraryFilament,
} from './filamentLibrary.ts';
import { randomUuid } from './uuid.ts';

/** Up to this color difference a replacement reads as the same color family at a glance. */
const CLOSE_REPLACEMENT_DELTA_E = 6;
/** One doubling of the hiding distance ranks like this much color difference. */
const DELTA_E_PER_HD_DOUBLING = 3;

export interface ReplacementOption {
    filament: Filament;
    /** CIEDE2000 to the replaced filament's color. */
    deltaE: number;
    /** Similar enough in color, and no more than twice or half the hiding distance. */
    close: boolean;
    /** Already one of the working filaments, so replacing leaves one filament fewer. */
    loaded: boolean;
}

const labOf = (color: string) => {
    const [r, g, b] = parseHexRgb(color) ?? [0, 0, 0];
    return srgbChannelsToLab(r, g, b);
};

/**
 * Owned filaments that can take `target`'s place, the most similar first. The copy used is the
 * working one, else the selected profile's, which its measurements know by id, else a calibrated
 * one from another profile, else the library's.
 */
export function replacementOptions(
    target: Filament,
    library: readonly LibraryFilament[],
    working: readonly Filament[],
    selectedProfile: readonly Filament[],
    otherProfiles: readonly (readonly Filament[])[]
): ReplacementOption[] {
    const calibrated = new Map<string, Filament>();
    for (const filament of otherProfiles.flat()) {
        const key = filamentKey(filament);
        if (!calibrated.has(key) && activeFrontlitCalibration(filament)) {
            calibrated.set(key, filament);
        }
    }
    const targetLab = labOf(target.color);
    return library
        .filter((entry) => !sameFilament(entry, target))
        .map((entry) => {
            const loaded = working.find((filament) => sameFilament(filament, entry));
            const copy = loaded ??
                selectedProfile.find((saved) => sameFilament(saved, entry)) ?? {
                    ...(calibrated.get(filamentKey(entry)) ?? toLibraryFilament(entry)),
                    id: randomUuid(),
                };
            // The library owns the slicer settings, and an older profile can hold others.
            const [filament] = withLibrarySlicerSettings([copy], [entry]);
            const deltaE = deltaE2000Lab(targetLab, labOf(filament.color));
            const hdDoublings = Math.abs(Math.log2(filament.td / target.td)) || 0;
            return {
                option: {
                    filament,
                    deltaE,
                    close: deltaE <= CLOSE_REPLACEMENT_DELTA_E && hdDoublings <= 1,
                    loaded: !!loaded,
                },
                rank: deltaE + hdDoublings * DELTA_E_PER_HD_DOUBLING,
            };
        })
        .sort(
            (a, b) =>
                Number(b.option.close) - Number(a.option.close) ||
                a.rank - b.rank ||
                (filamentKey(a.option.filament) < filamentKey(b.option.filament) ? -1 : 1)
        )
        .map(({ option }) => option);
}

/** The settings a replacement changes. */
export type ReplacedFilaments = Pick<
    BuildSettings,
    'filaments' | 'baseFilamentId' | 'fillerFilamentId'
>;

/**
 * `settings` with `replacement` in `target`'s place, also as the base layer and the filler. Every
 * working copy of the target goes, since a copy left behind would still need it. A replacement
 * that is loaded already takes over instead of being listed twice.
 */
export function replaceFilament(
    { filaments, baseFilamentId, fillerFilamentId }: ReplacedFilaments,
    target: Filament,
    replacement: Filament
): ReplacedFilaments {
    const removed = new Set(
        filaments.filter((filament) => sameFilament(filament, target)).map(({ id }) => id)
    );
    const loaded = filaments.find(
        (filament) => !removed.has(filament.id) && sameFilament(filament, replacement)
    );
    // The profile's measurements know their filaments by id, so it stays when only the replaced
    // one has it too. They also check the color, so they never pass to another filament.
    const taken = filaments.some(({ id }) => id === replacement.id && !removed.has(id));
    const next = loaded ?? { ...replacement, id: taken ? randomUuid() : replacement.id };
    const remap = (id: string | null) => (id !== null && removed.has(id) ? next.id : id);
    const at = filaments.findIndex(({ id }) => removed.has(id));
    return {
        filaments: filaments.flatMap((filament, index) => {
            if (!removed.has(filament.id)) return [filament];
            return index === at && !loaded ? [next] : [];
        }),
        baseFilamentId: remap(baseFilamentId),
        fillerFilamentId: remap(fillerFilamentId),
    };
}
