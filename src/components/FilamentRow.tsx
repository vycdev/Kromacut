import { useTranslation } from 'react-i18next';
import React, { useEffect, useRef, useState } from 'react';
import { NumberInput } from '@/components/ui/input';
import { Trash2, Wand2, ArrowRightLeft, ChevronDown, FlaskConical, Replace } from 'lucide-react';
import {
    MenuItem,
    MenuSeparator,
    focusMenuItem,
    handleMenuKeyDown,
} from '@/components/ui/menu-item';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { Filament } from '../types';
import { estimateHidingDistanceFromColor } from '../lib/colorUtils';
import { filamentDisplayName } from '../lib/filamentNames';
import { translateMessage } from '../lib/runtimeMessages';
import {
    activeFrontlitCalibration,
    channelHds,
    computeProfileConfidence,
    confidenceLabelMessage,
    getConfidenceColor,
} from '../lib/calibration';
import { clampHd, HD_MAX, HD_MIN, hdText } from '../lib/hdField';
import { ConvertFromTd } from './ConvertFromTd';

interface FilamentRowProps {
    filament: Filament;
    onUpdate: (id: string, updates: Partial<Omit<Filament, 'id'>>) => void;
    onRemove: (id: string) => void;
    onEditingChange: (id: string, editing: boolean) => void;
    /** Opens the calibration dialog with this filament selected. */
    onCalibrate: (id: string) => void;
    /** Opens the filament library, which owns the name and color, at this filament. */
    onOpenLibrary: (filament: Filament) => void;
    /** Compares the plan with an owned filament in this one's place. */
    onReplace: (filament: Filament) => void;
}

const FilamentRow = React.memo(function FilamentRow({
    filament,
    onUpdate,
    onRemove,
    onEditingChange,
    onCalibrate,
    onOpenLibrary,
    onReplace,
}: FilamentRowProps) {
    const { t } = useTranslation('printing');
    // Local state for the input value to allow free typing
    const [localTd, setLocalTd] = useState<string>(hdText(filament.td));
    const name = filamentDisplayName(filament);

    // Calculate confidence for this filament. A calibration only counts while
    // the swatch still matches the color it was measured for; editing the color
    // deactivates it (and channelHds falls back to color-derived HDs), so the
    // badge and the optical model stay consistent.
    const activeCalibration = activeFrontlitCalibration(filament);

    const confidence = computeProfileConfidence({
        calibration: activeCalibration,
        transmissionDistance: filament.td,
    });
    const confidenceLabel = translateMessage(confidenceLabelMessage(confidence));
    const confidenceColorClass = getConfidenceColor(confidence);
    const isCalibrated = !!activeCalibration;
    const statusLabel = isCalibrated ? confidenceLabel : t('filamentRow.estimate');

    // Per-channel hiding distances: measured (calibrated) or derived from color.
    const channels = channelHds(filament);
    const channelText = `R ${channels[0].toFixed(2)} / G ${channels[1].toFixed(2)} / B ${channels[2].toFixed(2)} mm`;

    // "Convert from TD" popover state (conventional backlit/lithophane value).
    const [convertOpen, setConvertOpen] = useState(false);
    // HD actions menu opened from the status chip.
    const [menuOpen, setMenuOpen] = useState(false);
    const chipRef = useRef<HTMLButtonElement>(null);
    const menuListRef = useRef<HTMLDivElement>(null);
    const pendingMenuActionRef = useRef<(() => void) | null>(null);
    // Which item gets focus when the menu opens: ArrowUp on the chip starts at the last.
    const focusLastOnOpenRef = useRef(false);
    // A click elsewhere closes the TD popover without pulling focus back to the chip.
    const convertInteractedOutsideRef = useRef(false);
    const [inputFocused, setInputFocused] = useState(false);
    // The status menu counts too: Remove lives there, so removing a row mid-edit ends the
    // edit by unmounting it rather than by a blur when the menu opens.
    const editing = inputFocused || convertOpen || menuOpen;

    // OS opens do not blur the active input. Hold them until drafts are committed.
    useEffect(() => {
        onEditingChange(filament.id, editing);
    }, [filament.id, editing, onEditingChange]);
    useEffect(() => () => onEditingChange(filament.id, false), [filament.id, onEditingChange]);
    // A menu action still waiting for the close animation must not outlive the row.
    useEffect(
        () => () => {
            pendingMenuActionRef.current = null;
        },
        []
    );

    // Sync local TD state if prop changes externally
    useEffect(() => {
        setLocalTd(hdText(filament.td));
    }, [filament.td]);

    const handleBlur = () => {
        const typed = parseFloat(localTd);
        const shown = hdText(filament.td);
        const val = clampHd(typed);
        // Leaving the field unchanged keeps the stored HD and its calibration. So does a number
        // out of range whose nearest allowed HD is the one there already.
        if (isNaN(typed) || typed === Number(shown) || val === Number(shown)) {
            setLocalTd(shown);
            return;
        }
        onUpdate(filament.id, { td: val, calibration: undefined });
        setLocalTd(val.toString());
    };

    const handleConvertFromTd = (hd: number) => {
        setLocalTd(hd.toString());
        onUpdate(filament.id, { td: hd, calibration: undefined });
        setConvertOpen(false);
    };

    // Closing the menu returns focus to the chip; follow-up surfaces open after
    // that so they keep focus.
    const runAfterMenuClose = (action: () => void) => {
        pendingMenuActionRef.current = action;
        setMenuOpen(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleBlur();
            (e.target as HTMLInputElement).blur();
        }
    };

    return (
        <div
            // The narrow-row rules below follow the row width, so tablet sidebars get them too.
            data-testid="filament-row"
            className="@container flex flex-wrap items-center gap-1.5 p-1.5 rounded-md border border-border/40 bg-card hover:border-border/80 transition-colors max-[400px]:gap-1"
            onFocusCapture={(event) => {
                // Portal inputs are protected by their popover's open state;
                // unmounting them does not reliably fire a blur event.
                const focused =
                    event.target instanceof HTMLInputElement &&
                    event.currentTarget.contains(event.target);
                if (focused) onEditingChange(filament.id, true);
                setInputFocused(focused);
            }}
            onBlurCapture={(event) => {
                setInputFocused(
                    event.relatedTarget instanceof HTMLInputElement &&
                        event.currentTarget.contains(event.relatedTarget)
                );
            }}
        >
            {/* Swatch and name belong to the library, so they open it. They share one button so the
                name keeps a usable width; in a narrow sidebar the HD controls wrap below instead
                of squeezing it. */}
            <button
                type="button"
                data-testid="filament-name"
                aria-label={t('filamentRow.editInLibrary', { name })}
                title={filament.color}
                onClick={() => onOpenLibrary(filament)}
                className="flex h-8 min-w-[6rem] flex-1 cursor-pointer items-center gap-2 rounded-md pr-1.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring @max-[21rem]:min-w-19 @max-[21rem]:gap-1.5"
            >
                <span
                    aria-hidden
                    className="h-7 w-7 shrink-0 rounded-full border-2 border-border shadow-sm"
                    style={{ backgroundColor: filament.color }}
                />
                <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
            </button>

            <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 @max-[21rem]:gap-1">
                {/* Hiding Distance Input */}
                <div
                    className="relative w-[4.25rem] flex-shrink-0"
                    title={t(
                        isCalibrated
                            ? 'filamentRow.measuredHidingDistance'
                            : 'filamentRow.estimatedHidingDistance',
                        { channels: channelText }
                    )}
                >
                    <NumberInput
                        min={HD_MIN}
                        max={HD_MAX}
                        step={0.01}
                        data-testid="filament-hd-input"
                        aria-label={t('filamentRow.hdInputLabel', {
                            name,
                        })}
                        value={localTd}
                        onChange={(e) => setLocalTd(e.target.value)}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        className="h-8 text-sm pl-2 pr-7 @max-[21rem]:pl-1.5"
                    />
                    <div className="absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                        HD
                    </div>
                </div>

                {/* HD status chip: opens the per-filament HD actions menu. The TD
                convert popover anchors to the same slot so it opens in place. */}
                <Popover
                    open={convertOpen}
                    onOpenChange={(open) => {
                        if (open) onEditingChange(filament.id, true);
                        setConvertOpen(open);
                    }}
                >
                    <PopoverAnchor asChild>
                        <div className="flex-shrink-0">
                            <Popover
                                open={menuOpen}
                                onOpenChange={(next) => {
                                    // Reopening during the close animation cancels it; drop
                                    // the follow-up so a later close cannot run it.
                                    if (next) pendingMenuActionRef.current = null;
                                    setMenuOpen(next);
                                }}
                            >
                                <PopoverTrigger asChild>
                                    <button
                                        ref={chipRef}
                                        type="button"
                                        data-testid="filament-status-chip"
                                        aria-haspopup="menu"
                                        aria-label={t('filamentRow.hdStatusMenu', {
                                            status: statusLabel,
                                        })}
                                        title={
                                            isCalibrated
                                                ? t('filamentRow.calibrationStatus', {
                                                      confidence: confidenceLabel,
                                                      percentage: (confidence * 100).toFixed(0),
                                                      channels: channelText,
                                                  })
                                                : t('filamentRow.uncalibratedStatus', {
                                                      channels: channelText,
                                                  })
                                        }
                                        onKeyDown={(event) => {
                                            if (
                                                event.key === 'ArrowDown' ||
                                                event.key === 'ArrowUp'
                                            ) {
                                                event.preventDefault();
                                                focusLastOnOpenRef.current =
                                                    event.key === 'ArrowUp';
                                                pendingMenuActionRef.current = null;
                                                setMenuOpen(true);
                                            }
                                        }}
                                        className={cn(
                                            'flex h-8 w-[5.5rem] items-center justify-center gap-1 rounded-md px-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer',
                                            isCalibrated
                                                ? `bg-muted/50 hover:bg-muted @max-[21rem]:w-auto @max-[21rem]:min-w-16 @max-[21rem]:gap-0.5 @max-[21rem]:px-0.5 ${confidenceColorClass}`
                                                : 'border border-dashed border-border text-foreground hover:border-muted-foreground/50 hover:bg-muted/40 @max-[21rem]:w-10.5'
                                        )}
                                    >
                                        {!isCalibrated && (
                                            <Wand2
                                                className="hidden size-4 @max-[21rem]:block"
                                                aria-hidden
                                            />
                                        )}
                                        <span
                                            className={cn(
                                                'min-w-0 truncate text-xs font-medium',
                                                !isCalibrated && '@max-[21rem]:hidden'
                                            )}
                                        >
                                            {statusLabel}
                                        </span>
                                        <ChevronDown
                                            className="w-3 h-3 flex-shrink-0 opacity-70"
                                            aria-hidden="true"
                                        />
                                    </button>
                                </PopoverTrigger>
                                <PopoverContent
                                    role="menu"
                                    aria-label={t('filamentRow.hdActions')}
                                    align="end"
                                    className="w-56 p-1"
                                    onOpenAutoFocus={(event) => {
                                        event.preventDefault();
                                        focusMenuItem(
                                            menuListRef.current,
                                            focusLastOnOpenRef.current ? -1 : 0
                                        );
                                        focusLastOnOpenRef.current = false;
                                    }}
                                    onCloseAutoFocus={(event) => {
                                        // Focus returns to the chip first; a follow-up
                                        // surface (TD input, calibration dialog) then
                                        // takes it from there.
                                        const action = pendingMenuActionRef.current;
                                        pendingMenuActionRef.current = null;
                                        // The row may have unmounted during the close animation.
                                        if (!action || !chipRef.current) return;
                                        event.preventDefault();
                                        chipRef.current?.focus();
                                        action();
                                    }}
                                    onKeyDown={(event) =>
                                        handleMenuKeyDown(event, menuListRef.current, () =>
                                            setMenuOpen(false)
                                        )
                                    }
                                >
                                    <div ref={menuListRef} className="flex flex-col">
                                        <MenuItem
                                            icon={<Replace />}
                                            onSelect={() =>
                                                runAfterMenuClose(() => onReplace(filament))
                                            }
                                        >
                                            {t('replaceFilament.menu')}
                                        </MenuItem>
                                        <MenuItem
                                            icon={<FlaskConical />}
                                            onSelect={() =>
                                                runAfterMenuClose(() => onCalibrate(filament.id))
                                            }
                                        >
                                            {t('filamentRow.calibrateThisFilament')}
                                        </MenuItem>
                                        <MenuItem
                                            icon={<Wand2 />}
                                            onSelect={() => {
                                                const estimated = estimateHidingDistanceFromColor(
                                                    filament.color
                                                );
                                                setLocalTd(hdText(estimated));
                                                onUpdate(filament.id, {
                                                    td: estimated,
                                                    calibration: undefined,
                                                });
                                                setMenuOpen(false);
                                            }}
                                        >
                                            {t('filamentRow.estimateHdFromColor')}
                                        </MenuItem>
                                        <MenuItem
                                            icon={<ArrowRightLeft />}
                                            onSelect={() =>
                                                runAfterMenuClose(() => {
                                                    onEditingChange(filament.id, true);
                                                    setConvertOpen(true);
                                                })
                                            }
                                        >
                                            {t('filamentRow.convertFromTdMenu')}
                                        </MenuItem>
                                        {/* Remove lives here, so the name field keeps the row's room. */}
                                        <MenuSeparator />
                                        <MenuItem
                                            icon={<Trash2 />}
                                            destructive
                                            title={t('filamentRow.removeFilament')}
                                            onSelect={() => {
                                                setMenuOpen(false);
                                                onRemove(filament.id);
                                            }}
                                        >
                                            {t('filamentRow.removeFilament')}
                                        </MenuItem>
                                    </div>
                                </PopoverContent>
                            </Popover>
                        </div>
                    </PopoverAnchor>
                    <PopoverContent
                        className="w-64 p-3"
                        align="end"
                        onOpenAutoFocus={() => {
                            convertInteractedOutsideRef.current = false;
                        }}
                        onInteractOutside={() => {
                            convertInteractedOutsideRef.current = true;
                        }}
                        onCloseAutoFocus={(event) => {
                            // This popover has no trigger of its own. Escape or Convert
                            // returns to the chip; a click elsewhere keeps its new focus.
                            event.preventDefault();
                            if (!convertInteractedOutsideRef.current) chipRef.current?.focus();
                        }}
                    >
                        <ConvertFromTd onConvert={handleConvertFromTd} />
                    </PopoverContent>
                </Popover>
            </div>
        </div>
    );
});

export default FilamentRow;
