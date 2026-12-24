import { useTranslation } from 'react-i18next';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { RgbaColorPicker } from '@/components/ui/localized-color-picker';
import { RecentColors } from '@/components/ui/recent-colors';
import { rememberColor } from '@/lib/recentColors';
import { formatHexByte, formatHexRgb, parseHexRgb } from '@/lib/colorSpace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { CollapsibleCard } from '@/components/CollapsibleCard';
import { Merge, Pipette, X } from 'lucide-react';
import { Popover, PopoverAnchor } from '@/components/ui/popover';
import { SwatchMergePopover } from '@/components/SwatchMergePopover';
import { SwatchMergeGroup } from '@/components/SwatchMergeGroup';
import type { FilamentMatch, SwatchInspector } from '@/types/workspace';
import { FilamentMatchPanel } from '@/components/FilamentMatchPanel';
import {
    formatShare,
    loadSwatchViewPrefs,
    orderSwatches,
    saveSwatchViewPrefs,
    swatchKey,
    type SwatchViewPrefs,
} from '@/lib/swatchView';
import {
    SwatchGrid,
    SwatchList,
    SwatchReadout,
    SwatchViewControls,
    type PanelSwatch,
} from '@/components/ImageColorsView';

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
    /** Pixels in the whole image (width × height), for shares of the nontransparent pixels. */
    pixelCount?: number;
    /** Highlight, merge target, and pick-from-image state shared with the canvas. */
    inspector: SwatchInspector;
    /** Starts a merge; false when it can't start yet (another edit is being saved). */
    onSwatchMerge?: (from: readonly SwatchEntry[], to: SwatchEntry) => boolean;
    /** Starts a recolor; false when it can't start yet. */
    onSwatchApply?: (original: SwatchEntry, newHex: string) => boolean;
    /** Closest reference filaments for a color, shared with the canvas preview. */
    filamentMatch?: FilamentMatch;
    /** Bakes the chosen filament colors in; false when it can't start yet. */
    onApplyFilaments?: (replacements: Record<string, string>) => boolean;
    /** Saves the chosen filament colors as a custom palette; false when it failed. */
    onSaveFilamentPalette?: (name: string, colors: string[], names: string[]) => boolean;
    /** Actions row under the swatches (Clean up colors). */
    children?: React.ReactNode;
}

function formatRgbaHex(r: number, g: number, b: number, a: number): string {
    return formatHexRgb(r, g, b) + formatHexByte(a * 255);
}

/** The color part of `rrggbb` or `rrggbbaa` (no `#`); the alpha byte is read separately. */
function readRgb(hex: string): { r: number; g: number; b: number } {
    const [r, g, b] = parseHexRgb(hex.slice(0, 6)) ?? [0, 0, 0];
    return { r, g, b };
}

/** Ends pick mode and closes the popover when the card collapses or the panel unmounts. */
const ResetOnUnmount: React.FC<{ onUnmount: () => void }> = ({ onUnmount }) => {
    useEffect(() => onUnmount, [onUnmount]);
    return null;
};

export const SwatchesPanel: React.FC<Props> = ({
    swatches,
    loading,
    cap,
    pixelCount,
    inspector,
    onSwatchMerge,
    onSwatchApply,
    filamentMatch,
    onApplyFilaments,
    onSaveFilamentPalette,
    children,
}) => {
    const { t, i18n } = useTranslation('workspace');
    const locale = i18n.resolvedLanguage;
    const [openSwatch, setOpenSwatch] = useState<SwatchEntry | null>(null);
    // Display order and layout only: the shared swatches array and its indices stay untouched.
    const [view, setView] = useState<SwatchViewPrefs>(loadSwatchViewPrefs);
    // The readout follows whichever of hover and keyboard focus moved last.
    const [hoveredKey, setHoveredKey] = useState<string | null>(null);
    const [focusedKey, setFocusedKey] = useState<string | null>(null);
    const [lastPointer, setLastPointer] = useState<'hover' | 'focus'>('hover');
    const onHover = useCallback((key: string | null) => {
        setHoveredKey(key);
        if (key) setLastPointer('hover');
    }, []);
    const onFocusSwatch = useCallback((key: string | null) => {
        setFocusedKey(key);
        if (key) setLastPointer('focus');
    }, []);
    const { select, group, setGroup, setHighlightKey, reset: resetInspector } = inspector;
    const selectedKey = inspector.selected ? swatchKey(inspector.selected) : null;
    const updateView = useCallback(
        (patch: Partial<SwatchViewPrefs>) => {
            const next = { ...view, ...patch };
            saveSwatchViewPrefs(next);
            setView(next);
            if (next.layout !== view.layout) {
                // The other layout's swatches unmount without mouse or blur events.
                setHoveredKey(null);
                setFocusedKey(null);
            }
        },
        [view]
    );
    const ordered = useMemo(() => {
        const transparent = swatches.find((s) => s.isTransparent || s.a === 0)?.count ?? 0;
        return orderSwatches(swatches, view.sort, {
            cap,
            nontransparentPixels: pixelCount ? Math.max(0, pixelCount - transparent) : undefined,
        });
    }, [swatches, view.sort, cap, pixelCount]);
    const chosenKeys = useMemo(() => group && new Set(group.swatches.map(swatchKey)), [group]);
    // Where a Shift-click range starts: the swatch clicked last.
    const lastPickRef = useRef<string | null>(null);
    const onPick = useCallback(
        (s: PanelSwatch, event: React.MouseEvent) => {
            const key = swatchKey(s);
            const start = lastPickRef.current;
            lastPickRef.current = key;
            if (!group && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
                // Clicking the open swatch again closes its popover.
                select(key === selectedKey ? null : s);
                return;
            }
            // Closing the popover must not take the focus from the swatch clicked now.
            if (selectedKey) skipReturnFocusRef.current = true;
            // The color whose popover is open is the first one chosen.
            const keys = new Set(chosenKeys ?? (selectedKey ? [selectedKey] : []));
            const at = ordered.findIndex((e) => swatchKey(e.swatch) === key);
            const from = ordered.findIndex((e) => swatchKey(e.swatch) === start);
            if (event.shiftKey && from >= 0) {
                const range = ordered.slice(Math.min(at, from), Math.max(at, from) + 1);
                for (const entry of range) keys.add(swatchKey(entry.swatch));
            } else if (!keys.delete(key)) keys.add(key);
            setGroup([...keys]);
        },
        [group, chosenKeys, selectedKey, ordered, select, setGroup]
    );
    // Derived, so a color that left with the last edit never shows in the readout.
    const shown = useMemo(() => {
        // Resolve each key on its own: a color removed by an edit falls back to the other.
        const find = (key: string | null) =>
            key ? (ordered.find((e) => swatchKey(e.swatch) === key) ?? null) : null;
        const hovered = find(hoveredKey);
        const focused = find(focusedKey);
        return lastPointer === 'focus' ? (focused ?? hovered) : (hovered ?? focused);
    }, [ordered, hoveredKey, focusedKey, lastPointer]);
    // The readout takes room only while it has a color to show. Between two swatches it keeps the
    // last one, so the controls below move once on the way in and once on the way out.
    const [overSwatches, setOverSwatches] = useState(false);
    const lastShownRef = useRef(shown);
    if (shown) lastShownRef.current = shown;
    const readout =
        shown ??
        (overSwatches && lastShownRef.current && ordered.includes(lastShownRef.current)
            ? lastShownRef.current
            : null);
    // The hovered or focused color is highlighted on the canvas too.
    const shownKey = shown ? swatchKey(shown.swatch) : null;
    useEffect(() => setHighlightKey(shownKey), [shownKey, setHighlightKey]);
    // A color picked on the canvas may be scrolled out of view in the panel.
    const anchorRef = useRef<HTMLDivElement | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const lastSelectedKeyRef = useRef<string | null>(null);
    if (selectedKey) lastSelectedKeyRef.current = selectedKey;
    useEffect(() => {
        if (!selectedKey) return;
        anchorRef.current
            ?.querySelector('[data-selected="true"]')
            ?.scrollIntoView({ block: 'nearest' });
    }, [selectedKey, view.layout]);
    // A hovered or focused color that an edit removed must not come back highlighted after Undo.
    useEffect(() => {
        const listed = new Set(ordered.map((e) => swatchKey(e.swatch)));
        setHoveredKey((key) => (key && !listed.has(key) ? null : key));
        setFocusedKey((key) => (key && !listed.has(key) ? null : key));
    }, [ordered]);
    const focusSwatch = (key: string | null) => {
        const button = key
            ? Array.from(
                  anchorRef.current?.querySelectorAll<HTMLElement>('[data-swatch-key]') ?? []
              ).find((el) => el.dataset.swatchKey === key)
            : null;
        // A color picked on the image may be beyond the listed swatches, and a recolored one is
        // recounted away: keep focus in the card.
        (button ?? panelRef.current)?.focus();
    };
    // Recolor applies to the image it was opened on; a new image or edit closes it.
    const openSwatchRef = useRef(openSwatch);
    openSwatchRef.current = openSwatch;
    useEffect(() => {
        if (!openSwatchRef.current) return;
        panelRef.current?.focus();
        setOpenSwatch(null);
    }, [swatches]);
    // Merge and Recolor move on from the popover, so its close must not refocus the swatch.
    const skipReturnFocusRef = useRef(false);
    // A close that skipped its focus return (Merge, Recolor, a click elsewhere) must not leave the
    // flag set for the next popover.
    useEffect(() => {
        if (selectedKey) skipReturnFocusRef.current = false;
    }, [selectedKey]);
    const dialogRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        if (openSwatch) dialogRef.current?.focus();
    }, [openSwatch]);
    const title = useCallback(
        (s: PanelSwatch) =>
            t(
                s.a === 0
                    ? 'swatchesPanel.transparentSwatchDetails'
                    : 'swatchesPanel.swatchDetails',
                {
                    color: s.hex,
                    alpha: s.a,
                    count: s.count,
                }
            ),
        [t]
    );
    const label = useCallback(
        (s: PanelSwatch, share: number, name?: string) =>
            s.a === 0
                ? t('swatchesPanel.transparentAccessibleName', {
                      count: s.count.toLocaleString(locale),
                  })
                : t('swatchesPanel.swatchAccessibleName', {
                      color: name ? `${s.hex} ${name}` : s.hex,
                      alpha: s.a,
                      share: formatShare(share, locale),
                      count: s.count.toLocaleString(locale),
                  }),
        [t, locale]
    );
    const handlers = {
        onPick,
        onHover,
        onFocusSwatch,
        title,
        label,
        locale,
        selectedKey,
        chosenKeys,
    };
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
            const { r, g, b } = readRgb(hex);
            const a = typeof openSwatch.a === 'number' ? openSwatch.a / 255 : 1;
            setRgba({ r, g, b, a });
            // include alpha byte in the displayed hex (RRGGBBAA)
            setPickerColor(formatRgbaHex(r, g, b, a));
        }
    }, [openSwatch]);

    const closeModal = () => {
        // Back to the swatch the color picker was opened for.
        if (openSwatch) focusSwatch(swatchKey(openSwatch));
        setOpenSwatch(null);
    };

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
            {/* Kept outside the swatch list, which empties while an edited image is recounted. */}
            <ResetOnUnmount onUnmount={resetInspector} />
            {/* Stays mounted while an edited image is recounted, so focus has somewhere to stay. */}
            <div
                ref={panelRef}
                tabIndex={-1}
                className="outline-none"
                data-testid="swatch-panel"
                onKeyDown={(e) => {
                    if (e.key === 'Escape' && group) setGroup(null);
                }}
            >
                {swatches.length === 0 ? (
                    <div
                        className="py-4 text-center text-sm text-muted-foreground rounded-lg bg-muted/30"
                        aria-live="polite"
                    >
                        {t('swatchesPanel.noSwatches')}
                    </div>
                ) : (
                    <div className="space-y-2">
                        <SwatchViewControls view={view} onChange={updateView}>
                            <Button
                                type="button"
                                size="sm"
                                variant={inspector.pickActive ? 'default' : 'outline'}
                                className="h-9 w-9 px-0"
                                disabled={!inspector.enabled}
                                aria-pressed={inspector.pickActive}
                                aria-label={t('swatchesPanel.pickFromImage')}
                                title={t('swatchesPanel.pickFromImage')}
                                data-testid="swatch-pick-from-image"
                                onClick={() => inspector.setPickActive(!inspector.pickActive)}
                            >
                                <Pipette aria-hidden />
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={group ? 'default' : 'outline'}
                                className="h-9 w-9 px-0"
                                disabled={!inspector.enabled || !onSwatchMerge}
                                aria-pressed={!!group}
                                aria-label={t('swatchesPanel.mergeSeveral')}
                                title={t('swatchesPanel.mergeSeveral')}
                                data-testid="swatch-merge-several"
                                onClick={() => setGroup(group ? null : [])}
                            >
                                <Merge aria-hidden />
                            </Button>
                        </SwatchViewControls>
                        <Popover
                            open={!!inspector.selected}
                            onOpenChange={(open) => {
                                if (!open) select(null);
                            }}
                            modal={false}
                        >
                            {/* The merge controls count as part of the swatches: closing the readout on
                                the way to them could move them from under the pointer. */}
                            <div
                                className="space-y-2"
                                onMouseEnter={() => setOverSwatches(true)}
                                onMouseLeave={() => {
                                    setOverSwatches(false);
                                    lastShownRef.current = null;
                                }}
                            >
                                <PopoverAnchor asChild>
                                    <div
                                        data-swatch-anchor
                                        ref={anchorRef}
                                        tabIndex={-1}
                                        className="outline-none"
                                    >
                                        {view.layout === 'grid' ? (
                                            <SwatchGrid entries={ordered} {...handlers} />
                                        ) : (
                                            <SwatchList entries={ordered} {...handlers} />
                                        )}
                                    </div>
                                </PopoverAnchor>
                                {group && (
                                    <SwatchMergeGroup
                                        group={group}
                                        onTarget={(s) =>
                                            setGroup(group.swatches.map(swatchKey), swatchKey(s))
                                        }
                                        onMerge={() => {
                                            const { swatches: chosen, target } = group;
                                            if (!target) return;
                                            const from = chosen.filter((s) => s !== target);
                                            // Not started (a touch-up is still being saved): stay open.
                                            if (!onSwatchMerge?.(from, target)) return;
                                            panelRef.current?.focus();
                                            setGroup(null);
                                        }}
                                        onClose={() => {
                                            panelRef.current?.focus();
                                            setGroup(null);
                                        }}
                                    />
                                )}
                            </div>
                            {inspector.selected ? (
                                <SwatchMergePopover
                                    swatch={inspector.selected}
                                    share={inspector.selectedShare}
                                    suggestions={inspector.suggestions}
                                    target={inspector.target}
                                    onTarget={inspector.setTarget}
                                    onRecolor={() => {
                                        skipReturnFocusRef.current = true;
                                        setOpenSwatch(inspector.selected);
                                        select(null);
                                    }}
                                    onFilaments={
                                        // Opaque colors only: Apply swaps exact opaque pixels, so
                                        // a semi-transparent swatch of the same RGB stays its own.
                                        filamentMatch && inspector.selected.a === 255
                                            ? () => {
                                                  // Focus moves to the suggestions instead.
                                                  skipReturnFocusRef.current = true;
                                                  filamentMatch.openFor(inspector.selected!.hex);
                                                  select(null);
                                              }
                                            : undefined
                                    }
                                    onMerge={() => {
                                        const from = inspector.selected;
                                        const to = inspector.target;
                                        // Not started (a touch-up is still being saved): stay open.
                                        if (!from || !to || !onSwatchMerge?.([from], to)) return;
                                        // The merged color's swatch goes away and the list is
                                        // recounted; keep focus in the card.
                                        skipReturnFocusRef.current = true;
                                        panelRef.current?.focus();
                                        select(null);
                                    }}
                                    onClose={() => select(null)}
                                    onReturnFocus={() => {
                                        // Back to the swatch it opened from, if that color still exists.
                                        if (skipReturnFocusRef.current) {
                                            skipReturnFocusRef.current = false;
                                            return;
                                        }
                                        focusSwatch(lastSelectedKeyRef.current);
                                    }}
                                    locale={locale}
                                />
                            ) : null}
                        </Popover>
                        {readout && <SwatchReadout shown={readout} locale={locale} />}
                        {filamentMatch ? (
                            <FilamentMatchPanel
                                match={filamentMatch}
                                onApply={onApplyFilaments}
                                // The applied colors are recounted and the panel closes; keep
                                // focus in the card, as Recolor and Merge do.
                                onApplied={() => panelRef.current?.focus()}
                                onSavePalette={onSaveFilamentPalette}
                                onClose={(color) => {
                                    // Back to the opaque swatch of that color, if still listed.
                                    const swatch = ordered.find(
                                        (e) =>
                                            e.swatch.a === 255 &&
                                            e.swatch.hex.toLowerCase() === color
                                    );
                                    focusSwatch(swatch ? swatchKey(swatch.swatch) : null);
                                }}
                                locale={locale}
                            />
                        ) : null}
                        {children}
                    </div>
                )}
            </div>

            {/* Modal: color picker + Apply / Cancel */}
            {openSwatch && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={t('swatchesPanel.editSwatchColor')}
                    ref={dialogRef}
                    tabIndex={-1}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') closeModal();
                    }}
                    className="fixed inset-0 bg-background/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm outline-none"
                >
                    <Card className="phone-sheet w-full max-w-sm border border-border/50 shadow-xl">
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
                                    onChange={(c) => {
                                        setRgba(c);
                                        setPickerColor(formatRgbaHex(c.r, c.g, c.b, c.a));
                                    }}
                                />
                            </div>

                            <RecentColors
                                className="mx-auto w-[200px]"
                                onPick={(hex) => {
                                    const rgb = readRgb(hex.slice(1));
                                    const a = rgba.a || 1;
                                    setRgba({ ...rgb, a });
                                    setPickerColor(formatRgbaHex(rgb.r, rgb.g, rgb.b, a));
                                }}
                            />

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
                                            if (hex.length === 8 || hex.length === 6) {
                                                const rgb = readRgb(hex);
                                                setRgba((p) => ({
                                                    ...p,
                                                    ...rgb,
                                                    // A color without alpha keeps the transparency,
                                                    // unless nothing of it would show.
                                                    a:
                                                        hex.length === 8
                                                            ? parseInt(hex.slice(6, 8), 16) / 255
                                                            : p.a || 1,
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
                                    onClick={closeModal}
                                >
                                    {t('swatchesPanel.cancel')}
                                </Button>

                                <Button
                                    className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold transition-all duration-200 shadow-md hover:shadow-lg hover:scale-105 active:scale-95"
                                    onClick={() => {
                                        if (!openSwatch) return;
                                        let hex = pickerColor || '';
                                        if (!/^#?[0-9a-fA-F]{6,8}$/.test(hex)) {
                                            hex = formatRgbaHex(rgba.r, rgba.g, rgba.b, rgba.a);
                                        } else {
                                            hex = `#${hex.replace(/^#/, '').toLowerCase()}`;
                                            if (hex.length === 7) {
                                                hex += formatHexByte(rgba.a * 255);
                                            }
                                        }
                                        // Not started yet (another edit is being saved): stay open.
                                        if (onSwatchApply && !onSwatchApply(openSwatch, hex))
                                            return;
                                        if (hex.slice(7) !== '00') rememberColor(hex.slice(0, 7));
                                        // The recolored swatch is recounted away; keep focus in
                                        // the card (Cancel and Escape go back to the swatch).
                                        panelRef.current?.focus();
                                        setOpenSwatch(null);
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
