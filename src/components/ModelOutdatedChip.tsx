import { RotateCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BuildChange } from '../lib/buildFreshness';

/** Changes named in the chip; its tooltip lists the rest. */
const MAX_NAMED = 2;

/** The labels these settings have in the sidebar. */
const CHANGE_LABELS: Record<BuildChange, string> = {
    image: 'workspace:swatchesPanel.imageColors',
    layerHeight: 'printSettingsCard.layerHeight',
    slicerFirstLayerHeight: 'printSettingsCard.firstLayer',
    pixelSize: 'printSettingsCard.pixelSize',
    smoothMeshingStrength: 'printSettingsCard.smoothMeshing',
    filaments: 'autoPaintTab.sectionFilaments',
    baseFilamentId: 'autoPaintTab.baseLayer',
    fillerFilamentId: 'autoPaintTab.hiddenMaterial',
    autoPaintMaxHeight: 'autoPaintTab.maxHeight',
    enhancedColorMatch: 'autoPaintTab.enhancedColorMatching',
    maxRepeatedSwaps: 'autoPaintTab.totalRepeatLimit',
    preserveSeparation: 'autoPaintTab.preserveColorSeparation',
    separationMaxDeltaE: 'autoPaintTab.preserveColorSeparation',
    failOnSeparationError: 'autoPaintTab.preserveColorSeparation',
    heightDithering: 'autoPaintTab.heightDithering',
    omitAtRiskPixels: 'autoPaintTab.omitIsolatedColorSpecks',
    ditherLineWidth: 'printSettingsCard.lineWidth',
    flatPaint: 'autoPaintTab.flatPaint',
    flatPaintFaceUp: 'autoPaintTab.flatPaint',
    regionStacks: 'autoPaintTab.regionStacks',
    regionStacksMaxFilaments: 'autoPaintTab.regionStacks',
    multiHeadMode: 'multiHead.mode',
    multiHeadCount: 'multiHead.mode',
    multiHeadSearchDepth: 'multiHead.mode',
    multiHeadColorMode: 'multiHead.mode',
    optimizerAlgorithm: 'autoPaintTab.sectionOptimizer',
    optimizerSeed: 'autoPaintTab.sectionOptimizer',
    regionWeightingMode: 'autoPaintTab.regionPriority',
    transitionOpacity: 'autoPaintTab.transitionDetail',
};

interface ModelOutdatedChipProps {
    /** What changed since the build; empty when it is not known. */
    changes: readonly BuildChange[];
    canRebuild: boolean;
    onRebuild: () => void;
}

/**
 * Quiet note that the 3D model predates the latest Auto-paint result, naming what changed. It sits in the
 * viewport corner and never covers or dims the model; rebuilding stays optional.
 */
export default function ModelOutdatedChip({
    changes,
    canRebuild,
    onRebuild,
}: ModelOutdatedChipProps) {
    const { t, i18n } = useTranslation('printing');
    const labels = [...new Set(changes.map((change) => t(CHANGE_LABELS[change])))];
    const separator = /^(ja|zh)/.test(i18n.resolvedLanguage ?? '') ? '、' : ', ';
    const hidden = labels.length - MAX_NAMED;
    return (
        <div
            data-testid="model-outdated-chip"
            className="flex items-center gap-1.5 rounded-full border border-border bg-background/90 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur-sm sm:gap-2"
        >
            <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
            {labels.length > 0 ? (
                <span
                    className="flex min-w-0 gap-1"
                    title={t('autoPaintResults.outdatedChanges', {
                        changes: labels.join(separator),
                    })}
                >
                    <span>{t('autoPaintResults.outdatedShort')}</span>
                    <span aria-hidden>·</span>
                    <span className="truncate" data-testid="model-outdated-changes">
                        {labels.slice(0, MAX_NAMED).join(separator)}
                    </span>
                    {hidden > 0 && <span>+{hidden}</span>}
                </span>
            ) : (
                <>
                    <span className="max-sm:sr-only">{t('autoPaintResults.outdatedChip')}</span>
                    <span
                        className="sm:hidden"
                        aria-hidden
                        title={t('autoPaintResults.outdatedTabHint')}
                    >
                        {t('autoPaintResults.outdatedShort')}
                    </span>
                </>
            )}
            <span className="h-3 w-px bg-border" aria-hidden />
            <button
                type="button"
                data-testid="model-outdated-rebuild"
                onClick={onRebuild}
                disabled={!canRebuild}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
                <RotateCw className="h-3 w-3" aria-hidden />
                {t('autoPaintResults.rebuild')}
            </button>
        </div>
    );
}
