export type SliderDef = {
    key: string;
    labelKey: string;
    min: number;
    max: number;
    step: number;
    default: number;
    unit?: string;
    unitKey?: string;
};

function adjustment(key: string, labelKey: string, unit: string): SliderDef {
    return { key, labelKey, min: -100, max: 100, step: 1, default: 0, unit };
}

export const SLIDER_DEFS: SliderDef[] = [
    {
        key: 'exposure',
        labelKey: 'adjustments.exposure',
        min: -3,
        max: 3,
        step: 0.01,
        default: 0,
        unitKey: 'adjustments.stops',
    },
    adjustment('contrast', 'adjustments.contrast', '%'),
    adjustment('highlights', 'adjustments.highlights', '%'),
    adjustment('shadows', 'adjustments.shadows', '%'),
    adjustment('whites', 'adjustments.whites', '%'),
    adjustment('blacks', 'adjustments.blacks', '%'),
    adjustment('saturation', 'adjustments.saturation', '%'),
    adjustment('vibrance', 'adjustments.vibrance', '%'),
    {
        key: 'hue',
        labelKey: 'adjustments.hue',
        min: -180,
        max: 180,
        step: 1,
        default: 0,
        unitKey: 'adjustments.degrees',
    },
    adjustment('temperature', 'adjustments.temperature', ''),
    adjustment('tint', 'adjustments.tint', ''),
    adjustment('clarity', 'adjustments.clarity', ''),
];

export default SLIDER_DEFS;
