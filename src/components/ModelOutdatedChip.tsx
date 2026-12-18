import { RotateCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface ModelOutdatedChipProps {
    canRebuild: boolean;
    onRebuild: () => void;
}

/**
 * Quiet note that the 3D model predates the latest Auto-paint result. It sits in the
 * viewport corner and never covers or dims the model; rebuilding stays optional.
 */
export default function ModelOutdatedChip({ canRebuild, onRebuild }: ModelOutdatedChipProps) {
    const { t } = useTranslation('printing');
    return (
        <div
            data-testid="model-outdated-chip"
            className="flex items-center gap-1.5 rounded-full border border-border bg-background/90 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur-sm sm:gap-2"
        >
            <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
            <span className="max-sm:sr-only">{t('autoPaintResults.outdatedChip')}</span>
            <span className="sm:hidden" aria-hidden title={t('autoPaintResults.outdatedTabHint')}>
                {t('autoPaintResults.outdatedShort')}
            </span>
            <span className="h-3 w-px bg-border" aria-hidden />
            <button
                type="button"
                data-testid="model-outdated-rebuild"
                onClick={onRebuild}
                disabled={!canRebuild}
                className="inline-flex items-center gap-1 rounded font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
                <RotateCw className="h-3 w-3" aria-hidden />
                {t('autoPaintResults.rebuild')}
            </button>
        </div>
    );
}
