import { useTranslation } from 'react-i18next';
import { InfoTip } from '@/components/ui/info-tip';
import { filamentNameForColor } from '@/lib/filamentNames';
import {
    ESTIMATE_DENSITY,
    ESTIMATE_DIAMETER,
    filamentGrams,
    filamentMeters,
    type FilamentVolume,
} from '@/lib/filamentUse';
import { formatFixed } from '@/lib/numberFormat';
import type { Filament } from '@/types';

/** Print Instructions' estimate of how much of each filament the model takes. */
export function FilamentUseBox({
    volumes,
    filaments,
}: {
    volumes: readonly FilamentVolume[];
    /** The Auto-paint filaments, for their names. Manual colors get a plain color name. */
    filaments?: readonly Filament[];
}) {
    const { t, i18n } = useTranslation('printing');
    const language = i18n.resolvedLanguage;
    const number = (value: number) =>
        value < 0.05 ? `<${formatFixed(0.1, 1, language)}` : formatFixed(value, 1, language);
    const amount = (volume: number) =>
        t('printInstructions.filamentAmount', {
            grams: number(filamentGrams(volume)),
            meters: number(filamentMeters(volume)),
        });
    const title = t('printInstructions.filamentEstimate');
    return (
        <div
            data-testid="print-instructions-filament"
            className="p-3 rounded-lg bg-primary/5 border border-primary/20 space-y-2"
        >
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
                {title}
                <InfoTip label={title} guide="generating-exporting-output#print-instructions">
                    {t('printInstructions.filamentEstimateTip', {
                        diameter: formatFixed(ESTIMATE_DIAMETER, 2, language),
                        density: formatFixed(ESTIMATE_DENSITY, 2, language),
                    })}
                </InfoTip>
                <span className="ml-auto text-xs font-normal text-muted-foreground">
                    {t('printInstructions.filamentInfill')}
                </span>
            </div>
            <dl className="space-y-1 text-[13px] leading-[18px] text-muted-foreground [&_dd]:shrink-0 [&_dd]:font-medium [&_dd]:text-foreground [&_dd]:tabular-nums">
                {volumes.map(({ hex, volume, carrier }) => (
                    <div key={`${carrier}${hex}`} className="flex items-center gap-2">
                        <span
                            aria-hidden
                            className="size-3.5 shrink-0 rounded-sm border border-border"
                            style={{ background: hex }}
                        />
                        <dt className="min-w-0 flex-1">
                            {carrier
                                ? t('printInstructions.filamentCarrier')
                                : filamentNameForColor(hex, filaments)}{' '}
                            {!carrier && <span className="font-mono text-[0.85em]">{hex}</span>}
                        </dt>
                        <dd>{amount(volume)}</dd>
                    </div>
                ))}
                {volumes.length > 1 && (
                    <div className="flex justify-between gap-2 border-t border-border pt-1.5">
                        <dt>{t('printInstructions.filamentTotal')}</dt>
                        <dd>{amount(volumes.reduce((sum, { volume }) => sum + volume, 0))}</dd>
                    </div>
                )}
            </dl>
        </div>
    );
}
