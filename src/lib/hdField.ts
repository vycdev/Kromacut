/** Range and text of the fields that show a hiding distance (HD), in mm. */
import { MIN_HIDING_DISTANCE } from './calibration.ts';

export const HD_MIN = MIN_HIDING_DISTANCE;
export const HD_MAX = 2;

/** A typed hiding distance within the range the fields accept. */
export const clampHd = (hd: number) => Math.min(HD_MAX, Math.max(HD_MIN, hd));

/**
 * The HD as a field shows it, rounded to the field's 0.01 step. A measured or downloaded HD keeps
 * its full precision until someone types a different value.
 */
export const hdText = (hd: number) => String(Math.round(hd * 100) / 100);
