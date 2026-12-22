export type SliderGroup = 'light' | 'color' | 'detail';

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
};

function adjustment(group: SliderGroup, key: string, labelKey: string, unit: string): SliderDef {
    return { key, group, labelKey, min: -100, max: 100, step: 1, default: 0, unit };
}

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
    adjustment('color', 'saturation', 'adjustments.saturation', '%'),
    adjustment('color', 'vibrance', 'adjustments.vibrance', '%'),
    {
        key: 'hue',
        group: 'color',
        labelKey: 'adjustments.hue',
        min: -180,
        max: 180,
        step: 1,
        default: 0,
        unitKey: 'adjustments.degrees',
    },
    adjustment('color', 'temperature', 'adjustments.temperature', ''),
    adjustment('color', 'tint', 'adjustments.tint', ''),
    adjustment('detail', 'clarity', 'adjustments.clarity', ''),
];
