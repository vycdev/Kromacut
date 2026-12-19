import { useTranslation } from 'react-i18next';
import React from 'react';
import { Check, Loader, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { ROUND_EDGES_MAX_RADIUS, ROUND_EDGES_MIN_RADIUS } from '../lib/roundEdges';
import type { RoundEdgesToolState } from '../hooks/useRoundEdgesTool';

interface ShellProps {
    testIdPrefix: string;
    containerTestId: string;
    title: string;
    slider: {
        value: number;
        min: number;
        max: number;
        label: string;
        testId: string;
        onChange: (value: number) => void;
    };
    status: string;
    failed: boolean;
    onRetry: () => void;
    cancelLabel: string;
    applyLabel: string;
    disabled: boolean;
    applying: boolean;
    canApply: boolean;
    applyAriaBusy?: boolean;
    onCancel: () => void;
    onApply: () => void;
    children: React.ReactNode;
}

/** Shared options card shell for Border and Round edges tools under the 2D preview toolbar. */
export const ShapeEdgeOptionsShell: React.FC<ShellProps> = ({
    testIdPrefix,
    containerTestId,
    title,
    slider,
    status,
    failed,
    onRetry,
    cancelLabel,
    applyLabel,
    disabled,
    applying,
    canApply,
    applyAriaBusy,
    onCancel,
    onApply,
    children,
}) => {
    const { t } = useTranslation('workspace');
    return (
        <div
            className="flex w-full flex-col gap-2.5 border-t bg-card px-4 py-3 text-left sm:w-[25rem] sm:max-w-full sm:rounded-md sm:border sm:border-border/40 sm:p-2.5 sm:shadow-md"
            data-testid={containerTestId}
            role="group"
            aria-label={title}
        >
            <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground">{title}</span>
                <span className="flex-1" />
                <Slider
                    value={[slider.value]}
                    min={slider.min}
                    max={slider.max}
                    step={1}
                    onValueChange={([v]) => slider.onChange(v)}
                    aria-label={slider.label}
                    className="w-32 cursor-pointer"
                    data-testid={slider.testId}
                    disabled={disabled}
                />
                <div className="flex-shrink-0 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-mono font-semibold whitespace-nowrap">
                    {t('previewActions.pixelSize', { size: slider.value })}
                </div>
            </div>
            {children}
            <div className="flex items-center gap-2 border-t border-border/40 pt-2">
                <p
                    className="flex-1 text-[11px] leading-snug text-muted-foreground"
                    aria-live="polite"
                    data-testid={`${testIdPrefix}-status`}
                >
                    {status}
                    {failed && (
                        <>
                            {' '}
                            <button
                                type="button"
                                onClick={onRetry}
                                className="font-medium text-primary hover:underline cursor-pointer"
                            >
                                {t('colorCleanup.retry')}
                            </button>
                        </>
                    )}
                </p>
                <Button
                    size="icon"
                    title={cancelLabel}
                    aria-label={cancelLabel}
                    onClick={onCancel}
                    disabled={applying}
                    className="h-8 w-8 border border-border bg-transparent text-foreground shadow-none hover:bg-muted"
                    data-testid={`${testIdPrefix}-cancel`}
                >
                    <X className="w-4 h-4" />
                </Button>
                <Button
                    size="icon"
                    title={applyLabel}
                    aria-label={applyLabel}
                    onClick={onApply}
                    disabled={disabled || !canApply}
                    aria-busy={applyAriaBusy}
                    className="h-8 w-8 bg-primary hover:bg-primary/90 text-primary-foreground disabled:opacity-50"
                    data-testid={`${testIdPrefix}-apply`}
                >
                    {applying ? (
                        <Loader className="w-4 h-4 animate-spin" />
                    ) : (
                        <Check className="w-4 h-4" />
                    )}
                </Button>
            </div>
        </div>
    );
};

interface Props {
    round: RoundEdgesToolState;
    disabled: boolean;
    onCancel: () => void;
}

/** The Round edges tool's options row under the 2D preview toolbar. */
export const RoundEdgesToolOptions: React.FC<Props> = ({ round, disabled, onCancel }) => {
    const { t, i18n } = useTranslation('workspace');
    const { prefs } = round;
    const number = new Intl.NumberFormat(i18n.resolvedLanguage);

    const status =
        round.status === 'failed'
            ? t('roundEdgesTool.previewFailed')
            : round.status === 'applyFailed'
              ? t('roundEdgesTool.applyFailed')
              : round.status === 'computing'
                ? t('roundEdgesTool.computing')
                : round.status === 'nothing'
                  ? t('roundEdgesTool.nothing')
                  : t('roundEdgesTool.changes', {
                        total: number.format(round.removed + round.added),
                        removed: number.format(round.removed),
                        added: number.format(round.added),
                    });

    const switches = [
        {
            id: 'round-edges-inner',
            label: t('roundEdgesTool.innerCorners'),
            checked: prefs.fillInner,
            onChange: round.setFillInner,
        },
        {
            id: 'round-edges-holes',
            label: t('roundEdgesTool.holes'),
            checked: prefs.holes,
            onChange: round.setHoles,
        },
        {
            id: 'round-edges-thin',
            label: t('roundEdgesTool.protectThin'),
            checked: prefs.protectThin,
            onChange: round.setProtectThin,
        },
    ];

    return (
        <ShapeEdgeOptionsShell
            testIdPrefix="round-edges"
            containerTestId="round-edges-options"
            title={t('roundEdgesTool.title')}
            slider={{
                value: prefs.radius,
                min: ROUND_EDGES_MIN_RADIUS,
                max: ROUND_EDGES_MAX_RADIUS,
                label: t('roundEdgesTool.radius'),
                testId: 'round-edges-radius',
                onChange: round.setRadius,
            }}
            status={status}
            failed={round.status === 'failed'}
            onRetry={round.retry}
            cancelLabel={t('roundEdgesTool.cancel')}
            applyLabel={t('roundEdgesTool.apply')}
            disabled={disabled}
            applying={round.applying}
            canApply={round.canApply}
            applyAriaBusy={round.applying}
            onCancel={onCancel}
            onApply={() => void round.apply()}
        >
            <div className="flex flex-col gap-1.5">
                {switches.map(({ id, label, checked, onChange }) => (
                    <div key={id} className="flex items-center gap-2">
                        <Switch
                            id={id}
                            checked={checked}
                            onCheckedChange={onChange}
                            disabled={disabled}
                            data-testid={id}
                        />
                        <Label htmlFor={id} className="cursor-pointer text-xs font-normal">
                            {label}
                        </Label>
                    </div>
                ))}
            </div>
        </ShapeEdgeOptionsShell>
    );
};
