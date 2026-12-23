import { Bookmark, BookmarkCheck, Loader2, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MAX_KEPT_RESULTS } from '../lib/keptResults';

const CHIP =
    'flex items-center gap-1.5 rounded-full border border-border bg-background/90 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur-sm';
const CHIP_BUTTON =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default';

interface KeepResultChipProps {
    kept: boolean;
    keeping: boolean;
    failed: boolean;
    /** No more results can be kept. */
    full: boolean;
    onKeep: () => void;
}

/** Sets the model on screen aside, to compare with a later build. */
export function KeepResultChip({ kept, keeping, failed, full, onKeep }: KeepResultChipProps) {
    const { t } = useTranslation('printing');
    const Icon = keeping ? Loader2 : kept ? BookmarkCheck : Bookmark;
    return (
        <button
            type="button"
            data-testid="keep-result"
            onClick={onKeep}
            disabled={kept || keeping || full}
            title={
                kept
                    ? undefined
                    : full
                      ? t('compare.full', { max: MAX_KEPT_RESULTS })
                      : t('compare.keepHint')
            }
            className={`${CHIP} ${CHIP_BUTTON} ${kept || keeping || full ? 'text-muted-foreground' : 'hover:bg-accent'}`}
        >
            <Icon className={`h-3 w-3 ${keeping ? 'animate-spin' : ''}`} aria-hidden />
            <span role={failed ? 'alert' : undefined}>
                {kept ? t('compare.kept') : failed ? t('compare.keepFailed') : t('compare.keep')}
            </span>
        </button>
    );
}

/** Says a kept result replaced the settings, and puts the replaced ones back. */
export function RestoredResultChip({
    planChanged,
    onUndo,
}: {
    planChanged: boolean;
    onUndo: () => void;
}) {
    const { t } = useTranslation('printing');
    return (
        <div className={CHIP} role="status" data-testid="restored-result">
            <span title={planChanged ? t('compare.planChangedHint') : undefined}>
                {planChanged ? t('compare.planChanged') : t('compare.restored')}
            </span>
            <span className="h-3 w-px bg-border" aria-hidden />
            <button
                type="button"
                onClick={onUndo}
                data-testid="undo-restored-result"
                className={`${CHIP_BUTTON} inline-flex items-center gap-1 rounded font-semibold text-primary hover:underline`}
            >
                <Undo2 className="h-3 w-3" aria-hidden />
                {t('compare.undo')}
            </button>
        </div>
    );
}
