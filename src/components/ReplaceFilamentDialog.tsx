import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CornerClose } from '@/components/ui/corner-close';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { BuildSettings, Filament, Swatch } from '../types';
import type { AppearanceProfileV1 } from '../lib/appearanceProfile';
import { serializeAppearanceProfile } from '../lib/appearanceProfile';
import type { AutoPaintPlanRun } from '../lib/autoPaintInputs';
import type { ImportantArea } from '../lib/importantArea';
import { activeFrontlitCalibration } from '../lib/calibration';
import { filamentKey } from '../lib/filamentLibrary';
import { filamentDisplayName } from '../lib/filamentNames';
import { formatFixed } from '../lib/numberFormat';
import {
    replaceFilament,
    type ReplacedFilaments,
    type ReplacementOption,
} from '../lib/filamentReplacement';
import type { PlanPreviewRequest } from '../lib/planPreview';
import { translateMessage } from '../lib/runtimeMessages';
import { usePlanPreview, type PreviewedPlan } from '../hooks/usePlanPreview';
import PlanComparison, { type PlanComparisonPlan } from './PlanComparison';

/** The button that takes an accepted replacement back. */
export const UNDO_REPLACEMENT_ID = 'undo-filament-replacement';

/** What an accepted replacement changes, with the plan the user saw. */
export interface AcceptedReplacement {
    settings: ReplacedFilaments;
    replacement: Filament;
    /** The Auto-paint search shown, and the key of the inputs it belongs to. */
    plan?: { search: AutoPaintPlanRun; key: string };
}

interface ReplaceFilamentDialogProps {
    target: Filament;
    /** Owned filaments, the most similar first. */
    options: ReplacementOption[];
    settings: BuildSettings;
    /** The appearance evidence a filament list is planned with. */
    appearanceFor: (filaments: Filament[]) => AppearanceProfileV1 | undefined;
    /** The 2D image, and its opaque swatches; without them there is nothing to compare. */
    imageCanvas: HTMLCanvasElement | null;
    filtered: Swatch[];
    /** The marked part of the image, if any. */
    importantArea: ImportantArea | null;
    /** The plan in place, once Auto-paint has one, or whether it is being worked out. */
    currentSearch?: AutoPaintPlanRun;
    currentPending: boolean;
    /** The image is still being read, so how many colors to search is not known yet. */
    isAnalyzing: boolean;
    /** Names a plan's inputs: the settings in place, or with other filaments. */
    keyFor: (
        inputs?: ReplacedFilaments & { appearance: AppearanceProfileV1 | undefined }
    ) => string;
    /** The image has so many colors that planning starts only when asked. */
    largeSearchColors: number | null;
    onAccept: (accepted: AcceptedReplacement) => void;
    onClose: () => void;
}

/**
 * Replaces one working filament with one the user owns, after showing the picture before and
 * after. Auto-paint plans the new filament in the background; nothing changes until it is used.
 */
export function ReplaceFilamentDialog({
    target,
    options,
    settings,
    appearanceFor,
    imageCanvas,
    filtered,
    importantArea,
    currentSearch,
    currentPending,
    isAnalyzing,
    keyFor,
    largeSearchColors,
    onAccept,
    onClose,
}: ReplaceFilamentDialogProps) {
    const { t, i18n } = useTranslation('printing');
    const [query, setQuery] = useState('');
    /** Chosen by identity: ids can repeat between profiles, and a library filament has none. */
    const [chosenKey, setChosenKey] = useState<string | null>(null);
    /** The filaments a large search was started for. */
    const [startedFor, setStartedFor] = useState<ReadonlySet<string>>(new Set());
    // Radix returns the focus only to a trigger, and this dialog has none.
    const [opener] = useState(() => document.activeElement);
    const contentRef = useRef<HTMLDivElement>(null);
    const targetName = filamentDisplayName(target);

    const option =
        options.find(({ filament }) => filamentKey(filament) === chosenKey) ?? options[0];
    const optionKey = option && filamentKey(option.filament);
    const next = useMemo(
        () => option && replaceFilament(settings, target, option.filament),
        [option, settings, target]
    );
    const canCompare = isAnalyzing || (imageCanvas !== null && filtered.length > 0);
    const appearance = useMemo(() => next && appearanceFor(next.filaments), [appearanceFor, next]);
    const nextKey = useMemo(
        () => (next ? keyFor({ ...next, appearance }) : null),
        [appearance, keyFor, next]
    );
    const request =
        (planned: BuildSettings, search?: AutoPaintPlanRun) => (): PlanPreviewRequest => {
            const { width, height } = imageCanvas!;
            const image = imageCanvas!.getContext('2d')!.getImageData(0, 0, width, height);
            return {
                image: { data: image.data, width, height },
                filtered,
                settings: planned,
                appearanceJson: serializeAppearanceProfile(appearanceFor(planned.filaments)),
                importantArea,
                search,
            };
        };
    const waitsForStart = largeSearchColors !== null && !!optionKey && !startedFor.has(optionKey);
    // Without a plan in place, one is worked out here too, so there is always a picture to compare.
    const plansNow =
        !isAnalyzing &&
        (!!currentSearch ||
            (!currentPending && (largeSearchColors === null || startedFor.size > 0)));
    // The Auto-paint key leaves the filler out, since it only changes the build. A result that is
    // dropped after another tab's edit must not be planned as the one for the new settings.
    const previewKey = (key: string, { fillerFilamentId }: ReplacedFilaments, planned = false) =>
        JSON.stringify([key, fillerFilamentId, planned]);
    const now = usePlanPreview(
        canCompare && plansNow ? previewKey(keyFor(), settings, !!currentSearch) : null,
        request(settings, currentSearch)
    );
    const then = usePlanPreview(
        canCompare && !isAnalyzing && !waitsForStart && next && nextKey
            ? previewKey(nextKey, next)
            : null,
        request({ ...settings, ...next })
    );

    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = options.filter(({ filament }) => {
        const text = [filamentDisplayName(filament), filament.brand, filament.color]
            .join(' ')
            .toLowerCase();
        return words.every((word) => text.includes(word));
    });

    const number = (value: number, digits: number) =>
        formatFixed(value, digits, i18n.resolvedLanguage);
    const statsFor = (
        plan: PreviewedPlan | undefined,
        other: PreviewedPlan | undefined,
        filaments: readonly Filament[]
    ): PlanComparisonPlan['stats'] => {
        if (!plan) return [];
        const average = plan.summary.averageDeltaE;
        const otherAverage = other?.summary.averageDeltaE;
        const better = average !== null && otherAverage != null && otherAverage - average >= 0.05;
        const leavesOut = [plan, other].some((side) => (side?.summary.unprintedShare ?? 0) > 0);
        return [
            {
                label: t('replaceFilament.colorMatch'),
                value: average === null ? '–' : `ΔE ${number(average, 1)}`,
                tone: better ? 'better' : undefined,
            },
            ...(leavesOut
                ? [
                      {
                          label: t('replaceFilament.notPrinted'),
                          value: plan.summary.unprintedShare.toLocaleString(i18n.resolvedLanguage, {
                              style: 'percent',
                              maximumFractionDigits: 1,
                          }),
                      },
                  ]
                : []),
            { label: t('replaceFilament.height'), value: `${number(plan.height, 2)} mm` },
            ...(plan.swaps === null
                ? []
                : [{ label: t('replaceFilament.swaps'), value: number(plan.swaps, 0) }]),
            {
                label: t('replaceFilament.filaments'),
                value: <FilamentDots filaments={filaments} ids={plan.filamentIds} />,
            },
        ];
    };

    const name = option ? filamentDisplayName(option.filament) : '';
    const uncalibrated = !!option && !activeFrontlitCalibration(option.filament);
    const losesMeasurements = !!now.plan?.measured && then.plan?.measured === false;
    const lessCertain = uncalibrated
        ? t('replaceFilament.lessCertain', { name })
        : losesMeasurements
          ? t('replaceFilament.lessCertainMeasured', { name })
          : null;

    let thenNote: ReactNode;
    if (!option) thenNote = t('replaceFilament.empty');
    else if (waitsForStart) {
        thenNote = (
            <>
                <p>{t('threeDControls.highTargetCount', { colors: largeSearchColors })}</p>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                        setStartedFor(new Set(startedFor).add(filamentKey(option.filament)))
                    }
                >
                    {t('threeDControls.runAutoPaint')}
                </Button>
            </>
        );
    } else if (then.error) thenNote = translateMessage(then.error);
    else {
        thenNote = (
            <span role="status">
                {t('threeDControls.computing', { percentage: Math.round(then.progress * 100) })}
            </span>
        );
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                ref={contentRef}
                data-testid="replace-filament"
                className="flex max-h-[calc(100dvh-2rem)] max-w-[min(62rem,calc(100vw-2rem))] flex-col gap-0 overflow-hidden bg-popover p-0 max-sm:!max-w-none max-sm:!overflow-hidden"
                // The search field would open the keyboard on phones.
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    contentRef.current?.focus();
                }}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    // A used replacement takes the opener's row away; Undo is the next thing there.
                    const next = opener?.isConnected
                        ? opener
                        : document.getElementById(UNDO_REPLACEMENT_ID);
                    if (next instanceof HTMLElement) next.focus();
                }}
                tabIndex={-1}
            >
                <header className="flex min-h-14 shrink-0 items-center gap-2.5 border-b border-border py-2.5 pl-5 pr-14">
                    <ColorDot color={target.color} className="h-6 w-6" />
                    <DialogTitle className="min-w-0 truncate">
                        {t('replaceFilament.title', { name: targetName })}
                    </DialogTitle>
                    <DialogDescription className="sr-only">
                        {t('replaceFilament.description')}
                    </DialogDescription>
                    <InfoTip
                        label={t('autoPaintTab.aboutSetting', {
                            setting: t('replaceFilament.title', { name: targetName }),
                        })}
                    >
                        {t('replaceFilament.tip')}
                    </InfoTip>
                </header>
                <div className="flex min-h-0 flex-1 overflow-y-auto max-md:flex-col md:overflow-hidden">
                    <div className="flex min-h-0 shrink-0 flex-col gap-2 p-3 pb-0 max-md:border-b max-md:border-border md:w-72 md:border-r md:border-border">
                        <label className="relative block shrink-0">
                            <span className="sr-only">{t('replaceFilament.search')}</span>
                            <Search
                                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                                aria-hidden
                            />
                            <Input
                                type="search"
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder={t('replaceFilament.search')}
                                className="h-9 pl-8 text-sm"
                            />
                        </label>
                        {options.length > 0 && !options[0].close && (
                            <p className="px-2 text-xs text-muted-foreground" role="status">
                                {t('replaceFilament.noneClose')}
                            </p>
                        )}
                        <ul
                            aria-label={t('replaceFilament.search')}
                            className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-3 max-md:max-h-52"
                        >
                            {shown.map(({ filament, deltaE, close, loaded }) => (
                                <li key={filamentKey(filament)}>
                                    <button
                                        type="button"
                                        data-testid="replacement-option"
                                        aria-pressed={filamentKey(filament) === optionKey}
                                        onClick={() => setChosenKey(filamentKey(filament))}
                                        className={cn(
                                            'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                                            filamentKey(filament) === optionKey && 'bg-muted'
                                        )}
                                    >
                                        <ColorDot color={filament.color} className="h-7 w-7" />
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-baseline gap-2">
                                                <span className="min-w-0 truncate text-sm font-medium">
                                                    {filamentDisplayName(filament)}
                                                </span>
                                                {loaded && (
                                                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                                                        {t('replaceFilament.loaded')}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="block truncate text-xs text-muted-foreground">
                                                {t(
                                                    close
                                                        ? 'replaceFilament.close'
                                                        : 'replaceFilament.different',
                                                    {
                                                        deltaE: number(deltaE, 1),
                                                        hd: number(filament.td, 2),
                                                    }
                                                )}
                                                {filament.brand && ` · ${filament.brand}`}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                            {shown.length === 0 && (
                                <li className="px-2 py-6 text-center text-sm text-muted-foreground">
                                    {t(
                                        options.length === 0
                                            ? 'replaceFilament.empty'
                                            : 'filamentLibrary.noMatches'
                                    )}
                                </li>
                            )}
                        </ul>
                    </div>
                    <div className="min-w-0 flex-1 p-4 md:overflow-y-auto">
                        {canCompare ? (
                            <PlanComparison
                                testId="replacement"
                                label={t('replaceFilament.compareLabel')}
                                plans={[
                                    {
                                        id: 'now',
                                        title: t('replaceFilament.now'),
                                        picture: now.plan?.picture ?? null,
                                        stats: statsFor(now.plan, then.plan, settings.filaments),
                                        busy:
                                            now.isPlanning ||
                                            isAnalyzing ||
                                            (!currentSearch && currentPending),
                                        children: now.plan
                                            ? undefined
                                            : now.error
                                              ? translateMessage(now.error)
                                              : !plansNow &&
                                                !isAnalyzing &&
                                                !currentPending &&
                                                t('threeDControls.noAutoPaintResultYet'),
                                    },
                                    {
                                        id: 'then',
                                        title: option
                                            ? t('replaceFilament.with', { name })
                                            : t('replaceFilament.title', { name: targetName }),
                                        picture: then.plan?.picture ?? null,
                                        stats: statsFor(then.plan, now.plan, next?.filaments ?? []),
                                        busy: then.isPlanning || isAnalyzing,
                                        children: then.plan ? undefined : thenNote,
                                    },
                                ]}
                            />
                        ) : (
                            <p className="flex min-h-40 items-center justify-center rounded-lg bg-muted p-4 text-center text-sm text-muted-foreground">
                                {t('replaceFilament.noImage')}
                            </p>
                        )}
                    </div>
                </div>
                <footer className="flex min-h-14 shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-2.5">
                    {lessCertain && (
                        <p
                            data-testid="replacement-less-certain"
                            className="mr-auto flex min-w-0 items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400"
                        >
                            <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            {lessCertain}
                        </p>
                    )}
                    <DialogClose asChild>
                        <Button type="button" variant="outline" size="sm" className="h-8">
                            {t('common:app.cancel')}
                        </Button>
                    </DialogClose>
                    <Button
                        type="button"
                        size="sm"
                        className="h-8 min-w-0 max-w-full"
                        data-testid="use-replacement"
                        // With an image, only a plan that was shown beside the one in place can be used.
                        disabled={
                            !option || (canCompare && (!then.plan || !(now.plan || now.error)))
                        }
                        onClick={() => {
                            if (!option || !next) return;
                            onAccept({
                                settings: next,
                                replacement: option.filament,
                                plan:
                                    then.plan && nextKey
                                        ? { search: then.plan.search, key: nextKey }
                                        : undefined,
                            });
                        }}
                    >
                        <span className="truncate">{t('replaceFilament.use', { name })}</span>
                    </Button>
                </footer>
                <CornerClose kind="dialog" />
            </DialogContent>
        </Dialog>
    );
}

function ColorDot({ color, className }: { color: string; className: string }) {
    return (
        <span
            aria-hidden
            className={cn('shrink-0 rounded-full border-2 border-border', className)}
            style={{ backgroundColor: color }}
        />
    );
}

function FilamentDots({ filaments, ids }: { filaments: readonly Filament[]; ids: string[] }) {
    const used = filaments.filter(({ id }) => ids.includes(id));
    return (
        <span className="flex flex-wrap items-center justify-end gap-1">
            {used.map((filament) => (
                <span
                    key={filament.id}
                    role="img"
                    aria-label={filamentDisplayName(filament)}
                    title={filamentDisplayName(filament)}
                    className="h-3.5 w-3.5 rounded-full border border-border"
                    style={{ backgroundColor: filament.color }}
                />
            ))}
        </span>
    );
}
