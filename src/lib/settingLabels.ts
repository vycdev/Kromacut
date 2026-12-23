import type { BuildSettings } from '../types/index.ts';

/** The panel's names of the settings an Auto-paint build reads, as `printing` keys. */
export const SETTING_LABELS = {
    layerHeight: 'printSettingsCard.layerHeight',
    slicerFirstLayerHeight: 'printSettingsCard.firstLayer',
    pixelSize: 'printSettingsCard.pixelSize',
    smoothMeshingStrength: 'printSettingsCard.smoothMeshing',
    filaments: 'autoPaintTab.sectionFilaments',
    autoPaintMaxHeight: 'autoPaintTab.maxHeight',
    enhancedColorMatch: 'autoPaintTab.enhancedColorMatching',
    keepShading: 'autoPaintTab.detail',
    preserveSeparation: 'autoPaintTab.detail',
    heightDithering: 'autoPaintTab.detail',
    separationMaxDeltaE: 'autoPaintTab.uniqueMatchLimitE',
    failOnSeparationError: 'autoPaintTab.requireAUniqueMatchForEveryColor',
    maxRepeatedSwaps: 'autoPaintTab.totalRepeatLimit',
    transitionOpacity: 'autoPaintTab.transitionDetail',
    ditherLineWidth: 'printSettingsCard.lineWidth',
    omitAtRiskPixels: 'autoPaintTab.omitIsolatedColorSpecks',
    flatPaint: 'autoPaintTab.flatPaint',
    flatPaintFaceUp: 'autoPaintTab.faceUpNoClearLayer',
    regionStacks: 'autoPaintTab.regionStacks',
    regionStacksMaxFilaments: 'autoPaintTab.regionStacksMaxFilaments',
    optimizerAlgorithm: 'autoPaintTab.algorithm',
    optimizerSeed: 'autoPaintTab.seedOptional',
    regionWeightingMode: 'autoPaintTab.regionPriority',
    importantAreaStrength: 'autoPaintTab.importantArea',
    multiHeadMode: 'multiHead.mode',
    multiHeadCount: 'multiHead.headCount',
    multiHeadSearchDepth: 'multiHead.searchDepth',
    multiHeadColorMode: 'multiHead.colorGrouping',
    fillerFilamentId: 'autoPaintTab.hiddenMaterial',
    baseFilamentId: 'autoPaintTab.baseLayer',
    printProfile: 'printProfile.choose',
    filamentSwaps: 'printSettingsCard.filamentSwaps',
} as const satisfies Record<
    // Kept results are all Auto-paint builds, and the wedge's layer height never reaches one.
    Exclude<keyof BuildSettings, 'paintMode' | 'calibrationLayerHeight'>,
    string
>;

export type SettingLabelKey = keyof typeof SETTING_LABELS;
