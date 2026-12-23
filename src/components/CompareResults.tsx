import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Bookmark, RotateCw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BuildSettings, Filament } from '../types';
import type { CurrentResult } from '../hooks/useKeptResults';
import { detailModeOf, type DetailMode } from '../lib/buildSettings';
import { filamentDisplayName } from '../lib/filamentNames';
import {
    differentBuildSettings,
    MAX_KEPT_RESULTS,
    needsRebuild,
    sameFilament,
    type KeptResult,
    type KeptResultStats,
} from '../lib/keptResults';
import { formatFixed, formatTrimmed } from '../lib/numberFormat';
import { effectiveFilamentSwaps } from '../lib/swapPauses';
import { cn } from '../lib/utils';
import PlanComparison, { type PlanComparisonPlan } from './PlanComparison';
import { Button } from './ui/button';

interface CompareResultsProps {
    kept: KeptResult[];
    /** The kept result on the left. */
    selected: KeptResult;
    onSelect: (id: string) => void;
    current: CurrentResult;
    /** The kept result the current model is, if any. */
    currentKept: KeptResult | undefined;
    /** Kept from another version of the 2D image. */
    fromOtherImage: (result: KeptResult) => boolean;
    /** The settings in the panel, which can differ from the current build's. */
    settings: BuildSettings;
    /** Auto-paint has another plan than the built one, as after a change of profile. */
    modelOutdated: boolean;
    /** Auto-paint is done, so the settings can be built. */
    canRebuild: boolean;
    onRebuild: () => void;
    /** A build is on its way. */
    building: boolean;
    keeping: boolean;
    full: boolean;
    onKeep: () => void;
    /** Restores can start now. */
    canUse: boolean;
    onUse: (result: KeptResult) => void;
    onRemove: (id: string) => void;
}

/** An object URL for a stored picture, released with it. */
function usePictureUrl(png: Blob | undefined): string | null {
    const [url, setUrl] = useState<{ png: Blob; src: string } | null>(null);
    useEffect(() => {
        if (!png) return;
        const src = URL.createObjectURL(png);
        setUrl({ png, src });
        return () => URL.revokeObjectURL(src);
    }, [png]);
    return url && url.png === png ? url.src : null;
}

function KeptThumbnail({
    result,
    label,
    selected,
    onSelect,
}: {
    result: KeptResult;
    label: string;
    selected: boolean;
    onSelect: () => void;
}) {
    const src = usePictureUrl(result.picture.png);
    return (
        <button
            type="button"
            aria-label={label}
            aria-pressed={selected}
            title={label}
            onClick={onSelect}
            data-testid="compare-thumbnail"
            className={cn(
                'size-12 overflow-hidden rounded-md border bg-muted p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected ? 'border-primary' : 'border-border hover:border-primary/50'
            )}
        >
            {src && <img src={src} alt="" className="size-full object-contain" />}
        </button>
    );
}

/** A filament's color, or the checkerboard for the clear one. */
const Swatch = ({ color }: { color?: string }) => (
    <span
        className="inline-block size-4 shrink-0 rounded-full border border-border"
        style={{
            background:
                color ??
                'repeating-conic-gradient(rgba(255,255,255,0.35) 0% 25%, rgba(90,90,90,0.35) 0% 50%) 50% / 8px 8px',
        }}
        aria-hidden
    />
);

/**
 * The settings as a build uses them: some modes always change filaments automatically, and the
 * strength counts only with an important area.
 */
const inEffect = (settings: BuildSettings, marked?: boolean): BuildSettings => ({
    ...settings,
    filamentSwaps: effectiveFilamentSwaps(settings),
    importantAreaStrength: marked ? settings.importantAreaStrength : 0,
});

/** The lower of two numbers is the better one, unless both read the same at `decimals`. */
const isLower = (value: number | null, other: number | null | undefined, decimals: number) =>
    value !== null &&
    other !== null &&
    other !== undefined &&
    Number(value.toFixed(decimals)) < Number(other.toFixed(decimals));

const SETTING_LABELS = {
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

/** The panel's one Detail list is stored as three settings; they share a row. */
const DETAIL_KEYS = new Set<keyof BuildSettings>([
    'keepShading',
    'preserveSeparation',
    'heightDithering',
]);
const DETAIL_LABELS: Record<DetailMode, string> = {
    shading: 'autoPaintTab.detailShading',
    closest: 'autoPaintTab.detailClosest',
    dithering: 'autoPaintTab.detailDithering',
    separation: 'autoPaintTab.detailSeparation',
};

const CHOICE_LABELS = {
    smoothMeshingStrength: {
        none: 'printSettingsCard.smoothingNone',
        minimal: 'printSettingsCard.smoothingMinimal',
        medium: 'printSettingsCard.smoothingMedium',
        aggressive: 'printSettingsCard.smoothingAggressive',
    },
    optimizerAlgorithm: {
        fast: 'autoPaintTab.tierFast',
        balanced: 'autoPaintTab.tierBalanced',
        thorough: 'autoPaintTab.tierThorough',
        deep: 'autoPaintTab.tierDeep',
        exact: 'autoPaintTab.tierExact',
    },
    multiHeadSearchDepth: {
        fast: 'autoPaintTab.tierFast',
        balanced: 'autoPaintTab.tierBalanced',
        thorough: 'autoPaintTab.tierThorough',
    },
    regionWeightingMode: {
        uniform: 'autoPaintTab.uniformAllEqual',
        center: 'autoPaintTab.centerWeighted',
        edge: 'autoPaintTab.edgeWeighted',
    },
    multiHeadColorMode: {
        luminance: 'multiHead.layerBasedShort',
        color: 'multiHead.colorBasedShort',
    },
    filamentSwaps: {
        automatic: 'printSettingsCard.swapsAutomatic',
        'by-hand': 'printSettingsCard.swapsByHand',
    },
} as const;

/** The settings two results were built with, where they differ. */
function DifferentSettings({
    kept,
    keptTitle,
    current,
    otherMarks,
}: {
    kept: BuildSettings;
    keptTitle: string;
    current: BuildSettings;
    /** With the same settings, the important area made the plans differ. */
    otherMarks: boolean;
}) {
    const { t, i18n } = useTranslation('printing');
    const differing = differentBuildSettings(kept, current);
    const detailKey = differing.find((key) => DETAIL_KEYS.has(key));
    const keys = differing.filter((key) => !DETAIL_KEYS.has(key) || key === detailKey);
    const millimeters = (value: number) => `${formatTrimmed(value, 4, i18n.language)} mm`;

    const filamentValue = (own: Filament[], other: Filament[]) => {
        const missingFrom = (list: Filament[], from: Filament[]) =>
            from.filter((filament) => !list.some((entry) => sameFilament(entry, filament)));
        const reordered = !missingFrom(other, own).length && !missingFrom(own, other).length;
        const changed = reordered ? own : missingFrom(other, own);
        if (!changed.length) return t('compare.sameFilaments');
        return (
            <ul className="space-y-1">
                {changed.map((filament) => {
                    const twin = other.find((entry) => entry.id === filament.id);
                    const otherBrand = (twin?.brand ?? '') !== (filament.brand ?? '');
                    const looksSame =
                        twin?.color.toLowerCase() === filament.color.toLowerCase() &&
                        twin.td === filament.td &&
                        filamentDisplayName(twin) === filamentDisplayName(filament);
                    return (
                        <li key={filament.id} className="flex flex-wrap items-center gap-1.5">
                            <Swatch color={filament.color} />
                            <span className="min-w-0 break-words">
                                {filamentDisplayName(filament)}
                            </span>
                            <span className="text-muted-foreground">
                                {looksSame && !reordered
                                    ? otherBrand
                                        ? filament.brand
                                        : t('autoPaintTab.calibration')
                                    : `HD ${formatTrimmed(filament.td, 4, i18n.language)}`}
                            </span>
                        </li>
                    );
                })}
            </ul>
        );
    };
    const valueOf = (
        key: keyof typeof SETTING_LABELS,
        settings: BuildSettings,
        other: BuildSettings
    ): ReactNode => {
        const filamentName = (id: string | null, none: string) => {
            const filament = settings.filaments.find((entry) => entry.id === id);
            return filament ? filamentDisplayName(filament) : none;
        };
        switch (key) {
            case 'filaments':
                return filamentValue(settings.filaments, other.filaments);
            case 'layerHeight':
            case 'slicerFirstLayerHeight':
            case 'ditherLineWidth':
                return millimeters(settings[key]);
            case 'pixelSize':
                return `${formatTrimmed(settings.pixelSize, 4, i18n.language)} mm/px`;
            case 'autoPaintMaxHeight':
                return settings.autoPaintMaxHeight === undefined
                    ? t('autoPaintTab.auto')
                    : millimeters(settings.autoPaintMaxHeight);
            case 'transitionOpacity':
                return `${Math.round(settings.transitionOpacity * 100)}%`;
            case 'importantAreaStrength':
                return settings.importantAreaStrength
                    ? `${settings.importantAreaStrength}%`
                    : t('autoPaintTab.off');
            case 'keepShading':
            case 'preserveSeparation':
            case 'heightDithering': {
                const detail = detailModeOf(settings);
                // The panel has no Detail without enhanced matching.
                return !settings.enhancedColorMatch && detail === 'closest'
                    ? t('autoPaintTab.off')
                    : t(DETAIL_LABELS[detail]);
            }
            case 'optimizerSeed':
                return settings.optimizerSeed ?? t('autoPaintTab.automatic');
            case 'maxRepeatedSwaps':
                return settings.maxRepeatedSwaps || t('autoPaintTab.off');
            case 'fillerFilamentId':
                return filamentName(settings.fillerFilamentId, t('autoPaintTab.fillerAuto'));
            case 'baseFilamentId':
                return filamentName(settings.baseFilamentId, t('autoPaintTab.baseNone'));
            case 'printProfile':
                return settings.printProfile?.name ?? t('printProfile.none');
            case 'smoothMeshingStrength':
                return t(CHOICE_LABELS[key][settings[key]]);
            case 'filamentSwaps':
                return t(CHOICE_LABELS[key][settings[key]]);
            case 'optimizerAlgorithm':
                return t(CHOICE_LABELS[key][settings[key]]);
            case 'multiHeadSearchDepth':
                return t(CHOICE_LABELS[key][settings[key]]);
            case 'regionWeightingMode':
                return t(CHOICE_LABELS[key][settings[key]]);
            case 'multiHeadColorMode':
                return t(CHOICE_LABELS[key][settings[key]]);
            default: {
                const value = settings[key];
                if (typeof value === 'boolean')
                    return value ? t('compare.on') : t('autoPaintTab.off');
                return String(value);
            }
        }
    };

    if (!keys.length) {
        return (
            <p className="text-sm text-muted-foreground">
                {otherMarks ? t('compare.otherMarks') : t('compare.sameSettings')}
            </p>
        );
    }
    return (
        <div className="overflow-hidden rounded-lg border border-border bg-card text-sm">
            <table className="w-full table-fixed text-left" data-testid="compare-settings">
                <thead className="text-muted-foreground">
                    <tr>
                        <th className="px-3 py-2 font-medium">{t('compare.setting')}</th>
                        <th className="px-3 py-2 font-medium">{keptTitle}</th>
                        <th className="px-3 py-2 font-medium">{t('compare.now')}</th>
                    </tr>
                </thead>
                <tbody>
                    {keys.map((key) => {
                        if (!(key in SETTING_LABELS)) return <Fragment key={key} />;
                        const setting = key as keyof typeof SETTING_LABELS;
                        return (
                            <tr key={key} className="border-t border-border align-top">
                                <th className="break-words px-3 py-2 font-normal" scope="row">
                                    {t(SETTING_LABELS[setting])}
                                </th>
                                <td className="break-words px-3 py-2">
                                    {valueOf(setting, kept, current)}
                                </td>
                                <td className="break-words px-3 py-2">
                                    {valueOf(setting, current, kept)}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

/** The Compare view: a kept result beside the current one, and the settings that differ. */
export default function CompareResults({
    kept,
    selected,
    onSelect,
    current,
    currentKept,
    fromOtherImage,
    settings,
    modelOutdated,
    canRebuild,
    onRebuild,
    building,
    keeping,
    full,
    onKeep,
    canUse,
    onUse,
    onRemove,
}: CompareResultsProps) {
    const { t, i18n } = useTranslation('printing');
    const now = current.status === 'ready' && !building ? current.result : null;
    const keptUrl = usePictureUrl(selected.picture.png);
    const nowUrl = usePictureUrl(now?.picture.png);
    const otherImage = fromOtherImage(selected);
    const keptTitle = (result: KeptResult) =>
        kept.length > 1
            ? t('compare.keptNumber', { number: kept.indexOf(result) + 1 })
            : t('compare.kept');

    const statsOf = (
        { stats, settings: { flatPaint, flatPaintFaceUp } }: KeptResult,
        against: KeptResultStats | undefined
    ): PlanComparisonPlan['stats'] => {
        // Another version of the image has other colors to match, so neither side is better.
        const other = otherImage ? undefined : against;
        const tone = (better: boolean) => (better ? { tone: 'better' as const } : {});
        const showsUnprinted =
            Math.max(stats.unprintedShare, against?.unprintedShare ?? 0) >= 0.005;
        return [
            {
                label: t('compare.colorMatch'),
                value:
                    stats.averageDeltaE === null
                        ? '–'
                        : formatFixed(stats.averageDeltaE, 1, i18n.language),
                ...tone(isLower(stats.averageDeltaE, other?.averageDeltaE, 1)),
            },
            ...(showsUnprinted
                ? [
                      {
                          label: t('compare.notPrinted'),
                          value: `${formatFixed(stats.unprintedShare * 100, 0, i18n.language)}%`,
                          ...tone(
                              isLower(
                                  stats.unprintedShare * 100,
                                  other && other.unprintedShare * 100,
                                  0
                              )
                          ),
                      },
                  ]
                : []),
            {
                label: t('compare.height'),
                value: `${formatFixed(stats.heightMm, 2, i18n.language)} mm`,
                ...tone(isLower(stats.heightMm, other?.heightMm, 2)),
            },
            {
                label: t('compare.swaps'),
                value: stats.swaps ?? t('compare.automaticSwaps'),
                ...tone(isLower(stats.swaps, other?.swaps, 0)),
            },
            {
                label: t('autoPaintTab.sectionFilaments'),
                value: (
                    <span className="flex flex-wrap items-center justify-end gap-1.5">
                        {flatPaint && !flatPaintFaceUp && (
                            <span title={t('printInstructions.clearFilament')}>
                                <Swatch />
                                <span className="sr-only">
                                    {t('printInstructions.clearFilament')}
                                </span>
                            </span>
                        )}
                        {stats.filaments.map((filament, index) => (
                            <span key={index} title={filamentDisplayName(filament)}>
                                <Swatch color={filament.color} />
                                <span className="sr-only">{filamentDisplayName(filament)}</span>
                            </span>
                        ))}
                    </span>
                ),
            },
        ];
    };

    // Any changed setting counts, also one Auto-paint does not depend on, such as pixel size.
    const outdated = !!now && (modelOutdated || needsRebuild(now.settings, settings));
    const inUse =
        currentKept === selected &&
        !modelOutdated &&
        !differentBuildSettings(
            inEffect(settings, selected.marked),
            inEffect(selected.settings, selected.marked)
        ).length;
    return (
        <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6" data-testid="compare-results">
            {kept.length > 1 && (
                <div className="flex flex-wrap gap-2" role="group" aria-label={t('compare.kept')}>
                    {kept.map((result) => (
                        <KeptThumbnail
                            key={result.id}
                            result={result}
                            label={keptTitle(result)}
                            selected={result === selected}
                            onSelect={() => onSelect(result.id)}
                        />
                    ))}
                </div>
            )}
            <PlanComparison
                label={t('compare.title')}
                testId="compare-cards"
                plans={[
                    {
                        id: 'kept',
                        title: keptTitle(selected),
                        picture: keptUrl
                            ? {
                                  src: keptUrl,
                                  width: selected.picture.width,
                                  height: selected.picture.height,
                              }
                            : null,
                        stats: statsOf(selected, now?.stats),
                        action: (
                            <div className="flex items-center gap-1">
                                <Button
                                    size="sm"
                                    disabled={!canUse || inUse}
                                    onClick={() => onUse(selected)}
                                    data-testid="compare-use"
                                >
                                    {inUse ? t('compare.inUse') : t('compare.use')}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="w-8 bg-transparent px-0 text-muted-foreground"
                                    onClick={() => onRemove(selected.id)}
                                    aria-label={t('compare.remove')}
                                    title={t('compare.remove')}
                                    data-testid="compare-remove"
                                >
                                    <X aria-hidden />
                                </Button>
                            </div>
                        ),
                        children: otherImage ? (
                            <p
                                className="text-xs text-muted-foreground"
                                data-testid="compare-other-image"
                            >
                                {t('compare.otherImage')}
                            </p>
                        ) : undefined,
                    },
                    {
                        id: 'now',
                        title: t('compare.now'),
                        picture: nowUrl
                            ? {
                                  src: nowUrl,
                                  width: now!.picture.width,
                                  height: now!.picture.height,
                              }
                            : null,
                        stats: now ? statsOf(now, selected.stats) : [],
                        busy: !now && (building || current.status === 'pending'),
                        action: (
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={!now || keeping || full || !!currentKept}
                                title={
                                    full && !currentKept
                                        ? t('compare.full', { max: MAX_KEPT_RESULTS })
                                        : undefined
                                }
                                onClick={onKeep}
                                data-testid="compare-keep"
                            >
                                <Bookmark aria-hidden />
                                {currentKept ? t('compare.kept') : t('compare.keep')}
                            </Button>
                        ),
                        children: now ? (
                            outdated && (
                                <div
                                    className="flex items-center justify-between gap-2 text-xs"
                                    data-testid="compare-outdated"
                                >
                                    <span className="flex items-center gap-1.5 text-muted-foreground">
                                        <span
                                            className="h-1.5 w-1.5 rounded-full bg-primary"
                                            aria-hidden
                                        />
                                        {t('autoPaintResults.outdatedShort')}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={onRebuild}
                                        disabled={!canRebuild}
                                        className="inline-flex items-center gap-1 rounded font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        <RotateCw className="h-3 w-3" aria-hidden />
                                        {t('autoPaintResults.rebuild')}
                                    </button>
                                </div>
                            )
                        ) : (
                            <p role="status">
                                {building || current.status === 'pending'
                                    ? t('compare.drawing')
                                    : current.status === 'failed'
                                      ? t('compare.failed')
                                      : t('compare.buildToCompare')}
                            </p>
                        ),
                    },
                ]}
            />
            {now && (
                <section className="space-y-2">
                    <h3 className="text-sm font-semibold">{t('compare.differentSettings')}</h3>
                    <DifferentSettings
                        kept={inEffect(selected.settings, selected.marked)}
                        keptTitle={keptTitle(selected)}
                        current={inEffect(now.settings, now.marked)}
                        otherMarks={
                            !!selected.marked &&
                            !!now.marked &&
                            selected.imageChecksum === now.imageChecksum &&
                            selected.planFingerprint !== now.planFingerprint
                        }
                    />
                </section>
            )}
        </div>
    );
}
