import { Pause } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type { HeadLoadPlan } from '@/lib/calibrationHeadPlan';

export interface HeadFilamentInfo {
    name: string;
    color: string;
}

interface CalibrationHeadLoadsProps {
    plan: Pick<HeadLoadPlan, 'events'>;
    /** Name and swatch color of a filament id. */
    describe: (filamentId: string) => HeadFilamentInfo;
    className?: string;
    testId?: string;
}

function HeadChip({
    head,
    info,
    from,
    changed,
}: {
    head: number;
    info: HeadFilamentInfo | null;
    from?: HeadFilamentInfo | null;
    changed?: boolean;
}) {
    const { t } = useTranslation('calibration');
    const name = info?.name ?? t('heads.empty');
    return (
        <span
            className={cn(
                'inline-flex min-w-0 items-center gap-1.5 rounded border border-border/70 px-1.5 py-0.5 text-[11px]',
                changed && 'border-amber-500/70 font-medium'
            )}
            data-head={head}
        >
            <span
                className="h-2.5 w-2.5 flex-none rounded-full border border-border/70"
                style={{ backgroundColor: info?.color ?? 'transparent' }}
            />
            <span className="truncate">
                {from !== undefined
                    ? t('heads.headSwap', {
                          head,
                          from: from?.name ?? t('heads.empty'),
                          to: name,
                      })
                    : t('heads.headLoad', { head, filament: name })}
            </span>
        </span>
    );
}

/**
 * Multi-head load list for a calibration print: what to load on each head
 * before printing, then each reload pause with only the heads that change.
 */
export default function CalibrationHeadLoads({
    plan,
    describe,
    className,
    testId,
}: CalibrationHeadLoadsProps) {
    const { t } = useTranslation('calibration');
    const info = (id: string) => (id ? describe(id) : null);
    const [initial, ...pauses] = plan.events;
    if (!initial) return null;
    return (
        <div className={cn('space-y-1.5', className)} data-testid={testId}>
            <p className="text-[11px] font-medium text-muted-foreground">
                {t('heads.beforePrinting')}
            </p>
            <div className="flex flex-wrap gap-1">
                {initial.loads.map((id, head) => (
                    <HeadChip key={head} head={head + 1} info={info(id)} />
                ))}
            </div>
            {pauses.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">{t('heads.noPause')}</p>
            ) : (
                pauses.map((event, index) => {
                    const previous = plan.events[index].loads;
                    return (
                        <div key={event.startLayer} className="space-y-1">
                            <p className="flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                <Pause className="h-3 w-3" />
                                {t('heads.pauseAtLayer', { layer: event.startLayer })}
                            </p>
                            <div className="flex flex-wrap gap-1">
                                {event.loads.map((id, head) =>
                                    event.changed[head] ? (
                                        <HeadChip
                                            key={head}
                                            head={head + 1}
                                            info={info(id)}
                                            from={info(previous[head])}
                                            changed
                                        />
                                    ) : null
                                )}
                            </div>
                        </div>
                    );
                })
            )}
        </div>
    );
}
