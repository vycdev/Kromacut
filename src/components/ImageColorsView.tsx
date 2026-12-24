import { useTranslation } from 'react-i18next';
import React, { memo } from 'react';
import { LayoutGrid, List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { segmentClass } from '@/components/ui/segmented';
import { suggestedFilamentName } from '@/lib/filamentNames';
import {
    formatShare,
    swatchKey,
    type OrderedSwatch,
    type SwatchViewPrefs,
    type ViewSwatch,
} from '@/lib/swatchView';

/**
 * Presentational pieces of the Image colors panel. Every swatch, in either layout, calls
 * `onPick(swatch)` when chosen, so the panel decides what a pick opens. Hover and focus are
 * reported separately so the readout can follow whichever is active.
 */

export type PanelSwatch = ViewSwatch;

const CHECKER = `repeating-conic-gradient(rgba(255,255,255,0.1) 0% 25%, rgba(0,0,0,0.1) 0% 50%) 50% / 4px 4px`;

function swatchBackground(s: PanelSwatch): React.CSSProperties {
    if (s.a === 0) return { background: CHECKER };
    if (s.a < 255) {
        const r = parseInt(s.hex.slice(1, 3), 16) || 0;
        const g = parseInt(s.hex.slice(3, 5), 16) || 0;
        const b = parseInt(s.hex.slice(5, 7), 16) || 0;
        const alpha = (s.a / 255).toFixed(3);
        const tint = `rgba(${r}, ${g}, ${b}, ${alpha})`;
        return { background: `linear-gradient(${tint}, ${tint}), ${CHECKER}` };
    }
    return { background: s.hex };
}

/** Above this, the image isn't reduced yet: naming thousands of photo colors is slow and no help. */
const MAX_NAMED_COLORS = 256;

/** A color chip with the same checkerboard for transparency as the swatches. */
export const SwatchChip: React.FC<{ swatch: PanelSwatch; className: string }> = ({
    swatch,
    className,
}) => <span className={className} style={swatchBackground(swatch)} aria-hidden />;

/**
 * Focus from the keyboard, not a click: only that highlights a color, so a clicked swatch
 * doesn't keep the canvas dimmed. A swatch refocused after Escape counts as keyboard focus.
 */
function keyboardFocus(e: React.FocusEvent<HTMLElement>) {
    try {
        return e.currentTarget.matches(':focus-visible');
    } catch {
        return true;
    }
}

interface SwatchHandlers {
    onPick: (s: PanelSwatch, event: React.MouseEvent) => void;
    onHover: (key: string | null) => void;
    onFocusSwatch: (key: string | null) => void;
    /** Legacy tooltip text (hex, alpha, count); other tools and tests rely on it. */
    title: (s: PanelSwatch) => string;
    /** Full accessible name: hex, color name where shown, alpha, share, and pixel count. */
    label: (s: PanelSwatch, share: number, name?: string) => string;
    locale?: string;
    /** The swatch whose "Merge into…" popover is open. */
    selectedKey?: string | null;
    /** The swatches chosen in "Merge several colors"; null outside it. */
    chosenKeys?: ReadonlySet<string> | null;
}

interface ViewControlsProps {
    view: SwatchViewPrefs;
    onChange: (patch: Partial<SwatchViewPrefs>) => void;
    /** Extra controls shown before the layout toggle, such as the Pick from image eyedropper. */
    children?: React.ReactNode;
}

export const SwatchViewControls: React.FC<ViewControlsProps> = ({ view, onChange, children }) => {
    const { t } = useTranslation('workspace');
    const sortOption =
        'min-h-7 h-auto flex-auto px-1 py-0 text-xs/3.5 whitespace-normal max-[22rem]:px-0.5';
    const layoutOption = 'h-7 w-8 px-0 max-[22rem]:w-7';
    return (
        <div className="flex flex-wrap items-center gap-2 max-[22rem]:gap-1">
            <div
                className="mr-auto flex flex-1 max-w-44 gap-1 rounded-md bg-muted p-1"
                role="group"
                aria-label={t('swatchesPanel.sortColors')}
                data-testid="swatch-sort"
            >
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={segmentClass(view.sort === 'share', sortOption)}
                    aria-pressed={view.sort === 'share'}
                    onClick={() => onChange({ sort: 'share' })}
                >
                    {t('swatchesPanel.sortMostUsed')}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={segmentClass(view.sort === 'hue', sortOption)}
                    aria-pressed={view.sort === 'hue'}
                    onClick={() => onChange({ sort: 'hue' })}
                >
                    {t('swatchesPanel.sortHue')}
                </Button>
            </div>
            {children}
            <div
                className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1"
                role="group"
                aria-label={t('swatchesPanel.colorLayout')}
                data-testid="swatch-layout"
            >
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={segmentClass(view.layout === 'grid', layoutOption)}
                    aria-pressed={view.layout === 'grid'}
                    aria-label={t('swatchesPanel.gridView')}
                    title={t('swatchesPanel.gridView')}
                    onClick={() => onChange({ layout: 'grid' })}
                >
                    <LayoutGrid />
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={segmentClass(view.layout === 'list', layoutOption)}
                    aria-pressed={view.layout === 'list'}
                    aria-label={t('swatchesPanel.listView')}
                    title={t('swatchesPanel.listView')}
                    onClick={() => onChange({ layout: 'list' })}
                >
                    <List />
                </Button>
            </div>
        </div>
    );
};

interface SwatchesProps extends SwatchHandlers {
    entries: OrderedSwatch<PanelSwatch>[];
}

/** Square swatches with a share bar under each; scrolls so the readout stays in view. */
export const SwatchGrid = memo(function SwatchGrid({
    entries,
    onPick,
    onHover,
    onFocusSwatch,
    title,
    label,
    selectedKey,
    chosenKeys,
}: SwatchesProps) {
    return (
        <div
            className="grid gap-x-2 gap-y-2.5 p-3 rounded-lg bg-muted/30 max-h-72 overflow-y-auto"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(28px, 1fr))' }}
            data-testid="swatch-grid"
        >
            {entries.map(({ swatch: s, share, bar }) => {
                const key = swatchKey(s);
                return (
                    <div key={key} className="flex flex-col gap-0.5">
                        <button
                            type="button"
                            onClick={(e) => onPick(s, e)}
                            onMouseEnter={() => onHover(key)}
                            onMouseLeave={() => onHover(null)}
                            onFocus={(e) => onFocusSwatch(keyboardFocus(e) ? key : null)}
                            onBlur={() => onFocusSwatch(null)}
                            title={title(s)}
                            aria-label={label(s, share)}
                            aria-haspopup={chosenKeys ? undefined : 'dialog'}
                            aria-expanded={chosenKeys ? undefined : key === selectedKey}
                            aria-pressed={chosenKeys?.has(key)}
                            data-swatch-key={key}
                            data-selected={
                                key === selectedKey || chosenKeys?.has(key) ? 'true' : undefined
                            }
                            className="rounded border border-border/70 cursor-pointer hover:border-primary hover:shadow-md transition-all duration-200 hover:scale-110 select-none data-[selected=true]:ring-2 data-[selected=true]:ring-primary data-[selected=true]:ring-offset-1 data-[selected=true]:ring-offset-background"
                            style={{ aspectRatio: '1', ...swatchBackground(s) }}
                        />
                        <span
                            className="h-0.5 rounded-full bg-primary"
                            style={{ width: `${Math.max(bar > 0 ? 8 : 0, bar * 100)}%` }}
                            aria-hidden
                        />
                    </div>
                );
            })}
        </div>
    );
});

/** One row per color: chip, hex, name and percentage, with the share bar on a second line. */
export const SwatchList = memo(function SwatchList({
    entries,
    onPick,
    onHover,
    onFocusSwatch,
    title,
    label,
    locale,
    selectedKey,
    chosenKeys,
}: SwatchesProps) {
    const { t } = useTranslation('workspace');
    return (
        <div
            className="max-h-72 overflow-y-auto rounded-lg border border-border/50"
            data-testid="swatch-list"
        >
            {entries.map(({ swatch: s, share, bar }) => {
                const key = swatchKey(s);
                const name =
                    s.a !== 0 && entries.length <= MAX_NAMED_COLORS
                        ? suggestedFilamentName(s.hex)
                        : undefined;
                return (
                    <button
                        key={key}
                        type="button"
                        onClick={(e) => onPick(s, e)}
                        onMouseEnter={() => onHover(key)}
                        onMouseLeave={() => onHover(null)}
                        onFocus={(e) => onFocusSwatch(keyboardFocus(e) ? key : null)}
                        onBlur={() => onFocusSwatch(null)}
                        title={title(s)}
                        aria-label={label(s, share, name)}
                        aria-haspopup={chosenKeys ? undefined : 'dialog'}
                        aria-expanded={chosenKeys ? undefined : key === selectedKey}
                        aria-pressed={chosenKeys?.has(key)}
                        data-swatch-key={key}
                        data-selected={
                            key === selectedKey || chosenKeys?.has(key) ? 'true' : undefined
                        }
                        className="data-[selected=true]:bg-accent aria-pressed:shadow-[inset_3px_0_0_var(--color-primary)] grid w-full grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 px-2 py-1 text-left text-xs border-b border-border/40 last:border-b-0 hover:bg-accent focus-visible:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring cursor-pointer select-none"
                    >
                        <span
                            className="row-span-2 size-6 rounded border border-border/70"
                            style={swatchBackground(s)}
                            aria-hidden
                        />
                        <span className="flex h-4 min-w-0 items-baseline gap-2">
                            <span className="truncate font-mono">
                                {s.a === 0 ? t('swatchesPanel.transparent') : s.hex}
                            </span>
                            {name ? (
                                <span className="min-w-0 truncate text-muted-foreground">
                                    {name}
                                </span>
                            ) : null}
                        </span>
                        <span className="text-right font-medium tabular-nums text-muted-foreground">
                            {s.a === 0 ? '' : formatShare(share, locale)}
                        </span>
                        {/* The bar sits on its own line so the row fits a narrow sidebar. */}
                        <span
                            className="col-span-2 h-1 rounded-full bg-muted overflow-hidden"
                            aria-hidden
                        >
                            <span
                                className="block h-full rounded-full bg-primary"
                                // Squared back to linear, so lengths compare like the percentages
                                // beside them; a color in use keeps a visible dot.
                                style={{ width: bar > 0 ? `max(4px, ${bar * bar * 100}%)` : 0 }}
                            />
                        </span>
                    </button>
                );
            })}
        </div>
    );
});

interface ReadoutProps {
    shown: OrderedSwatch<PanelSwatch>;
    locale?: string;
}

/** The hex, name and share of the hovered or focused color; its tooltip has the pixel count. */
export const SwatchReadout: React.FC<ReadoutProps> = ({ shown, locale }) => {
    const { t } = useTranslation('workspace');
    const { swatch: s, share } = shown;
    return (
        <p className="break-words text-xs text-muted-foreground" data-testid="swatch-readout">
            {s.a === 0
                ? t('swatchesPanel.transparentReadout', {
                      count: s.count.toLocaleString(locale),
                  })
                : t('swatchesPanel.colorReadout', {
                      color: `${s.hex} · ${suggestedFilamentName(s.hex)}`,
                      share: formatShare(share, locale),
                  })}
        </p>
    );
};
