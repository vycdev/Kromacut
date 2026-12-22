import { useTranslation } from 'react-i18next';
import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Merge, Pipette, SwatchBook, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PopoverContent } from '@/components/ui/popover';
import { formatShare, swatchKey } from '@/lib/swatchView';
import { rgbaToHex, swatchRgba } from '@/lib/colorMerge';
import { SwatchChip, type PanelSwatch } from '@/components/ImageColorsView';
import type { MergeSuggestion } from '@/types/workspace';

interface Props {
    swatch: PanelSwatch;
    /** Share of the nontransparent pixels (0–1). */
    share: number;
    touching: MergeSuggestion[];
    closest: MergeSuggestion[];
    target: PanelSwatch | null;
    onTarget: (swatch: PanelSwatch | null) => void;
    onRecolor: () => void;
    /** Opens the closest reference filaments for this color; omitted unless it is fully opaque. */
    onFilaments?: () => void;
    onMerge: () => void;
    onClose: () => void;
    /** Focus the swatch the popover belongs to after it closes. */
    onReturnFocus: () => void;
    locale?: string;
}

/** True for clicks the popover must survive: the canvas (it picks a target) and the swatches. */
function keepsPopoverOpen(target: EventTarget | null) {
    return (
        target instanceof Element &&
        !!target.closest('[data-testid="canvas-preview"], [data-swatch-anchor]')
    );
}

/** Copies a hex code, then says so for a moment. The code beside it stays selectable text. */
const CopyHexButton: React.FC<{ hex: string }> = ({ hex }) => {
    const { t } = useTranslation('workspace');
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 1500);
        return () => window.clearTimeout(timer);
    }, [copied]);
    const label = t('swatchesPanel.copyHex', { color: hex });
    return (
        <>
            <button
                type="button"
                aria-label={label}
                title={label}
                onClick={() => {
                    // No clipboard, or refused: nothing is copied, so don't say it was.
                    navigator.clipboard?.writeText(hex).then(
                        () => setCopied(true),
                        () => setCopied(false)
                    );
                }}
                className="-my-0.5 h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 cursor-pointer"
                data-testid="swatch-copy-hex"
            >
                {copied ? (
                    <Check className="h-3.5 w-3.5 text-primary" aria-hidden />
                ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                )}
            </button>
            <span role="status" className="text-xs text-muted-foreground">
                {copied ? t('swatchesPanel.copiedHex') : null}
            </span>
        </>
    );
};

/**
 * "Merge into…" for one image color: suggested targets (colors touching it in the image and the
 * closest colors by ΔE), or any color clicked on the image. The canvas previews the chosen
 * target; Merge applies it as one Undo step. "Recolor…" opens the color picker.
 */
export const SwatchMergePopover: React.FC<Props> = ({
    swatch,
    share,
    touching,
    closest,
    target,
    onTarget,
    onRecolor,
    onFilaments,
    onMerge,
    onClose,
    onReturnFocus,
    locale,
}) => {
    const { t } = useTranslation('workspace');
    const dismissedOutside = useRef(false);
    const closeRef = useRef<HTMLButtonElement | null>(null);
    const name = (s: PanelSwatch) =>
        s.a === 0 ? t('swatchesPanel.transparent') : rgbaToHex(swatchRgba(s.hex, s.a));
    const targetKey = target ? swatchKey(target) : null;
    const suggested = new Set([...touching, ...closest].map((s) => swatchKey(s.swatch)));
    const chip = (s: PanelSwatch, deltaE?: number, testId?: string) => {
        const key = swatchKey(s);
        const chosen = key === targetKey;
        return (
            <button
                key={key + (deltaE === undefined ? '' : '-closest')}
                type="button"
                aria-pressed={chosen}
                data-testid={testId}
                data-color={name(s)}
                onClick={() => {
                    onTarget(chosen ? null : s);
                    // Clearing a picked target removes its chip; keep focus in the popover.
                    if (chosen && !suggested.has(key)) closeRef.current?.focus();
                }}
                className={`flex min-h-8 flex-wrap items-center gap-x-1.5 rounded-md border px-1.5 py-1 text-left text-xs font-medium cursor-pointer transition-colors ${
                    chosen
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border/70 hover:border-primary hover:bg-accent'
                }`}
            >
                <SwatchChip
                    swatch={s}
                    className="size-4.5 shrink-0 rounded border border-border/70"
                />
                <span className="wrap-anywhere">{name(s)}</span>
                {deltaE !== undefined ? (
                    <span className="ml-auto whitespace-nowrap tabular-nums text-muted-foreground">
                        {t('swatchesPanel.deltaE', {
                            value: new Intl.NumberFormat(locale, {
                                maximumFractionDigits: deltaE < 10 ? 1 : 0,
                            }).format(deltaE),
                        })}
                    </span>
                ) : null}
            </button>
        );
    };
    return (
        <PopoverContent
            side="bottom"
            align="start"
            sideOffset={6}
            collisionPadding={8}
            // A short window scrolls the popover instead of pushing Merge out of reach.
            className="w-[var(--radix-popover-trigger-width)] max-sm:w-[calc(100vw-2rem)] min-w-64 max-w-[calc(100vw-2rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-3 space-y-3"
            data-testid="swatch-merge-popover"
            aria-label={t('swatchesPanel.mergeDialogLabel', { color: name(swatch) })}
            onInteractOutside={(e) => {
                if (keepsPopoverOpen(e.target)) e.preventDefault();
                // Dismissed by a click or focus elsewhere: that control keeps the focus.
                else dismissedOutside.current = true;
            }}
            onOpenAutoFocus={(e) => {
                // Not the copy button, whose tip would cover the popover it just opened.
                e.preventDefault();
                closeRef.current?.focus();
            }}
            onCloseAutoFocus={(e) => {
                e.preventDefault();
                if (!dismissedOutside.current) onReturnFocus();
            }}
        >
            <div className="flex items-start gap-2">
                <SwatchChip
                    swatch={swatch}
                    className="h-7 w-7 shrink-0 rounded border border-border/70"
                />
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                        <span className="font-mono text-sm font-semibold">{name(swatch)}</span>
                        {swatch.a === 0 ? null : (
                            <CopyHexButton key={swatchKey(swatch)} hex={name(swatch)} />
                        )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                        {swatch.a === 0
                            ? t('swatchesPanel.transparentReadout', {
                                  count: swatch.count.toLocaleString(locale),
                              })
                            : t('swatchesPanel.mergeSourceShare', {
                                  share: formatShare(share, locale),
                                  count: swatch.count.toLocaleString(locale),
                              })}
                    </div>
                </div>
                <button
                    type="button"
                    ref={closeRef}
                    aria-label={t('swatchesPanel.close')}
                    onClick={onClose}
                    className="h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 cursor-pointer"
                >
                    <X className="w-4 h-4" />
                </button>
            </div>
            <div className="space-y-2">
                <div className="text-sm font-semibold">{t('swatchesPanel.mergeInto')}</div>
                {[
                    touching.length > 0 && {
                        label: t('swatchesPanel.touchingColors'),
                        testId: 'merge-touching',
                        chips: touching.map((s) => chip(s.swatch, undefined, 'merge-target')),
                    },
                    closest.length > 0 && {
                        label: t('swatchesPanel.closestColors'),
                        testId: 'merge-closest',
                        chips: closest.map((s) => chip(s.swatch, s.deltaE, 'merge-target')),
                    },
                    target &&
                        !suggested.has(swatchKey(target)) && {
                            label: t('swatchesPanel.pickedTarget'),
                            chips: chip(target, undefined, 'merge-target'),
                        },
                ]
                    .filter((g): g is Exclude<typeof g, false | null | undefined> => Boolean(g))
                    .map((group) => (
                        <section key={group.label} className="space-y-1" aria-label={group.label}>
                            <div className="text-xs text-muted-foreground">{group.label}</div>
                            <div className="grid grid-cols-2 gap-1.5" data-testid={group.testId}>
                                {group.chips}
                            </div>
                        </section>
                    ))}
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Pipette className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    {t('swatchesPanel.orClickImage')}
                </p>
            </div>
            <div className="flex flex-wrap gap-2">
                <Button
                    type="button"
                    variant="outline"
                    className="flex-auto max-w-full max-sm:px-2.5"
                    onClick={onRecolor}
                >
                    {t('swatchesPanel.recolor')}
                </Button>
                {onFilaments ? (
                    <Button
                        type="button"
                        variant="outline"
                        className="flex-auto max-w-full max-sm:px-2.5"
                        onClick={onFilaments}
                        data-testid="swatch-filaments"
                    >
                        <SwatchBook aria-hidden />
                        <span className="truncate">{t('filamentMatch.open')}</span>
                    </Button>
                ) : null}
                <Button
                    type="button"
                    className="basis-full min-w-0"
                    disabled={!target}
                    onClick={onMerge}
                    data-testid="merge-apply"
                >
                    <Merge aria-hidden />
                    <span className="truncate">
                        {target
                            ? t('swatchesPanel.mergeIntoColor', { color: name(target) })
                            : t('swatchesPanel.chooseTarget')}
                    </span>
                </Button>
            </div>
        </PopoverContent>
    );
};
