import { useTranslation } from 'react-i18next';
import React, { useRef, useState } from 'react';
import { Merge, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/ui/info-tip';
import { NumberInput } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
    MERGE_THRESHOLD_MAX,
    MERGE_THRESHOLD_MIN,
    type ColorCleanupState,
} from '../hooks/useColorCleanup';

interface Props {
    cleanup: ColorCleanupState;
}

/** The "Clean up colors" actions row in the Image colors card. */
export const ColorCleanupActions: React.FC<Props> = ({ cleanup }) => {
    const { t } = useTranslation('workspace');
    const { merge, disabled, unavailable, cleanResult } = cleanup;
    // The draft stays as typed; only an in-range value updates the threshold, and blur
    // normalizes the field.
    const [thresholdText, setThresholdText] = useState(String(merge.threshold));
    const mergeToggle = useRef<HTMLButtonElement>(null);

    if (unavailable === 'noImage') return null;
    const preview = merge.preview;
    // A result for the current image stays visible even when it leaves a single color.
    const note =
        unavailable === 'tooManyColors'
            ? t('colorCleanup.tooManyColors', { max: cleanup.maxColors })
            : cleanResult && cleanResult.changedPixels === 0
              ? t('colorCleanup.cleanEdgesNothing')
              : cleanResult
                ? t('colorCleanup.cleanEdgesResult', {
                      before: cleanResult.colorsBefore,
                      count: cleanResult.colorsAfter,
                      regions: cleanResult.regionColors,
                      lines: cleanResult.lineColors,
                  })
                : unavailable === 'tooFewColors'
                  ? t('colorCleanup.tooFewColors')
                  : null;
    // The counts and Merge follow the threshold only while the typed value is in range.
    const draft = Number.parseFloat(thresholdText);
    const draftInRange = draft >= MERGE_THRESHOLD_MIN && draft <= MERGE_THRESHOLD_MAX;

    return (
        <div
            className="mt-3 flex flex-col gap-2 rounded-lg border border-border p-2.5"
            data-testid="color-cleanup"
            onKeyDown={(e) => {
                // Escape closes Merge small colors while focus is in this box, like the other
                // cleanup tools, and returns focus to its button.
                if (e.key !== 'Escape' || !merge.open || e.defaultPrevented) return;
                e.preventDefault();
                merge.setOpen(false);
                mergeToggle.current?.focus();
            }}
        >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                {t('colorCleanup.title')}
                <InfoTip
                    label={t('printing:autoPaintTab.aboutSetting', {
                        setting: t('colorCleanup.title'),
                    })}
                >
                    {t('colorCleanup.hint')}
                </InfoTip>
            </div>
            <div className="flex flex-wrap gap-2">
                <Button
                    size="sm"
                    className="flex-1"
                    disabled={disabled}
                    onClick={() => void cleanup.cleanEdges()}
                    title={t('colorCleanup.cleanEdgesTitle')}
                    data-testid="color-cleanup-clean-edges"
                >
                    <Sparkles />
                    {t('colorCleanup.cleanEdges')}
                </Button>
                <Button
                    ref={mergeToggle}
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={unavailable !== null}
                    aria-expanded={merge.open}
                    aria-controls="color-cleanup-merge"
                    onClick={() => merge.setOpen(!merge.open)}
                    data-testid="color-cleanup-merge-toggle"
                >
                    <Merge />
                    {t('colorCleanup.mergeSmallColors')}
                </Button>
            </div>
            {/* Stays in the accessibility tree while empty, so results are announced. */}
            <p
                className={note ? 'text-[11px] leading-snug text-muted-foreground' : 'sr-only'}
                aria-live="polite"
            >
                {note}
            </p>
            {merge.open && unavailable === null && (
                <div
                    id="color-cleanup-merge"
                    className="flex flex-col gap-2 rounded-lg border border-border p-2.5"
                    data-testid="color-cleanup-merge"
                >
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">
                            {t('colorCleanup.mergeTitle')}
                        </span>
                        <span className="flex-1" />
                        {!preview && (
                            <span
                                className="text-xs text-muted-foreground"
                                data-testid="merge-under-count"
                            >
                                {merge.failed
                                    ? t('colorCleanup.mergeCountFailed')
                                    : t('colorCleanup.mergeCounting')}
                            </span>
                        )}
                        {merge.failed && !preview && (
                            <button
                                type="button"
                                onClick={merge.retry}
                                className="text-xs font-medium text-primary hover:underline cursor-pointer"
                                data-testid="merge-retry"
                            >
                                {t('colorCleanup.retry')}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => merge.setOpen(false)}
                            aria-label={t('colorCleanup.close')}
                            className="h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors select-none cursor-pointer"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                        <Label htmlFor="merge-threshold" className="text-xs font-normal">
                            {t('colorCleanup.mergeUnder')}
                        </Label>
                        <div className="flex items-center gap-1">
                            <NumberInput
                                id="merge-threshold"
                                inputMode="decimal"
                                min={MERGE_THRESHOLD_MIN}
                                max={MERGE_THRESHOLD_MAX}
                                step={0.01}
                                aria-invalid={!draftInRange}
                                value={thresholdText}
                                aria-label={t('colorCleanup.mergeThresholdLabel')}
                                className="h-7 w-20 font-mono text-xs"
                                onChange={(e) => {
                                    setThresholdText(e.target.value);
                                    const v = Number.parseFloat(e.target.value);
                                    if (v >= MERGE_THRESHOLD_MIN && v <= MERGE_THRESHOLD_MAX)
                                        merge.setThreshold(v);
                                }}
                                onBlur={() => {
                                    const v = Number.parseFloat(thresholdText);
                                    const next = Number.isFinite(v)
                                        ? Math.min(
                                              MERGE_THRESHOLD_MAX,
                                              Math.max(MERGE_THRESHOLD_MIN, v)
                                          )
                                        : merge.threshold;
                                    merge.setThreshold(next);
                                    setThresholdText(String(next));
                                }}
                                data-testid="merge-threshold"
                            />
                            <span className="text-xs text-muted-foreground">%</span>
                        </div>
                        {preview && (
                            <span
                                className="text-xs text-muted-foreground"
                                data-testid="merge-result-count"
                            >
                                {t('colorCleanup.mergeResult', { count: preview.colorsAfter })}
                            </span>
                        )}
                        <span className="flex-1" />
                        <div className="flex items-center gap-2">
                            <Switch
                                id="merge-keep-thin-lines"
                                checked={merge.keepThinLines}
                                onCheckedChange={merge.setKeepThinLines}
                                data-testid="merge-keep-thin-lines"
                            />
                            <Label
                                htmlFor="merge-keep-thin-lines"
                                className="cursor-pointer text-xs font-normal"
                            >
                                {t('colorCleanup.keepThinLines')}
                            </Label>
                            {/* What stays and why lives behind the ⓘ, not in the panel. */}
                            <InfoTip
                                label={t('printing:autoPaintTab.aboutSetting', {
                                    setting: t('colorCleanup.keepThinLines'),
                                })}
                            >
                                <span data-testid="merge-keep-thin-lines-hint">
                                    {t('colorCleanup.keepThinLinesHint')}
                                    {preview
                                        ? ` ${t('colorCleanup.mergeKept', {
                                              distinct: preview.keptDistinct,
                                              lines: preview.keptLines,
                                          })}`
                                        : null}
                                    {preview && preview.keptGrown > 0
                                        ? ` ${t('colorCleanup.mergeKeptGrown', { grown: preview.keptGrown })}`
                                        : null}
                                </span>
                            </InfoTip>
                        </div>
                    </div>
                    <Button
                        size="sm"
                        disabled={disabled || !draftInRange || !preview || preview.merged === 0}
                        onClick={() => void merge.apply()}
                        data-testid="merge-apply"
                    >
                        {preview && preview.merged > 0
                            ? t('colorCleanup.mergeApply', { count: preview.merged })
                            : t('colorCleanup.mergeNothing')}
                    </Button>
                </div>
            )}
        </div>
    );
};
