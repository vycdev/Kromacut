import { STORAGE_KEYS } from './storageKeys.ts';
import { readJsonStorage, writeJsonStorage } from './storedPreference.ts';

/** The usable area of the user's print bed, in mm. The preview draws it; exports ignore it. */
export interface PrinterBed {
    width: number;
    depth: number;
    /** Typed in, not picked from the list. */
    custom?: boolean;
}

/** Common bed sizes with printers that have them; the names are the same in every language. */
export const COMMON_BEDS: ReadonlyArray<PrinterBed & { printers: string }> = [
    { width: 180, depth: 180, printers: 'Bambu Lab A1 mini, Prusa MINI+' },
    { width: 220, depth: 220, printers: 'Creality Ender-3, K1' },
    { width: 250, depth: 210, printers: 'Prusa MK4' },
    { width: 256, depth: 256, printers: 'Bambu Lab A1, P1, X1' },
    { width: 270, depth: 270, printers: 'Snapmaker U1' },
    { width: 300, depth: 300, printers: 'Creality K1 Max' },
    { width: 350, depth: 350, printers: 'Creality K2 Plus' },
    { width: 360, depth: 360, printers: 'Prusa XL' },
];
export const BED_SIDE = { min: 50, max: 1000 };

const isSide = (value: unknown): value is number =>
    typeof value === 'number' && value >= BED_SIDE.min && value <= BED_SIDE.max;

/** The remembered bed, or null when none was picked and the grid follows the model. */
export function loadPrinterBed(): PrinterBed | null {
    const stored = readJsonStorage(STORAGE_KEYS.printerBed) as Partial<PrinterBed> | null;
    if (!stored || !isSide(stored.width) || !isSide(stored.depth)) return null;
    return { width: stored.width, depth: stored.depth, custom: stored.custom === true };
}

export const savePrinterBed = (bed: PrinterBed | null) =>
    writeJsonStorage(STORAGE_KEYS.printerBed, bed);

const fits = (width: number, depth: number, bed: PrinterBed) =>
    // Sizes are products of rounded settings, so 256 mm can come out a hair over.
    width <= bed.width + 0.001 && depth <= bed.depth + 0.001;

/** The bed as the print would lie on it: turned by 90° when it fits only that way, or not at all. */
export function placeOnBed(
    width: number,
    depth: number,
    bed: PrinterBed
): { width: number; depth: number; fits: boolean } {
    const turned = { width: bed.depth, depth: bed.width };
    if (!fits(width, depth, bed) && fits(width, depth, turned)) return { ...turned, fits: true };
    return { width: bed.width, depth: bed.depth, fits: fits(width, depth, bed) };
}
