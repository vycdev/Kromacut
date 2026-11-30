import { useTranslation } from 'react-i18next';
import React, { useState, useEffect, useMemo } from 'react';
import { RgbaColorPicker } from '@/components/ui/localized-color-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { CollapsibleCard } from '@/components/CollapsibleCard';
import { LayoutGrid, List, X } from 'lucide-react';
import {
    formatShare,
    loadSwatchViewPrefs,
    orderSwatches,
    saveSwatchViewPrefs,
    type SwatchViewPrefs,
} from '@/lib/swatchView';

interface SwatchEntry {
    hex: string;
    a: number;
    count: number;
    isTransparent?: boolean;
}
interface Props {
    swatches: SwatchEntry[];
    loading: boolean;
    cap: number;
    onSwatchDelete?: (sw: SwatchEntry) => Promise<void> | void;
    onSwatchApply?: (original: SwatchEntry, newHex: string) => Promise<void> | void;
}

export const SwatchesPanel: React.FC<Props> = ({
    swatches,
    loading,
    cap,
    onSwatchDelete,
    onSwatchApply,
}) => {
    const { t, i18n } = useTranslation('workspace');
    const [openSwatch, setOpenSwatch] = useState<SwatchEntry | null>(null);
    // Display order and layout only: the shared swatches array and its indices stay untouched.
    const [view, setView] = useState<SwatchViewPrefs>(loadSwatchViewPrefs);
    const [hovered, setHovered] = useState<SwatchEntry | null>(null);
    // A new image or edit replaces the swatches; drop a readout for a color that may be gone.
    useEffect(() => setHovered(null), [swatches]);
    const updateView = (patch: Partial<SwatchViewPrefs>) => {
        setView((current) => {
            const next = { ...current, ...patch };
            saveSwatchViewPrefs(next);
            return next;
        });
    };
    const ordered = useMemo(
        () => orderSwatches(swatches, view.sort).slice(0, cap),
        [swatches, view.sort, cap]
    );
    const shareOf = useMemo(() => {
        const map = new Map<SwatchEntry, number>();
        for (const entry of ordered) map.set(entry.swatch, entry.share);
        return map;
    }, [ordered]);
    const locale = i18n.resolvedLanguage;
    const swatchBackground = (s: SwatchEntry): React.CSSProperties => {
        if (s.a === 0) {
            return {
                background: `repeating-conic-gradient(rgba(255,255,255,0.1) 0% 25%, rgba(0,0,0,0.1) 0% 50%) 50% / 4px 4px`,
            };
        }
        if (s.a < 255) {
            const r = parseInt(s.hex.slice(1, 3), 16) || 0;
            const g = parseInt(s.hex.slice(3, 5), 16) || 0;
            const b = parseInt(s.hex.slice(5, 7), 16) || 0;
            const alpha = (s.a / 255).toFixed(3);
            return {
                background: `linear-gradient(rgba(${r}, ${g}, ${b}, ${alpha}), rgba(${r}, ${g}, ${b}, ${alpha})), repeating-conic-gradient(rgba(255,255,255,0.1) 0% 25%, rgba(0,0,0,0.1) 0% 50%) 50% / 4px 4px`,
            };
        }
        return { background: s.hex };
    };
    const swatchTitle = (s: SwatchEntry) =>
        t(s.a === 0 ? 'swatchesPanel.transparentSwatchDetails' : 'swatchesPanel.swatchDetails', {
            color: s.hex,
            alpha: s.a,
            count: s.count,
        });
    const readout = (s: SwatchEntry) =>
        s.a === 0
            ? t('swatchesPanel.transparentReadout', { count: s.count.toLocaleString(locale) })
            : t('swatchesPanel.colorReadout', {
                  color: s.hex,
                  share: formatShare(shareOf.get(s) ?? 0, locale),
                  count: s.count.toLocaleString(locale),
              });
    const [pickerColor, setPickerColor] = useState<string>('#000000');
    const [rgba, setRgba] = useState<{
        r: number;
        g: number;
        b: number;
        a: number;
    }>({ r: 0, g: 0, b: 0, a: 1 });

    useEffect(() => {
        if (openSwatch) {
            // initialize picker color and RGBA from the swatch
            const hex = (openSwatch.hex || '#000000').replace(/^#/, '');
            const r = parseInt(hex.slice(0, 2), 16) || 0;
            const g = parseInt(hex.slice(2, 4), 16) || 0;
            const b = parseInt(hex.slice(4, 6), 16) || 0;
            const a = typeof openSwatch.a === 'number' ? openSwatch.a / 255 : 1;
            setRgba({ r, g, b, a });
            // include alpha byte in the displayed hex (RRGGBBAA)
            const aHex = Math.round(a * 255)
                .toString(16)
                .padStart(2, '0');
            setPickerColor(
                '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('') + aHex
            );
        }
    }, [openSwatch]);

    const closeModal = () => setOpenSwatch(null);

    return (
        <CollapsibleCard
            id="image-colors"
            title={t('swatchesPanel.imageColors')}
            subtitle={t('swatchesPanel.detectedColorPalette')}
            actions={
                <>
                    <span
                        className="px-2 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold font-mono"
                        aria-hidden
                        title={t('swatchesPanel.numberOfOpaqueColorSwatchesTransparentExcluded')}
                    >
                        {swatches.filter((s) => !s.isTransparent).length}
                    </span>
                    {loading && (
                        <span className="text-xs text-muted-foreground animate-pulse">
                            {t('swatchesPanel.updating')}
                        </span>
                    )}
                </>
            }
        >
            {swatches.length > 0 && (
                <div className="flex items-center justify-between gap-2 mb-2">
                    <div
                        className="grid grid-cols-2 gap-1 rounded-md bg-muted/40 p-1"
                        role="group"
                        aria-label={t('swatchesPanel.sortColors')}
                        data-testid="swatch-sort"
                    >
                        <Button
                            type="button"
                            size="sm"
                            variant={view.sort === 'share' ? 'default' : 'ghost'}
                            className="h-7 text-xs"
                            aria-pressed={view.sort === 'share'}
                            onClick={() => updateView({ sort: 'share' })}
                        >
                            {t('swatchesPanel.sortMostUsed')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={view.sort === 'hue' ? 'default' : 'ghost'}
                            className="h-7 text-xs"
                            aria-pressed={view.sort === 'hue'}
                            onClick={() => updateView({ sort: 'hue' })}
                        >
                            {t('swatchesPanel.sortHue')}
                        </Button>
                    </div>
                    <div
                        className="grid grid-cols-2 gap-1 rounded-md bg-muted/40 p-1"
                        role="group"
                        aria-label={t('swatchesPanel.colorLayout')}
                        data-testid="swatch-layout"
                    >
                        <Button
                            type="button"
                            size="sm"
                            variant={view.layout === 'grid' ? 'default' : 'ghost'}
                            className="h-7 w-8 px-0"
                            aria-pressed={view.layout === 'grid'}
                            aria-label={t('swatchesPanel.gridView')}
                            title={t('swatchesPanel.gridView')}
                            onClick={() => updateView({ layout: 'grid' })}
                        >
                            <LayoutGrid />
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={view.layout === 'list' ? 'default' : 'ghost'}
                            className="h-7 w-8 px-0"
                            aria-pressed={view.layout === 'list'}
                            aria-label={t('swatchesPanel.listView')}
                            title={t('swatchesPanel.listView')}
                            onClick={() => updateView({ layout: 'list' })}
                        >
                            <List />
                        </Button>
                    </div>
                </div>
            )}
            {swatches.length === 0 ? (
                <div
                    className="py-4 text-center text-sm text-muted-foreground rounded-lg bg-muted/30"
                    aria-live="polite"
                >
                    {t('swatchesPanel.noSwatches')}
                </div>
            ) : view.layout === 'grid' ? (
                <div
                    className="grid gap-x-2 gap-y-2.5 p-3 rounded-lg bg-muted/30"
                    style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(15px, 1fr))' }}
                    data-testid="swatch-grid"
                    onMouseLeave={() => setHovered(null)}
                >
                    {ordered.map(({ swatch: s, bar }) => (
                        <div key={s.hex + '-' + s.a} className="flex flex-col gap-0.5">
                            <button
                                type="button"
                                onClick={() => setOpenSwatch(s)}
                                onMouseEnter={() => setHovered(s)}
                                onFocus={() => setHovered(s)}
                                title={swatchTitle(s)}
                                className="rounded border border-border/70 cursor-pointer hover:border-primary hover:shadow-md transition-all duration-200 hover:scale-110 select-none"
                                style={{ aspectRatio: '1', ...swatchBackground(s) }}
                            />
                            <span
                                className="h-0.5 rounded-full bg-primary"
                                style={{ width: `${Math.max(bar > 0 ? 8 : 0, bar * 100)}%` }}
                                aria-hidden
                            />
                        </div>
                    ))}
                </div>
            ) : (
                <div
                    className="max-h-72 overflow-y-auto rounded-lg border border-border/50"
                    data-testid="swatch-list"
                    onMouseLeave={() => setHovered(null)}
                >
                    {ordered.map(({ swatch: s, share, bar }) => (
                        <button
                            key={s.hex + '-' + s.a}
                            type="button"
                            onClick={() => setOpenSwatch(s)}
                            onMouseEnter={() => setHovered(s)}
                            onFocus={() => setHovered(s)}
                            title={swatchTitle(s)}
                            className="grid w-full grid-cols-[16px_4.5rem_1fr_3.5rem] items-center gap-2 px-2 py-1 text-left text-xs border-b border-border/40 last:border-b-0 hover:bg-accent focus-visible:bg-accent focus-visible:outline-none cursor-pointer select-none"
                        >
                            <span
                                className="h-4 w-4 rounded border border-border/70"
                                style={swatchBackground(s)}
                                aria-hidden
                            />
                            <span className="font-mono">
                                {s.a === 0 ? t('swatchesPanel.transparent') : s.hex}
                            </span>
                            <span
                                className="h-1.5 rounded-full bg-muted overflow-hidden"
                                aria-hidden
                            >
                                <span
                                    className="block h-full rounded-full bg-primary"
                                    style={{ width: `${Math.max(bar > 0 ? 3 : 0, bar * 100)}%` }}
                                />
                            </span>
                            <span className="font-mono text-right text-muted-foreground">
                                {s.a === 0 ? '' : formatShare(share, locale)}
                            </span>
                        </button>
                    ))}
                </div>
            )}
            {swatches.length > 0 && (
                <p
                    className="mt-2 min-h-4 truncate text-xs text-muted-foreground"
                    data-testid="swatch-readout"
                >
                    {hovered ? readout(hovered) : t('swatchesPanel.hoverForShare')}
                </p>
            )}

            {/* Modal: color picker + Apply / Cancel */}
            {openSwatch && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={t('swatchesPanel.editSwatchColor')}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') closeModal();
                    }}
                    className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
                >
                    <Card className="w-full max-w-sm border border-border/50 shadow-xl">
                        {/* Header */}
                        <div className="flex justify-between items-center p-6 border-b border-border/50">
                            <div>
                                <h2 className="font-semibold text-foreground text-base">
                                    {t('swatchesPanel.editColor')}
                                </h2>
                                <p className="text-xs text-muted-foreground mt-1">
                                    {t('swatchesPanel.adjustTheColorAndTransparency')}
                                </p>
                            </div>
                            <button
                                aria-label={t('swatchesPanel.close')}
                                onClick={() => closeModal()}
                                className="h-6 w-6 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 rounded transition-colors select-none"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-6 space-y-5">
                            {/* Color picker */}
                            <div className="flex justify-center">
                                <RgbaColorPicker
                                    color={rgba}
                                    onChange={(c: {
                                        r: number;
                                        g: number;
                                        b: number;
                                        a: number;
                                    }) => {
                                        setRgba(c);
                                        const aHex = Math.round(c.a * 255)
                                            .toString(16)
                                            .padStart(2, '0');
                                        setPickerColor(
                                            '#' +
                                                [c.r, c.g, c.b]
                                                    .map((v) => v.toString(16).padStart(2, '0'))
                                                    .join('') +
                                                aHex
                                        );
                                    }}
                                />
                            </div>

                            {/* Hex input and Preview in a row */}
                            <div className="space-y-2">
                                <label className="text-xs font-medium text-foreground">
                                    {t('swatchesPanel.hexValue')}
                                </label>
                                <Input
                                    value={pickerColor}
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        if (/^#?[0-9a-fA-F]{0,8}$/.test(v)) {
                                            const hex = v.startsWith('#') ? v.slice(1) : v;
                                            if (hex.length === 8) {
                                                const r = parseInt(hex.slice(0, 2), 16) || 0;
                                                const g = parseInt(hex.slice(2, 4), 16) || 0;
                                                const b = parseInt(hex.slice(4, 6), 16) || 0;
                                                const a =
                                                    (parseInt(hex.slice(6, 8), 16) || 255) / 255;
                                                setRgba((p) => ({
                                                    ...p,
                                                    r,
                                                    g,
                                                    b,
                                                    a,
                                                }));
                                            } else if (hex.length === 6) {
                                                const r = parseInt(hex.slice(0, 2), 16) || 0;
                                                const g = parseInt(hex.slice(2, 4), 16) || 0;
                                                const b = parseInt(hex.slice(4, 6), 16) || 0;
                                                setRgba((p) => ({
                                                    ...p,
                                                    r,
                                                    g,
                                                    b,
                                                }));
                                            }
                                            setPickerColor(v.startsWith('#') ? v : '#' + v);
                                        }
                                    }}
                                    placeholder="#RRGGBBAA"
                                    className="font-mono text-sm"
                                />
                            </div>

                            {/* Actions */}
                            <div className="flex gap-2 pt-3">
                                <Button
                                    variant="outline"
                                    className="flex-1 transition-colors"
                                    onClick={async () => {
                                        if (!openSwatch) return;
                                        try {
                                            if (onSwatchDelete) {
                                                await onSwatchDelete(openSwatch);
                                            }
                                        } catch (err) {
                                            console.warn('swatch delete handler failed', err);
                                        }
                                        closeModal();
                                    }}
                                >
                                    {t('swatchesPanel.delete')}
                                </Button>

                                <Button
                                    className="flex-1 bg-green-600 hover:bg-green-700 text-white font-semibold transition-all duration-200 shadow-md hover:shadow-lg hover:scale-105 active:scale-95"
                                    onClick={async () => {
                                        if (!openSwatch) return;
                                        let hex = pickerColor || '';
                                        const normFromRgba = () => {
                                            const { r, g, b, a } = rgba;
                                            const aHex = Math.round(a * 255)
                                                .toString(16)
                                                .padStart(2, '0');
                                            return (
                                                '#' +
                                                [r, g, b]
                                                    .map((v) => v.toString(16).padStart(2, '0'))
                                                    .join('') +
                                                aHex
                                            );
                                        };
                                        if (!/^#?[0-9a-fA-F]{6,8}$/.test(hex)) {
                                            hex = normFromRgba();
                                        } else {
                                            if (!hex.startsWith('#')) hex = '#' + hex;
                                            hex = '#' + hex.slice(1).toLowerCase();
                                            if (hex.length === 7) {
                                                const aHex = Math.round(rgba.a * 255)
                                                    .toString(16)
                                                    .padStart(2, '0');
                                                hex = hex + aHex;
                                            }
                                        }
                                        try {
                                            if (onSwatchApply) {
                                                await onSwatchApply(openSwatch, hex);
                                            }
                                        } catch (err) {
                                            console.warn('swatch apply handler failed', err);
                                        }
                                        closeModal();
                                    }}
                                >
                                    {t('swatchesPanel.apply')}
                                </Button>
                            </div>
                        </div>
                    </Card>
                </div>
            )}
        </CollapsibleCard>
    );
};

// (native color input used; integrated sliders removed)
