import { RotateCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BuildChange } from '../lib/buildFreshness';
import { SETTING_LABELS } from '../lib/settingLabels';

interface ModelOutdatedChipProps {
    /** What changed since the build; empty when it is not known. */
    changes: readonly BuildChange[];
    /** There is an Auto-paint result, which the model can be older than. */
    hasResult: boolean;
    canRebuild: boolean;
    onRebuild: () => void;
}

/**
 * Quiet note that the 3D model no longer matches the settings, naming one or two of
 * the things that changed; its tooltip lists them all. It sits in the viewport corner and never
 * covers or dims the model; rebuilding stays optional.
 */
export default function ModelOutdatedChip({
    changes,
    hasResult,
    canRebuild,
    onRebuild,
}: ModelOutdatedChipProps) {
    const { t, i18n } = useTranslation('printing');
    // Settings that share a list in the panel share its name.
    const labels = [
        ...new Set(
            changes.map((change) =>
                change === 'calibration' ? t('autoPaintTab.calibration') : t(SETTING_LABELS[change])
            )
        ),
    ];
    const separator = /^(ja|zh)/.test(i18n.resolvedLanguage ?? '') ? '、' : ', ';
    const all = t('autoPaintResults.outdatedChanges', { changes: labels.join(separator) });
    return (
        <div
            data-testid="model-outdated-chip"
            className="flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border bg-background/90 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur-sm sm:gap-2"
        >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
            {labels.length > 0 ? (
                <>
                    <span className="sr-only">
                        {t('autoPaintResults.outdatedShort')}. {all}
                    </span>
                    <span className="flex min-w-0 gap-1 whitespace-nowrap" title={all} aria-hidden>
                        <span>{t('autoPaintResults.outdatedShort')}</span>
                        <span>·</span>
                        <span className="truncate" data-testid="model-outdated-changes">
                            {labels[0]}
                            {labels.length > 1 && (
                                <span className="max-sm:hidden">{`${separator}${labels[1]}`}</span>
                            )}
                        </span>
                        {labels.length > 1 && (
                            <span className="sm:hidden">+{labels.length - 1}</span>
                        )}
                        {labels.length > 2 && (
                            <span className="max-sm:hidden">+{labels.length - 2}</span>
                        )}
                    </span>
                </>
            ) : (
                <>
                    <span className={hasResult ? 'max-sm:sr-only' : 'sr-only'}>
                        {hasResult
                            ? t('autoPaintResults.outdatedChip')
                            : t('autoPaintResults.outdatedTabHint')}
                    </span>
                    <span
                        className={hasResult ? 'sm:hidden' : undefined}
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
                title={t('autoPaintResults.rebuild')}
                className="relative inline-flex shrink-0 items-center gap-1 whitespace-nowrap after:absolute after:-inset-2 sm:after:hidden rounded font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
                <RotateCw className="h-3 w-3" aria-hidden />
                {/* Phones need the room for the 2D image beside it. */}
                <span className={labels.length ? 'max-sm:sr-only' : undefined}>
                    {t('autoPaintResults.rebuild')}
                </span>
            </button>
        </div>
    );
}
