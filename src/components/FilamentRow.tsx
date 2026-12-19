import { useTranslation } from 'react-i18next';
import React, { useEffect, useRef, useState } from 'react';
import { Input, NumberInput } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Trash2, Wand2, ArrowRightLeft, ChevronDown, FlaskConical } from 'lucide-react';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { Filament } from '../types';
import { estimateHidingDistanceFromColor } from '../lib/colorUtils';
import { colorEditUpdateForFilament } from '../lib/filamentUpdates';
import { translateMessage } from '../lib/runtimeMessages';
import {
    activeFrontlitCalibration,
    channelHds,
    computeProfileConfidence,
    confidenceLabelMessage,
    getConfidenceColor,
    FRONTLIT_TD_SCALE,
    MIN_HIDING_DISTANCE,
} from '../lib/calibration';

const HD_MIN = MIN_HIDING_DISTANCE;
const HD_MAX = 2;

/**
 * The HD as the field shows it, rounded to the field's 0.01 step. A measured or downloaded HD keeps
 * its full precision until someone types a different value.
 */
const hdText = (hd: number) => String(Math.round(hd * 100) / 100);

interface FilamentRowProps {
    filament: Filament;
    onUpdate: (id: string, updates: Partial<Omit<Filament, 'id'>>) => void;
    onRemove: (id: string) => void;
    onEditingChange: (id: string, editing: boolean) => void;
    /** Opens the calibration dialog with this filament selected. */
    onCalibrate: (id: string) => void;
}

function MenuItem({
    icon,
    onSelect,
    children,
    destructive = false,
    title,
}: {
    icon: React.ReactNode;
    onSelect: () => void;
    children: React.ReactNode;
    destructive?: boolean;
    title?: string;
}) {
    return (
        <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={onSelect}
            title={title}
            className={cn(
                'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none transition-colors cursor-pointer [&_svg]:h-4 [&_svg]:w-4 [&_svg]:flex-shrink-0',
                destructive
                    ? 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10 [&_svg]:text-destructive'
                    : 'text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground [&_svg]:text-muted-foreground'
            )}
        >
            {icon}
            <span className="min-w-0 flex-1">{children}</span>
        </button>
    );
}

const FilamentRow = React.memo(function FilamentRow({
    filament,
    onUpdate,
    onRemove,
    onEditingChange,
    onCalibrate,
}: FilamentRowProps) {
    const { t } = useTranslation('printing');
    // Local state for the input value to allow free typing
    const [localTd, setLocalTd] = useState<string>(hdText(filament.td));
    // Local state for color to allow smooth dragging without frequent parent updates
    const [localColor, setLocalColor] = useState<string>(filament.color);
    // Local state for name — auto-generates from color when no custom name is set
    const [localName, setLocalName] = useState<string>(
        filament.name ?? `Filament ${filament.color}`
    );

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
    const [convertDraft, setConvertDraft] = useState('');
    const [convertOpen, setConvertOpen] = useState(false);
    const [colorOpen, setColorOpen] = useState(false);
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
    const editing =
        inputFocused || colorOpen || convertOpen || menuOpen || localColor !== filament.color;

    // OS opens do not blur the active input. Hold them until drafts are committed,
    // including color changes still waiting for the debounced parent update.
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

    // Sync local color state if prop changes externally
    useEffect(() => {
        setLocalColor(filament.color);
    }, [filament.color]);

    // Sync local name state if prop changes externally
    useEffect(() => {
        setLocalName(filament.name ?? `Filament ${localColor}`);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filament.name]);

    // Auto-update name from color when no custom name is set
    useEffect(() => {
        if (!filament.name) {
            setLocalName(`Filament ${localColor}`);
        }
    }, [localColor, filament.name]);

    // Debounced update for color
    useEffect(() => {
        const timer = setTimeout(() => {
            if (localColor !== filament.color) {
                onUpdate(filament.id, colorEditUpdateForFilament(filament, localColor));
            }
        }, 200);
        return () => clearTimeout(timer);
    }, [localColor, filament, onUpdate]);

    const handleNameBlur = () => {
        const trimmed = localName.trim();
        // If the field is empty or still matches the auto-generated value, unset name to stay in auto mode
        const autoGenerated = `Filament ${localColor}`;
        const translatedDefault = t('filamentRow.defaultName', { color: localColor });
        onUpdate(filament.id, {
            name:
                !trimmed || trimmed === autoGenerated || trimmed === translatedDefault
                    ? undefined
                    : trimmed,
        });
    };

    const handleNameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            // A queued import may focus its confirmation as this edit commits.
            // Do not let the same Enter also activate that dialog's button.
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
        }
    };

    const handleBlur = () => {
        let val = parseFloat(localTd);
        const shown = hdText(filament.td);
        if (isNaN(val)) {
            setLocalTd(shown);
            return;
        }
        // Leaving the field unchanged keeps the stored HD and its calibration.
        if (val === Number(shown)) {
            setLocalTd(shown);
            return;
        }
        val = Math.min(HD_MAX, Math.max(HD_MIN, val));
        onUpdate(filament.id, { td: val, calibration: undefined });
        setLocalTd(val.toString());
    };

    const handleConvertFromTd = () => {
        const val = parseFloat(convertDraft);
        if (isNaN(val) || val <= 0) return;
        const hd = Math.min(
            HD_MAX,
            Math.max(HD_MIN, Math.round(val * FRONTLIT_TD_SCALE * 100) / 100)
        );
        setLocalTd(hd.toString());
        onUpdate(filament.id, { td: hd, calibration: undefined });
        setConvertDraft('');
        setConvertOpen(false);
    };

    const menuItems = () =>
        Array.from(
            menuListRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []
        );

    const focusMenuItem = (index: number) => {
        const items = menuItems();
        if (items.length === 0) return;
        items[(index + items.length) % items.length].focus();
    };

    const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        const items = menuItems();
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                focusMenuItem(current + 1);
                break;
            case 'ArrowUp':
                event.preventDefault();
                focusMenuItem(current < 0 ? items.length - 1 : current - 1);
                break;
            case 'Home':
                event.preventDefault();
                focusMenuItem(0);
                break;
            case 'End':
                event.preventDefault();
                focusMenuItem(items.length - 1);
                break;
            case 'Tab':
                event.preventDefault();
                setMenuOpen(false);
                break;
        }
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
            data-testid="filament-row"
            className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-md border border-border/40 bg-card hover:border-border/80 transition-colors max-[400px]:gap-1"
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
            {/* Swatch and name share one group so the name keeps a usable width;
                in a narrow sidebar the HD controls wrap below instead of
                squeezing it. */}
            <div className="flex min-w-[6rem] flex-1 items-center gap-1.5 max-[400px]:min-w-19 max-[400px]:gap-1">
                {/* Color Picker Popover */}
                <Popover
                    open={colorOpen}
                    onOpenChange={(open) => {
                        if (open) onEditingChange(filament.id, true);
                        setColorOpen(open);
                    }}
                >
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            className="w-7 h-7 rounded-full border-2 border-border shadow-sm flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-transform hover:scale-105 cursor-pointer"
                            style={{ backgroundColor: localColor }}
                            title={t('filamentRow.changeFilamentColor')}
                        />
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-3" align="start">
                        <HexColorPickerBody
                            title={t('filamentRow.pickColor')}
                            color={localColor}
                            onPickerChange={setLocalColor}
                            onHexChange={setLocalColor}
                            hexLabel={t('filamentRow.hex')}
                        />
                    </PopoverContent>
                </Popover>

                {/* Name Input */}
                <Input
                    type="text"
                    value={
                        !filament.name && localName === `Filament ${localColor}`
                            ? t('filamentRow.defaultName', { color: localColor })
                            : localName
                    }
                    onChange={(e) => setLocalName(e.target.value)}
                    onBlur={handleNameBlur}
                    onKeyDown={handleNameKeyDown}
                    placeholder={t('filamentRow.name')}
                    className="h-8 text-sm flex-1 min-w-0 text-ellipsis max-[400px]:px-1.5"
                />
            </div>

            <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 max-[400px]:gap-1">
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
                            name: filament.name?.trim() || filament.color,
                        })}
                        value={localTd}
                        onChange={(e) => setLocalTd(e.target.value)}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        className="h-8 text-sm pl-2 pr-7 max-[400px]:pl-1.5"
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
                                            'flex h-8 w-[5rem] items-center justify-center gap-1 rounded-md px-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer',
                                            isCalibrated
                                                ? `bg-muted/50 hover:bg-muted max-[400px]:w-auto max-[400px]:min-w-16 max-[400px]:gap-0.5 max-[400px]:px-0.5 ${confidenceColorClass}`
                                                : 'border border-dashed border-border/60 text-muted-foreground/70 hover:border-border hover:text-muted-foreground max-[400px]:w-10.5 max-[400px]:border-border max-[400px]:text-muted-foreground'
                                        )}
                                    >
                                        {!isCalibrated && (
                                            <Wand2
                                                className="hidden size-4 max-[400px]:block"
                                                aria-hidden
                                            />
                                        )}
                                        <span
                                            className={cn(
                                                'min-w-0 truncate text-[10px] font-medium',
                                                !isCalibrated && 'max-[400px]:hidden'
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
                                        focusMenuItem(focusLastOnOpenRef.current ? -1 : 0);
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
                                    onKeyDown={handleMenuKeyDown}
                                >
                                    <div ref={menuListRef} className="flex flex-col">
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
                                                const estimated =
                                                    estimateHidingDistanceFromColor(localColor);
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
                                        <div
                                            role="separator"
                                            className="-mx-1 my-1 h-px bg-border"
                                        />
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
                        <div className="space-y-2">
                            <h4 className="text-sm font-medium">
                                {t('filamentRow.convertFromTD')}
                            </h4>
                            <p className="text-[11px] text-muted-foreground">
                                {t(
                                    'filamentRow.enterAConventionalTransmissionDistanceSpoolSheetOrLithophane'
                                )}
                            </p>
                            <div className="flex gap-2">
                                <NumberInput
                                    min={0.1}
                                    max={20}
                                    step={0.1}
                                    value={convertDraft}
                                    onChange={(e) => setConvertDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            handleConvertFromTd();
                                        }
                                    }}
                                    placeholder={t('filamentRow.eG40')}
                                    aria-label={t('filamentRow.convertFromTD')}
                                    className="h-8 text-sm"
                                />
                                <Button size="sm" className="h-8" onClick={handleConvertFromTd}>
                                    {t('filamentRow.convert')}
                                </Button>
                            </div>
                        </div>
                    </PopoverContent>
                </Popover>
            </div>
        </div>
    );
});

export default FilamentRow;
