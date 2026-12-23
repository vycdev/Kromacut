import { useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { SEGMENT_GROUP, segmentClass } from '@/components/ui/segmented';
import { cn } from '@/lib/utils';

export interface PlanComparisonPlan {
    id: string;
    title: string;
    /** The picture the plan prints, as an object URL; null shows `children` in its place. */
    picture: { src: string; width: number; height: number } | null;
    stats: { label: string; value: ReactNode; tone?: 'better' }[];
    /** Sits at the end of the title row. */
    action?: ReactNode;
    /** Under the stats, inside the card. */
    children?: ReactNode;
    /** The picture is still being worked out. */
    busy?: boolean;
}

interface PlanComparisonProps {
    plans: PlanComparisonPlan[];
    /** Accessible name of the switch a narrow pane shows. */
    label: string;
    testId?: string;
}

/**
 * Plans side by side: the picture each prints, then its numbers, with matching rows level across
 * the cards. A container narrower than 32rem shows one card, the last plan first, and a switch.
 */
export default function PlanComparison({ plans, label, testId }: PlanComparisonProps) {
    const [chosenId, setChosenId] = useState<string | null>(null);
    const shown = plans.find((plan) => plan.id === chosenId) ?? plans[plans.length - 1];
    // Title, picture, stats, children: the rows every card spans.
    const statRows = Math.max(0, ...plans.map((plan) => plan.stats.length));

    return (
        <div className="@container" data-testid={testId}>
            <div
                role="group"
                aria-label={label}
                className={cn(SEGMENT_GROUP, 'mb-3 flex @min-[32rem]:hidden')}
            >
                {plans.map((plan) => (
                    <button
                        key={plan.id}
                        type="button"
                        aria-pressed={plan === shown}
                        onClick={() => setChosenId(plan.id)}
                        className={segmentClass(
                            plan === shown,
                            'h-8 min-w-0 flex-1 truncate px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                        )}
                    >
                        {plan.title}
                    </button>
                ))}
            </div>
            <div className="grid gap-x-3 @min-[32rem]:auto-cols-fr @min-[32rem]:grid-flow-col">
                {plans.map((plan) => (
                    <section
                        key={plan.id}
                        aria-label={plan.title}
                        aria-busy={plan.busy || undefined}
                        data-testid={testId && `${testId}-${plan.id}`}
                        className={cn(
                            'min-w-0 grid-rows-subgrid overflow-hidden rounded-lg border border-border bg-card',
                            plan === shown ? 'grid' : 'hidden @min-[32rem]:grid'
                        )}
                        style={{ gridRow: `span ${statRows + 3}` }}
                    >
                        <header className="flex min-h-12 items-center justify-between gap-2 px-3 py-2">
                            <h3 className="min-w-0 truncate text-sm font-semibold">{plan.title}</h3>
                            {plan.action}
                        </header>
                        {plan.picture ? (
                            <>
                                <div className="relative flex items-center justify-center bg-muted">
                                    <img
                                        src={plan.picture.src}
                                        width={plan.picture.width}
                                        height={plan.picture.height}
                                        alt={plan.title}
                                        className={cn(
                                            'max-h-72 w-full object-contain [image-rendering:pixelated]',
                                            plan.busy && 'opacity-40'
                                        )}
                                    />
                                    {plan.busy && <Spinner className="absolute" />}
                                </div>
                                <dl className="contents">
                                    {plan.stats.map((stat) => (
                                        <div
                                            key={stat.label}
                                            className="flex items-center justify-between gap-3 border-t border-border px-3 py-1.5 text-xs"
                                        >
                                            <dt className="text-muted-foreground">{stat.label}</dt>
                                            <dd
                                                className={cn(
                                                    'text-right font-semibold tabular-nums',
                                                    stat.tone === 'better' &&
                                                        'text-emerald-600 dark:text-emerald-400'
                                                )}
                                            >
                                                {stat.value}
                                            </dd>
                                        </div>
                                    ))}
                                </dl>
                                {plan.children && (
                                    <div
                                        className="border-t border-border px-3 py-2"
                                        style={{ gridRow: statRows + 3 }}
                                    >
                                        {plan.children}
                                    </div>
                                )}
                            </>
                        ) : (
                            <div
                                className="relative flex min-h-40 flex-col items-center justify-center gap-2 bg-muted p-4 text-center text-sm text-muted-foreground"
                                style={{ gridRow: '2 / -1' }}
                            >
                                {plan.busy && <Spinner />}
                                {plan.children}
                            </div>
                        )}
                    </section>
                ))}
            </div>
        </div>
    );
}

function Spinner({ className }: { className?: string }) {
    return <Loader2 className={cn('h-5 w-5 animate-spin', className)} aria-hidden />;
}
