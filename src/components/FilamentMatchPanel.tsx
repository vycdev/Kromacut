import { useTranslation } from 'react-i18next';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type { FilamentMatch } from '@/types/workspace';
import type { FilamentMaterial } from '@/types';

interface Props {
    match: FilamentMatch;
    /** Bakes the chosen colors into the image; false when it can't start yet. */
    onApply?: (replacements: Record<string, string>) => boolean;
    /** Apply started: the panel closes once the image changes, so focus must move first. */
    onApplied?: () => void;
    /** Saves the chosen filament colors as a custom palette; false when it failed. */
    onSavePalette?: (name: string, colors: string[], names: string[]) => boolean;
    /** Suggestions closed with the close button or Escape: focus goes back to the swatch. */
    onClose: (color: string) => void;
    locale?: string;
}

/** Radix Select can't take an empty value. */
const ALL = '__all__';

const Chip: React.FC<{ color: string; className?: string }> = ({ color, className = '' }) => (
    <span
        className={`inline-block shrink-0 rounded-sm border border-border/70 ${className}`}
        style={{ background: color }}
        aria-hidden
    />
);

/**
 * The closest reference filaments for one image color, with brand and material filters, and the
 * filaments chosen so far on this image. The canvas previews the choices; Apply bakes them in as
 * one Undo step. Reference colors are approximate sRGB chart values, which the panel says.
 */
export const FilamentMatchPanel: React.FC<Props> = ({
    match,
    onApply,
    onApplied,
    onSavePalette,
    onClose,
    locale,
}) => {
    const { t } = useTranslation('workspace');
    const sectionRef = useRef<HTMLElement | null>(null);
    const pausedId = useId();
    const [paletteName, setPaletteName] = useState(() => t('filamentMatch.defaultPaletteName'));
    const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
    const { openColor, suggestions, choices, filters, enabled, focusRequest, takeFocusRequest } =
        match;

    // Closest filaments… moves focus to the suggestions, even for the color already open. The
    // panel reappearing on its own (after crop mode or the guide) leaves focus where it is.
    useEffect(() => {
        if (openColor && takeFocusRequest()) sectionRef.current?.focus();
    }, [openColor, focusRequest, takeFocusRequest]);
    // A new choice makes an earlier "saved" note out of date.
    useEffect(() => setFeedback(null), [choices]);

    if (!openColor && choices.length === 0) return null;

    const chosenId = openColor ? match.choiceFor(openColor)?.id : undefined;
    const formatDeltaE = (value: number) =>
        t('swatchesPanel.deltaE', {
            value: new Intl.NumberFormat(locale, {
                maximumFractionDigits: value < 10 ? 1 : 0,
            }).format(value),
        });
    const changed = Object.keys(match.replacements).length;

    return (
        <section
            ref={sectionRef}
            tabIndex={-1}
            className="space-y-3 rounded-lg border border-border/70 bg-muted/20 p-3 outline-none"
            aria-label={t('filamentMatch.title')}
            aria-description={t('filamentMatch.approximateNote')}
            data-testid="filament-match"
            onKeyDown={(e) => {
                // Escape closes the suggestions; in an open filter menu it closes only the menu.
                const inMenu =
                    e.target instanceof Element && !!e.target.closest('[role="listbox"]');
                if (e.key === 'Escape' && openColor && !inMenu && !e.defaultPrevented) {
                    e.stopPropagation();
                    match.close();
                    onClose(openColor);
                }
            }}
        >
            <div className="flex items-start gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1">
                    <span className="text-sm font-semibold">{t('filamentMatch.title')}</span>
                    <InfoTip
                        label={t('filamentMatch.title')}
                        guide="reducing-colors#closest-filaments"
                    >
                        {t('filamentMatch.approximateNote')}
                    </InfoTip>
                </div>
                {openColor ? (
                    <button
                        type="button"
                        aria-label={t('filamentMatch.closeSuggestions')}
                        onClick={() => {
                            match.close();
                            onClose(openColor);
                        }}
                        className="h-6 w-6 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                ) : null}
            </div>

            {openColor ? (
                <div className="space-y-2" data-testid="filament-suggestions-for">
                    <div className="flex items-center gap-2 text-xs">
                        <Chip color={openColor} className="h-4 w-4" />
                        <span className="font-mono">
                            {t('filamentMatch.forColor', { color: openColor })}
                        </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1 text-xs text-muted-foreground">
                            <span>{t('filamentMatch.brand')}</span>
                            <Select
                                value={filters.brand ?? ALL}
                                onValueChange={(value) =>
                                    match.setFilters({
                                        ...filters,
                                        brand: value === ALL ? null : value,
                                    })
                                }
                            >
                                <SelectTrigger
                                    className="h-8 text-xs"
                                    data-testid="filament-brand-filter"
                                    aria-label={t('filamentMatch.brand')}
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={ALL}>
                                        {t('filamentMatch.allBrands')}
                                    </SelectItem>
                                    {match.brands.map((brand) => (
                                        <SelectItem key={brand} value={brand}>
                                            {brand}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </label>
                        <label className="space-y-1 text-xs text-muted-foreground">
                            <span>{t('filamentMatch.material')}</span>
                            <Select
                                value={filters.material ?? ALL}
                                onValueChange={(value) =>
                                    match.setFilters({
                                        ...filters,
                                        material:
                                            value === ALL ? null : (value as FilamentMaterial),
                                    })
                                }
                            >
                                <SelectTrigger
                                    className="h-8 text-xs"
                                    data-testid="filament-material-filter"
                                    aria-label={t('filamentMatch.material')}
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={ALL}>
                                        {t('filamentMatch.allMaterials')}
                                    </SelectItem>
                                    {match.materials.map((material) => (
                                        <SelectItem key={material} value={material}>
                                            {material}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </label>
                    </div>
                    {suggestions.length === 0 ? (
                        <p
                            className="text-xs text-muted-foreground"
                            role="status"
                            data-testid="filament-match-empty"
                        >
                            {match.brands.length === 0
                                ? t('filamentMatch.noCatalog')
                                : t('filamentMatch.noMatches')}
                        </p>
                    ) : (
                        <ol
                            className="space-y-1"
                            aria-label={t('filamentMatch.suggestionsLabel')}
                            data-testid="filament-suggestions"
                        >
                            {suggestions.map(({ filament, deltaE }) => {
                                const chosen = filament.id === chosenId;
                                return (
                                    <li key={filament.id}>
                                        <button
                                            type="button"
                                            aria-pressed={chosen}
                                            disabled={!enabled}
                                            data-testid="filament-suggestion"
                                            data-filament-id={filament.id}
                                            data-color={filament.hex}
                                            onClick={() => match.toggle(openColor, filament.id)}
                                            className={`flex w-full items-center gap-2 rounded-md border px-2 py-1 text-left text-xs cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                                                chosen
                                                    ? 'border-primary bg-primary/10'
                                                    : 'border-border/70 hover:border-primary hover:bg-accent'
                                            }`}
                                        >
                                            <span
                                                aria-hidden
                                                className="h-7 w-10 shrink-0 rounded-md border border-border/70"
                                                style={{
                                                    background: `linear-gradient(to right, ${openColor} 50%, ${filament.hex} 50%)`,
                                                }}
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate font-medium">
                                                    {filament.name}
                                                </span>
                                                <span className="block truncate text-[11px] text-muted-foreground">
                                                    {`${filament.brand} ${filament.line}`}
                                                </span>
                                            </span>
                                            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                                                {formatDeltaE(deltaE)}
                                            </span>
                                            {chosen ? (
                                                <Check
                                                    className="h-3.5 w-3.5 shrink-0 text-primary"
                                                    aria-hidden
                                                />
                                            ) : null}
                                        </button>
                                    </li>
                                );
                            })}
                        </ol>
                    )}
                </div>
            ) : null}

            {choices.length > 0 ? (
                <div className="space-y-2 border-t border-border/60 pt-2">
                    <div className="text-xs font-semibold">{t('filamentMatch.chosen')}</div>
                    <ul className="space-y-1" data-testid="filament-choices">
                        {choices.map(({ from, filament }) => (
                            <li
                                key={from}
                                className="flex items-center gap-1.5 text-xs"
                                data-testid="filament-choice"
                                data-from={from}
                                data-filament-id={filament.id}
                            >
                                <Chip color={from} className="h-3.5 w-3.5" />
                                <span className="font-mono">{from}</span>
                                <span aria-hidden>→</span>
                                <Chip color={filament.hex} className="h-3.5 w-3.5" />
                                <span
                                    className="min-w-0 flex-1 truncate"
                                    title={`${filament.name} · ${filament.brand} ${filament.line}`}
                                >
                                    {`${filament.name} · ${filament.brand} ${filament.line}`}
                                </span>
                                <button
                                    type="button"
                                    disabled={!enabled}
                                    aria-label={t('filamentMatch.removeChoice', { color: from })}
                                    onClick={() => match.remove(from)}
                                    className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 cursor-pointer disabled:cursor-not-allowed"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            </li>
                        ))}
                    </ul>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            disabled={!enabled || match.previewPaused || changed === 0 || !onApply}
                            aria-describedby={match.previewPaused ? pausedId : undefined}
                            data-testid="filament-apply"
                            onClick={() => {
                                if (!onApply?.(match.replacements)) return;
                                setFeedback(null);
                                onApplied?.();
                            }}
                        >
                            {t('filamentMatch.apply')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!enabled}
                            onClick={match.clear}
                        >
                            {t('filamentMatch.clear')}
                        </Button>
                    </div>
                    {match.previewPaused && changed > 0 ? (
                        <p
                            id={pausedId}
                            className="text-xs text-muted-foreground"
                            data-testid="filament-preview-paused"
                        >
                            {t('filamentMatch.previewPaused')}
                        </p>
                    ) : null}
                    {onSavePalette ? (
                        <form
                            className="flex gap-2"
                            onSubmit={(e) => {
                                e.preventDefault();
                                const name = paletteName.trim();
                                if (!name) return;
                                const ok = onSavePalette(
                                    name,
                                    match.palette.colors,
                                    match.palette.names
                                );
                                setFeedback({
                                    ok,
                                    text: ok
                                        ? t('filamentMatch.savedPalette', { name })
                                        : t('filamentMatch.savePaletteFailed'),
                                });
                            }}
                        >
                            <Input
                                value={paletteName}
                                onChange={(e) => setPaletteName(e.target.value)}
                                aria-label={t('filamentMatch.paletteName')}
                                className="h-8 min-w-0 flex-1 text-xs"
                                data-testid="filament-palette-name"
                            />
                            <Button
                                type="submit"
                                size="sm"
                                variant="outline"
                                disabled={!paletteName.trim()}
                                data-testid="filament-save-palette"
                            >
                                <Save aria-hidden />
                                {t('filamentMatch.savePalette')}
                            </Button>
                        </form>
                    ) : null}
                    {feedback ? (
                        <p
                            role="status"
                            className={`text-xs ${feedback.ok ? 'text-muted-foreground' : 'text-destructive'}`}
                            data-testid="filament-palette-feedback"
                        >
                            {feedback.text}
                        </p>
                    ) : null}
                </div>
            ) : null}
        </section>
    );
};
