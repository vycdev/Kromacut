import {
    styleStrengthKey,
    STYLE_STRENGTH_MAX,
    STYLE_STRENGTH_MIN,
    type ImageStyleId,
} from './imageStyles.ts';

type SliderGroup = 'style' | 'light' | 'color' | 'detail';

export type SliderDef = {
    key: string;
    /** The heading the slider is listed under. */
    group: SliderGroup;
    labelKey: string;
    min: number;
    max: number;
    step: number;
    default: number;
    unit?: string;
    unitKey?: string;
    /** CSS colors along the track, from the lowest to the highest value. */
    trackColors?: string[];
};

function adjustment(
    group: SliderGroup,
    key: string,
    labelKey: string,
    unit: string,
    trackColors?: string[]
): SliderDef {
    return { key, group, labelKey, min: -100, max: 100, step: 1, default: 0, unit, trackColors };
}

/** The strength of a style preset, listed with the presets while one is on. */
export const styleStrengthDef = (id: ImageStyleId): SliderDef => ({
    key: styleStrengthKey(id),
    group: 'style',
    labelKey: 'adjustments.styleStrength',
    min: STYLE_STRENGTH_MIN,
    max: STYLE_STRENGTH_MAX,
    step: 1,
    default: STYLE_STRENGTH_MAX,
    unit: '%',
});

export const SLIDER_DEFS: SliderDef[] = [
    {
        key: 'exposure',
        group: 'light',
        labelKey: 'adjustments.exposure',
        min: -3,
        max: 3,
        step: 0.01,
        default: 0,
        unitKey: 'adjustments.stops',
    },
    adjustment('light', 'contrast', 'adjustments.contrast', '%'),
    adjustment('light', 'highlights', 'adjustments.highlights', '%'),
    adjustment('light', 'shadows', 'adjustments.shadows', '%'),
    adjustment('light', 'whites', 'adjustments.whites', '%'),
    adjustment('light', 'blacks', 'adjustments.blacks', '%'),
    adjustment('color', 'saturation', 'adjustments.saturation', '%', [
        'hsl(265 0% 62%)',
        'hsl(265 45% 62%)',
        'hsl(265 95% 62%)',
    ]),
    adjustment('color', 'vibrance', 'adjustments.vibrance', '%', [
        'hsl(265 10% 62%)',
        'hsl(265 45% 62%)',
        'hsl(265 75% 62%)',
    ]),
    {
        key: 'hue',
        group: 'color',
        labelKey: 'adjustments.hue',
        min: -180,
        max: 180,
        step: 1,
        default: 0,
        unitKey: 'adjustments.degrees',
        // What red turns into; it comes full circle at both ends.
        trackColors: [180, 240, 300, 0, 60, 120, 180].map((hue) => `hsl(${hue} 80% 55%)`),
    },
    adjustment('color', 'temperature', 'adjustments.temperature', '', [
        'hsl(215 90% 60%)',
        'var(--border)',
        'hsl(35 95% 55%)',
    ]),
    adjustment('color', 'tint', 'adjustments.tint', '', [
        'hsl(130 55% 48%)',
        'var(--border)',
        'hsl(300 75% 60%)',
    ]),
    adjustment('detail', 'clarity', 'adjustments.clarity', ''),
];
