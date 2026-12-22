import { Merge, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { SwatchChip, type PanelSwatch } from '@/components/ImageColorsView';
import { rgbaToHex, swatchRgba } from '@/lib/colorMerge';
import { swatchKey } from '@/lib/swatchView';

interface Props {
    group: { swatches: PanelSwatch[]; target: PanelSwatch | null };
    /** Chooses the color to keep. */
    onTarget: (swatch: PanelSwatch) => void;
    onMerge: () => void;
    onClose: () => void;
}

/** "Merge several colors": the chosen swatches, the one to keep among them, and Merge. */
export function SwatchMergeGroup({ group, onTarget, onMerge, onClose }: Props) {
    const { t } = useTranslation('workspace');
    const { swatches, target } = group;
    const name = (s: PanelSwatch) =>
        s.a === 0 ? t('swatchesPanel.transparent') : rgbaToHex(swatchRgba(s.hex, s.a));
    return (
        <section
            aria-label={t('swatchesPanel.mergeSeveral')}
            data-testid="swatch-merge-group"
            className="flex flex-col gap-2 rounded-lg border border-border/70 p-3"
        >
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-sm font-semibold">
                    {t(target ? 'swatchesPanel.mergeInto' : 'swatchesPanel.mergeSeveral')}
                </p>
                <button
                    type="button"
                    aria-label={t('swatchesPanel.close')}
                    onClick={onClose}
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>
            {target ? (
                <div className="-m-1 flex max-h-28 flex-wrap gap-2 overflow-y-auto p-1">
                    {swatches.map((s) => (
                        <button
                            key={swatchKey(s)}
                            type="button"
                            aria-pressed={s === target}
                            aria-label={name(s)}
                            title={name(s)}
                            data-testid="merge-keep"
                            onClick={() => onTarget(s)}
                            className="cursor-pointer rounded outline-none ring-offset-1 ring-offset-background hover:ring-1 hover:ring-primary focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-primary"
                        >
                            <SwatchChip
                                swatch={s}
                                className="block size-7 rounded border border-border/70"
                            />
                        </button>
                    ))}
                </div>
            ) : (
                <p className="text-xs text-muted-foreground">
                    {t('swatchesPanel.mergeSeveralHint')}
                </p>
            )}
            <Button
                type="button"
                className="w-full min-w-0"
                disabled={!target}
                onClick={onMerge}
                data-testid="merge-several-apply"
            >
                <Merge aria-hidden />
                <span className="truncate">
                    {target
                        ? t('swatchesPanel.mergeIntoColor', { color: name(target) })
                        : t('swatchesPanel.chooseTarget')}
                </span>
            </Button>
        </section>
    );
}
