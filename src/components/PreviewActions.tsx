import { useTranslation } from 'react-i18next';
import React from 'react';
import { flushSync } from 'react-dom';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/ui/info-tip';
import { NumberInput } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { MenuSeparator } from '@/components/ui/menu-item';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SEGMENT_GROUP, segmentClass } from '@/components/ui/segmented';
import { cn } from '@/lib/utils';
import { TOOL_KEYS } from '../hooks/useCanvasShortcuts';
import { ariaCommandKey, ariaRedoKeys } from '../lib/shortcutKeys';
import { BRUSH_SIZE, FILL_TOLERANCE, MARK_SIZE, TEXT_SIZE } from '../lib/touchup';
import type { TextStyle } from '../lib/textFonts';
import { RELIEF_SCALES, type ReliefScale } from '../lib/reliefScale';
import type { CropShape } from '../lib/cropBox';
import type { CanvasBackground } from '../lib/canvasBackground';
import type { HistoryRow } from '../lib/historyTimeline';
import type { ImageTurn } from '../lib/turnImage';
import type { PictureOptions } from '../lib/pictureOptions';
import { CropToolOptions } from './CropToolOptions';
import { TurnImageMenu } from './TurnImageMenu';
import { HistoryMenu } from './HistoryMenu';
import { TextStyleOptions } from './TextStyleOptions';
import { ToolColorChips } from './ToolColorChips';
import { PictureMenu } from './PictureMenu';
import type { PreviewColorMode, PreviewRenderMode, ShapeEdgeTool, TouchUpTool } from '@/types';
import {
    ChevronDown,
    Ellipsis,
    RotateCcw,
    RotateCw,
    Crop,
    Loader,
    Download,
    ExternalLink,
    SlidersHorizontal,
    Grid2x2,
    Grid3x3,
    Highlighter,
    Image as ImageIcon,
    Trash2,
    FileBox,
    FileType,
    Box,
    ChartArea,
    Check,
    Copy,
    createLucideIcon,
    Eye,
    Blend,
    Layers,
    Brush,
    Eraser,
    PaintBucket,
    Palette,
    Pipette,
    Ruler,
    SquareRoundCorner,
    SquareSquare,
    Type,
} from 'lucide-react';

interface PreviewActionsProps {
    mode: '2d' | '3d';
    canUndo: boolean;
    canRedo: boolean;
    isCropMode: boolean;
    imageAvailable: boolean;
    /** False when 2D has no image: the start screen offers loading one, so image tools hide. */
    hasImage?: boolean;
    hasValidCropSelection?: boolean;
    exportingSTL: boolean;
    exportProgress: number; // 0..1
    onUndo: () => void;
    onRedo: () => void;
    /** Names of the steps Undo and Redo change, for their tooltips; absent when unknown. */
    undoName?: string;
    redoName?: string;
    /** The 2D history list, and going to one of its steps. */
    historyRows?: () => HistoryRow[];
    onHistoryJump?: (offset: number) => void;
    onEnterCrop: () => void;
    onSaveCrop: () => Promise<void>;
    onCancelCrop: () => void;
    cropShape?: CropShape;
    onCropShapeChange?: (shape: CropShape) => void;
    /** Rotates or mirrors the 2D image. */
    onTurnImage?: (turn: ImageTurn) => void;
    /** Fits the crop box to the visible pixels; absent without transparent edges. */
    onTrimCrop?: () => void;
    canvasBackground?: CanvasBackground;
    onCanvasBackgroundChange: (background: CanvasBackground) => void;
    /** The histogram shows over the 2D canvas. */
    showHistogram?: boolean;
    onToggleHistogram?: () => void;
    onPickFile: () => void;
    /** Image imports are refused while quantize or dedither is running. */
    pickFileDisabled?: boolean;
    onClear: () => void;
    onExportImage: () => Promise<void>;
    /** Resolves to true once the image is on the clipboard. */
    onCopyImage: () => Promise<boolean>;
    onExportStl: () => Promise<void>;
    onExport3MF: () => Promise<void>;
    /** Desktop only: export a 3MF and open it in the chosen slicer, asking first if none is saved. */
    onOpenInSlicer?: () => Promise<void>;
    /** Name of the saved slicer that Open in Slicer uses without asking. */
    savedSlicerName?: string;
    /** Desktop only, once a slicer is saved: change or forget it. */
    onChooseSlicer?: () => void;
    /** Receives the download menu button, so the slicer chooser can return focus to it. */
    downloadMenuButtonRef?: React.Ref<HTMLButtonElement>;
    /** The 2D Choose file button, which takes focus after Try a sample. */
    /** Focuses Choose file, or the menu it is in. */
    pickFileButtonRef?: React.Ref<Pick<HTMLButtonElement, 'focus'>>;
    /** Saves the 3D view as a PNG, without the controls. */
    onSavePicture?: (options: PictureOptions) => Promise<void>;
    /** There is no finished model to take a picture of. */
    pictureDisabled?: boolean;
    /** Results cover the model, so its view buttons are left out. */
    resultsShown?: boolean;
    /** The built model is a Flat Paint slab or a multi-head build, so STL can't represent it. */
    stlUnavailable?: boolean;
    /** No valid model exists for the selected 3D mode/settings, or a build is running. */
    modelExportDisabled?: boolean;
    /** Covered by a build overlay: keep keyboard and screen-reader users out as well. */
    inert?: boolean;
    /** 'overlay' floats over the preview; 'inline' sits in a header row and wraps with it. */
    placement?: 'overlay' | 'inline';
    isOrtho?: boolean;
    onToggleCamera?: () => void;
    previewRenderMode?: PreviewRenderMode;
    onPreviewRenderModeChange?: (mode: PreviewRenderMode) => void;
    /** How many times as tall the 3D preview shows the print. */
    reliefScale?: ReliefScale;
    onReliefScaleChange?: (scale: ReliefScale) => void;
    /** The currently built model is an auto-paint result (has physical filament colors to show) */
    autoPaintEnabled?: boolean;
    previewColorMode?: PreviewColorMode;
    onPreviewColorModeChange?: (mode: PreviewColorMode) => void;
    /** 2D touch-up tools shown alongside crop while in 2D mode */
    touchUpTool?: TouchUpTool | null;
    onTouchUpToolChange?: (tool: TouchUpTool | null) => void;
    touchUpColor?: string;
    onTouchUpColorChange?: (hex: string) => void;
    touchUpBrushSize?: number;
    onTouchUpBrushSizeChange?: (size: number) => void;
    touchUpFillTolerance?: number;
    onTouchUpFillToleranceChange?: (tolerance: number) => void;
    touchUpTextSize?: number;
    onTouchUpTextSizeChange?: (size: number) => void;
    touchUpTextStyle?: TextStyle;
    onTouchUpTextStyleChange?: (style: TextStyle) => void;
    /** The mark tool's size, and whether it adds or removes marks. */
    markSize?: number;
    onMarkSizeChange?: (size: number) => void;
    markErase?: boolean;
    onMarkEraseChange?: (erase: boolean) => void;
    /** Something is marked, so Clear has work to do. */
    hasMarks?: boolean;
    onClearMarks?: () => void;
    /** Current image palette for palette-aware color selection */
    paletteColors?: string[];
    /** The image's opaque colors, most used first. */
    mostUsedColors?: string[];
    /** 2D shape-edge tool shown after crop; one at a time, like the touch-up tools. */
    shapeEdgeTool?: ShapeEdgeTool | null;
    onShapeEdgeToolChange?: (tool: ShapeEdgeTool | null) => void;
    /** The open tool's options sit below the image on phones and below the toolbar elsewhere. */
    shapeEdgeOptions?: React.ReactNode;
}

// Plain icon buttons in one bar: only an active tool is filled blue, and Remove image is
// a red icon rather than a red button.
const TOOL_BTN =
    'h-8 w-8 shrink-0 bg-transparent text-foreground shadow-none hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed';
const TOOL_BTN_ACTIVE = `${TOOL_BTN} bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground`;
const TOOL_BTN_DESTRUCTIVE = `${TOOL_BTN} text-destructive hover:bg-destructive/10 hover:text-destructive`;
/** The histogram shows; not blue, as it is a view setting, not a tool. */
const TOOL_BTN_ON = `${TOOL_BTN} bg-muted`;
/** Tool buttons that open a view menu name the current choice where the pane has room. */
const TOOL_MENU_BTN = `${TOOL_BTN} w-auto gap-1.5 px-2 text-[13px]`;

/** A floor grid seen in perspective; the flat `Grid2x2` stands for the orthographic camera. */
const PerspectiveGrid = createLucideIcon('perspective-grid', [
    ['path', { d: 'M7.5 5h9L22 19H2z', key: 'outline' }],
    ['path', { d: 'M12 5v14', key: 'middle' }],
    ['path', { d: 'M5.2 11h13.6', key: 'across' }],
]);

const MENU_ITEM_CLS = 'justify-start gap-2 h-9 px-2 font-normal';

/** A one-color background, or a struck-through square for none. */
const ColorIcon = ({ color }: { color?: string }) => (
    <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden>
        <rect
            x=".7"
            y=".7"
            width="14.6"
            height="14.6"
            rx="2.5"
            fill={color ?? 'none'}
            stroke="currentColor"
            strokeWidth="1.4"
        />
        {!color && <path d="M2 14 14 2" stroke="currentColor" strokeWidth="1.4" />}
    </svg>
);

/** The pattern behind transparent pixels, drawn like it looks. */
const CheckerIcon = () => (
    <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden>
        <rect
            x=".7"
            y=".7"
            width="14.6"
            height="14.6"
            rx="2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
        />
        <path
            d="M2.5 1H8v7H1V2.500A1.500 1.500 0 0 1 2.500 1zM8 8h7v5.500A1.500 1.500 0 0 1 13.500 15H8z"
            fill="currentColor"
        />
    </svg>
);

type ToolbarGroup = Array<[key: string, node: React.ReactNode]>;

/** A toolbar button as a menu row: its accessible name becomes the words beside its icon. */
const MORE_ROWS_CLS =
    '[&_button]:h-9 [&_button]:w-full [&_button]:justify-start [&_button]:gap-2 [&_button]:px-2 [&_button]:text-sm [&_button]:font-normal [&_button]:after:content-[attr(aria-label)]';

/** The tools in one bar. Those that don't fit are in the More menu at its end. */
function PreviewToolbar({
    fullWidth,
    aboveCanvas,
    groups,
    moreRef,
}: {
    fullWidth: boolean;
    aboveCanvas: boolean;
    groups: ToolbarGroup[];
    moreRef: React.Ref<HTMLButtonElement>;
}) {
    const { t } = useTranslation('workspace');
    const barRef = React.useRef<HTMLDivElement>(null);
    const [open, setOpen] = React.useState(false);
    // How many tools the bar has room for; null while all of them are laid out to be measured.
    const [room, setRoom] = React.useState<number | null>(null);
    const tools = groups.flatMap((group, groupIndex) =>
        group.flatMap(([key, node]) =>
            React.Children.toArray(node).map((tool, index) => ({
                key: `${key}-${index}`,
                group: groupIndex,
                tool,
            }))
        )
    );
    const shownKeys = tools.map(({ key }) => key).join();

    React.useLayoutEffect(() => {
        // The bar shrinks to its tools, so the room for more is its container's.
        const container = barRef.current!.parentElement!.parentElement!;
        let width = container.clientWidth;
        const observer = new ResizeObserver(() => {
            if (container.clientWidth === width) return;
            width = container.clientWidth;
            setRoom(null);
        });
        observer.observe(container);
        return () => observer.disconnect();
    }, []);
    React.useLayoutEffect(() => setRoom(null), [shownKeys]);
    React.useLayoutEffect(() => {
        if (room !== null) return;
        const bar = barRef.current!;
        const buttons = [...bar.querySelectorAll<HTMLElement>('[data-tool]')];
        const more = bar.querySelector<HTMLElement>('[data-more]')!;
        const limit = bar.clientWidth - parseFloat(getComputedStyle(bar).paddingRight);
        const right = (element: HTMLElement) => element.offsetLeft + element.offsetWidth;
        const fits = (reserved: number) => {
            const first = buttons.findIndex((button) => right(button) > limit - reserved);
            return first < 0 ? buttons.length : first;
        };
        const all = fits(0);
        const next = all === buttons.length ? all : fits(more.offsetWidth + 2);
        // Focus follows a tool into the menu.
        if (buttons.slice(next).some((tool) => tool.contains(document.activeElement))) more.focus();
        setRoom(next);
    }, [room, shownKeys]);

    const separator = (
        <span
            aria-hidden
            className={cn('mx-1 h-5 w-px shrink-0 bg-border', !fullWidth && '@max-[26rem]:mx-0.5')}
        />
    );
    const shown = tools.slice(0, room ?? undefined);
    const hidden = room === null ? tools : tools.slice(room);
    const active = hidden.some(
        ({ tool }) =>
            React.isValidElement<{ className?: string }>(tool) &&
            tool.props.className === TOOL_BTN_ACTIVE
    );
    return (
        <div
            ref={barRef}
            data-testid="preview-toolbar"
            className={cn(
                'relative flex min-w-0 max-w-full items-center gap-0.5 overflow-hidden rounded-lg border border-border bg-card/95 p-1 shadow-md backdrop-blur-sm',
                fullWidth
                    ? 'max-sm:w-full max-sm:rounded-none max-sm:border-x-0 max-sm:border-t-0 max-sm:px-3 max-sm:py-2 max-sm:shadow-none'
                    : // In the 3D header row, so every tool fits beside the view switch.
                      '@max-[26rem]:gap-px max-[350px]:[&_button]:w-7 max-[350px]:[&_button]:px-1.5',
                aboveCanvas && 'max-sm:absolute max-sm:top-0 max-sm:z-40',
                // As wide as the canvas allows, with More at its end.
                hidden.length > 0 && 'w-screen'
            )}
        >
            {shown.map(({ key, group, tool }, index) => (
                <React.Fragment key={key}>
                    {index > 0 && group !== shown[index - 1].group && separator}
                    <span data-tool className="flex shrink-0 gap-[inherit]">
                        {tool}
                    </span>
                </React.Fragment>
            ))}
            {hidden.length > 0 && (
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                        <Button
                            ref={moreRef}
                            data-more
                            size="icon"
                            title={t('previewActions.moreTools')}
                            aria-label={t('previewActions.moreTools')}
                            data-testid="more-tools"
                            className={cn(
                                active ? TOOL_BTN_ACTIVE : TOOL_BTN,
                                'ml-auto',
                                room === null && 'opacity-0'
                            )}
                        >
                            <Ellipsis className="w-4 h-4" />
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent
                        align="end"
                        collisionPadding={8}
                        className={cn(
                            'flex max-h-[var(--radix-popover-content-available-height)] w-auto min-w-48 flex-col gap-0.5 overflow-y-auto p-1',
                            MORE_ROWS_CLS
                        )}
                        onClick={(event) => {
                            const button = (event.target as Element).closest('button');
                            if (button && !button.hasAttribute('aria-haspopup')) setOpen(false);
                        }}
                    >
                        {hidden.map(({ key, group, tool }, index) => (
                            <React.Fragment key={key}>
                                {index > 0 && group !== hidden[index - 1].group && (
                                    <MenuSeparator />
                                )}
                                {/* The tip would only repeat the words. */}
                                {React.isValidElement<{ title?: string }>(tool) &&
                                tool.type === Button
                                    ? React.cloneElement(tool, { title: undefined })
                                    : tool}
                            </React.Fragment>
                        ))}
                    </PopoverContent>
                </Popover>
            )}
        </div>
    );
}

function renderToolButtons<T extends string>(
    options: ReadonlyArray<{ value: T; label: string; icon: React.ReactNode; shortcut?: string }>,
    activeValue: T | null,
    testIdPrefix: string,
    disabled: boolean,
    onChange?: (value: T | null) => void
) {
    return options.map(({ value, label, icon, shortcut }) => {
        const active = activeValue === value;
        return (
            <Button
                key={value}
                size="icon"
                title={label}
                aria-label={label}
                aria-keyshortcuts={shortcut}
                aria-pressed={active}
                data-testid={`${testIdPrefix}-${value}`}
                disabled={disabled}
                onClick={() => onChange?.(active ? null : value)}
                className={active ? TOOL_BTN_ACTIVE : TOOL_BTN}
            >
                {icon}
            </Button>
        );
    });
}

/** Written the same in every language. */
const PIXEL_UNIT = 'px';
interface ViewMenuOption<T extends string> {
    value: T;
    label: string;
    icon: React.ReactNode;
}

/** A toolbar button that shows the current view choice and opens the list of choices. */
function ViewMenu<T extends string>({
    options,
    value,
    onChange,
    label,
    title,
    ariaLabel,
    testId,
    wordsClass,
    footer,
}: {
    options: ReadonlyArray<ViewMenuOption<T>>;
    value: T;
    onChange: (value: T) => void;
    label: string;
    title: string;
    ariaLabel: string;
    testId: string;
    /** Hides the words on panes too narrow for them. */
    wordsClass: string;
    /** More settings of the view, below the choices. */
    footer?: React.ReactNode;
}) {
    const [open, setOpen] = React.useState(false);
    const current = options.find((option) => option.value === value) ?? options[0];
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    title={title}
                    aria-label={ariaLabel}
                    data-testid={`${testId}-trigger`}
                    className={TOOL_MENU_BTN}
                >
                    {current.icon}
                    <span className={cn('flex items-center gap-1', wordsClass)}>
                        {current.label}
                        <ChevronDown className="!size-3.5 opacity-70" aria-hidden />
                    </span>
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto min-w-44 p-1.5">
                <div role="radiogroup" aria-label={label} className="grid gap-1">
                    {options.map((option) => {
                        const selected = option.value === value;
                        return (
                            <label
                                key={option.value}
                                onClick={() => {
                                    if (selected) setOpen(false);
                                }}
                                className={`flex h-9 cursor-pointer items-center gap-2 rounded-sm px-2 text-sm transition-colors focus-within:ring-1 focus-within:ring-ring ${
                                    selected
                                        ? 'bg-primary/10 text-primary'
                                        : 'text-foreground hover:bg-accent'
                                }`}
                            >
                                <input
                                    type="radio"
                                    name={testId}
                                    value={option.value}
                                    checked={selected}
                                    onChange={() => {
                                        onChange(option.value);
                                        setOpen(false);
                                    }}
                                    className="sr-only"
                                    data-testid={`${testId}-${option.value}`}
                                />
                                {option.icon}
                                <span className="flex-1">{option.label}</span>
                                {selected && <Check className="w-4 h-4" aria-hidden />}
                            </label>
                        );
                    })}
                </div>
                {footer}
            </PopoverContent>
        </Popover>
    );
}

/** Older browsers can only download. */
const canCopyImages = () =>
    typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';

/** Downloads the 2D image, or puts it on the clipboard. */
function DownloadImageMenu({
    disabled,
    onDownload,
    onCopy,
}: {
    disabled: boolean;
    onDownload: () => Promise<void>;
    onCopy: () => Promise<boolean>;
}) {
    const { t } = useTranslation('workspace');
    const [open, setOpen] = React.useState(false);
    const [copied, setCopied] = React.useState(false);
    React.useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 2000);
        return () => window.clearTimeout(timer);
    }, [copied]);
    const canCopy = canCopyImages();
    const trigger = (
        <Button
            size="icon"
            title={copied ? t('previewActions.imageCopied') : t('previewActions.downloadImage')}
            aria-label={t('previewActions.downloadImage')}
            disabled={disabled}
            onClick={canCopy ? undefined : () => void onDownload()}
            className={TOOL_BTN}
        >
            {copied ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
        </Button>
    );
    if (!canCopy) return trigger;
    const items = [
        {
            id: 'download-png',
            icon: <Download className="w-4 h-4 text-muted-foreground" />,
            label: t('previewActions.downloadPng'),
            run: () => void onDownload(),
        },
        {
            id: 'copy-image',
            icon: <Copy className="w-4 h-4 text-muted-foreground" />,
            label: t('previewActions.copyImage'),
            run: () => void onCopy().then(setCopied),
        },
    ];
    return (
        <>
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>{trigger}</PopoverTrigger>
                <PopoverContent align="end" className="w-auto min-w-48 p-1 flex flex-col gap-1">
                    {items.map((item) => (
                        <Button
                            key={item.id}
                            variant="ghost"
                            onClick={() => {
                                setOpen(false);
                                item.run();
                            }}
                            data-testid={item.id}
                            className={MENU_ITEM_CLS}
                        >
                            {item.icon}
                            <span>{item.label}</span>
                        </Button>
                    ))}
                </PopoverContent>
            </Popover>
            <span role="status" className="sr-only">
                {copied && t('previewActions.imageCopied')}
            </span>
        </>
    );
}

/** Shows the print taller than it is, to see a low relief. */
function ReliefScaleControl({
    value,
    onChange,
}: {
    value: ReliefScale;
    onChange: (value: ReliefScale) => void;
}) {
    const { t } = useTranslation('workspace');
    const labelId = React.useId();
    return (
        <div className="mt-1.5 flex items-center gap-1 border-t border-border pt-1.5 pl-2">
            <span id={labelId} className="text-sm">
                {t('previewActions.reliefHeight')}
            </span>
            <InfoTip label={t('previewActions.reliefHeightTip')} guide="3d-mode#preview-controls">
                {t('previewActions.reliefHeightTip')}
            </InfoTip>
            <div
                role="group"
                aria-labelledby={labelId}
                className={cn(SEGMENT_GROUP, 'ml-auto flex h-9 gap-0.5')}
            >
                {RELIEF_SCALES.map((scale) => (
                    <button
                        key={scale}
                        type="button"
                        aria-pressed={value === scale}
                        onClick={() => onChange(scale)}
                        data-testid={`relief-scale-${scale}`}
                        className={segmentClass(
                            value === scale,
                            'cursor-pointer px-2.5 text-xs tabular-nums focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
                        )}
                    >
                        {`${scale}×`}
                    </button>
                ))}
            </div>
        </div>
    );
}

function PixelSizeSlider({
    value,
    min,
    max,
    ariaLabel,
    unit = PIXEL_UNIT,
    onChange,
}: {
    value: number;
    min: number;
    max: number;
    ariaLabel: string;
    /** Empty for a plain number. */
    unit?: string;
    onChange: (value: number) => void;
}) {
    return (
        <>
            <Slider
                value={[value]}
                min={min}
                max={max}
                step={1}
                onValueChange={([v]) => onChange(v)}
                aria-label={ariaLabel}
                className="w-28 min-w-10 grow cursor-pointer @max-[17rem]:min-w-8"
            />
            <div className="relative shrink-0">
                <NumberInput
                    value={value}
                    min={min}
                    max={max}
                    step={1}
                    onChange={(event) => {
                        const typed = Math.round(Number(event.target.value));
                        // Below the minimum it is still being typed: 1 on the way to 12.
                        if (typed >= min) onChange(Math.min(max, typed));
                    }}
                    onBlur={(event) => {
                        const typed = Math.round(Number(event.target.value));
                        if (typed >= 1 && typed < min) onChange(min);
                    }}
                    aria-label={unit ? `${ariaLabel} (${unit})` : ariaLabel}
                    className={cn(
                        'h-8 pl-2 text-sm tabular-nums',
                        unit ? 'w-16 pr-7' : 'w-12 pr-2'
                    )}
                    data-testid="touchup-size"
                />
                <span
                    aria-hidden
                    className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground"
                >
                    {unit}
                </span>
            </div>
        </>
    );
}

export const PreviewActions: React.FC<PreviewActionsProps> = ({
    mode,
    canUndo,
    canRedo,
    isCropMode,
    imageAvailable,
    hasImage = true,
    hasValidCropSelection = false,
    exportingSTL,
    exportProgress,
    onUndo,
    onRedo,
    undoName,
    redoName,
    historyRows,
    onHistoryJump,
    onEnterCrop,
    onSaveCrop,
    onCancelCrop,
    cropShape = 'free',
    onCropShapeChange,
    onTurnImage,
    onTrimCrop,
    canvasBackground = 'plain',
    onCanvasBackgroundChange,
    showHistogram = false,
    onToggleHistogram,
    onPickFile,
    pickFileDisabled = false,
    onClear,
    onExportImage,
    onCopyImage,
    onExportStl,
    onExport3MF,
    onOpenInSlicer,
    savedSlicerName,
    onChooseSlicer,
    downloadMenuButtonRef,
    pickFileButtonRef,
    onSavePicture,
    pictureDisabled = false,
    resultsShown = false,
    stlUnavailable = false,
    modelExportDisabled = false,
    inert = false,
    placement = 'overlay',
    isOrtho = false,
    onToggleCamera,
    previewRenderMode = 'shaded',
    onPreviewRenderModeChange,
    reliefScale = 1,
    onReliefScaleChange,
    autoPaintEnabled = false,
    previewColorMode = 'simulated',
    onPreviewColorModeChange,
    touchUpTool = null,
    onTouchUpToolChange,
    touchUpColor = '#000000',
    onTouchUpColorChange,
    touchUpBrushSize = 4,
    onTouchUpBrushSizeChange,
    touchUpFillTolerance = 0,
    onTouchUpFillToleranceChange,
    touchUpTextSize = 24,
    onTouchUpTextSizeChange,
    touchUpTextStyle,
    onTouchUpTextStyleChange,
    markSize = MARK_SIZE.default,
    onMarkSizeChange,
    markErase = false,
    onMarkEraseChange,
    hasMarks = false,
    onClearMarks,
    paletteColors = [],
    mostUsedColors = [],
    shapeEdgeTool = null,
    onShapeEdgeToolChange,
    shapeEdgeOptions,
}) => {
    const { t } = useTranslation('workspace');
    // Local color while the picker popover is open: react-colorful fires
    // onChange continuously during drags, and pushing every sample into app
    // state re-renders the whole app. The chosen color is committed on close.
    const [colorPopoverOpen, setColorPopoverOpen] = React.useState(false);
    const colorPopoverRef = React.useRef<HTMLDivElement>(null);
    const [draftColor, setDraftColor] = React.useState(touchUpColor);
    const shownTouchUpColor = colorPopoverOpen ? draftColor : touchUpColor;
    // A press on the image closes the popover and paints at once, so it needs the color first.
    React.useEffect(() => {
        if (!colorPopoverOpen || draftColor === touchUpColor) return;
        const onPress = (event: PointerEvent) => {
            if (colorPopoverRef.current?.contains(event.target as Node)) return;
            flushSync(() => onTouchUpColorChange?.(draftColor));
        };
        document.addEventListener('pointerdown', onPress, true);
        return () => document.removeEventListener('pointerdown', onPress, true);
    }, [colorPopoverOpen, draftColor, touchUpColor, onTouchUpColorChange]);
    const previewModeOptions: Array<ViewMenuOption<PreviewRenderMode>> = [
        {
            value: 'color-accurate',
            label: t('previewActions.colorAccurate'),
            icon: <Palette className="w-4 h-4" />,
        },
        { value: 'shaded', label: t('previewActions.shaded'), icon: <Box className="w-4 h-4" /> },
        {
            value: 'transparent',
            label: t('previewActions.transparent'),
            icon: <Eye className="w-4 h-4" />,
        },
        {
            value: 'wireframe',
            label: t('previewActions.wireframe'),
            icon: <Grid3x3 className="w-4 h-4" />,
        },
    ];
    const previewColorOptions: Array<ViewMenuOption<PreviewColorMode>> = [
        {
            value: 'simulated',
            label: t('previewActions.blendedColors'),
            icon: <Blend className="w-4 h-4" />,
        },
        {
            value: 'physical',
            label: t('previewActions.filamentColors'),
            icon: <Layers className="w-4 h-4" />,
        },
    ];
    const backgroundOptions: Array<ViewMenuOption<CanvasBackground>> = [
        {
            value: 'checkerboard',
            label: t('previewActions.checkerboard'),
            icon: <CheckerIcon />,
        },
        { value: 'white', label: t('previewActions.white'), icon: <ColorIcon color="#fff" /> },
        { value: 'black', label: t('previewActions.black'), icon: <ColorIcon color="#000" /> },
        { value: 'plain', label: t('previewActions.plain'), icon: <ColorIcon /> },
    ];
    const labelOf = <T extends string>(options: Array<ViewMenuOption<T>>, value: T) =>
        options.find((option) => option.value === value)?.label ?? '';
    const previewModeLabel = labelOf(previewModeOptions, previewRenderMode);
    const previewColorsTitle = t('previewActions.previewColorsTitle', {
        colors: labelOf(previewColorOptions, previewColorMode),
    });
    const backgroundTitle = t('previewActions.backgroundTitle', {
        background: labelOf(backgroundOptions, canvasBackground),
    });
    // The header row is a container beside the sidebar; the floating toolbar has only the window.
    const viewWordsClass = placement === 'inline' ? '@max-[50rem]:hidden' : 'max-lg:hidden';
    const showModelViews = mode === '3d' && !resultsShown;
    const touchUpToolOptions: Array<{
        value: TouchUpTool;
        label: string;
        icon: React.ReactNode;
        shortcut: string;
    }> = [
        {
            value: 'brush',
            label: t('previewActions.brush'),
            icon: <Brush className="w-4 h-4" />,
            shortcut: TOOL_KEYS.brush,
        },
        {
            value: 'eraser',
            label: t('previewActions.eraser'),
            icon: <Eraser className="w-4 h-4" />,
            shortcut: TOOL_KEYS.eraser,
        },
        {
            value: 'fill',
            label: t('previewActions.fill'),
            icon: <PaintBucket className="w-4 h-4" />,
            shortcut: TOOL_KEYS.fill,
        },
        {
            value: 'text',
            label: t('previewActions.text'),
            icon: <Type className="w-4 h-4" />,
            shortcut: TOOL_KEYS.text,
        },
        {
            value: 'picker',
            label: t('previewActions.pickColorFromImage'),
            icon: <Pipette className="w-4 h-4" />,
            shortcut: TOOL_KEYS.picker,
        },
        {
            value: 'measure',
            label: t('previewActions.measure'),
            icon: <Ruler className="w-4 h-4" />,
            shortcut: TOOL_KEYS.measure,
        },
    ];
    const showImageTools = mode !== '2d' || hasImage;
    // Undo and Redo stay while there is history to step through.
    const showHistory = showImageTools || canUndo || canRedo;
    const showTouchUpTools = mode === '2d' && hasImage && !isCropMode && !!onTouchUpToolChange;
    const showShapeEdgeTools = mode === '2d' && hasImage && !isCropMode && !!onShapeEdgeToolChange;
    const shapeEdgeToolOptions: Array<{
        value: ShapeEdgeTool;
        label: string;
        icon: React.ReactNode;
    }> = [
        {
            value: 'border',
            label: t('previewActions.border'),
            icon: <SquareSquare className="w-4 h-4" />,
        },
        {
            value: 'round-edges',
            label: t('previewActions.roundEdges'),
            icon: <SquareRoundCorner className="w-4 h-4" />,
        },
    ];
    const touchUpColorRelevant =
        touchUpTool === 'brush' ||
        touchUpTool === 'fill' ||
        touchUpTool === 'text' ||
        touchUpTool === 'picker';
    // Every tool's options row reads the same left-to-right: chip, size, hint.
    const touchUpHints: Record<TouchUpTool, string> = {
        brush: t('previewActions.dragOverTheImageToPaint'),
        eraser: t('previewActions.dragOverTheImageToErase'),
        fill: t('previewActions.clickAColorRegionToFillIt'),
        text: t('previewActions.clickTheImageAndStartTyping'),
        picker: t('previewActions.clickTheImageToPickAColor'),
        measure: t('previewActions.dragOverTheImageToMeasure'),
        mark: t('previewActions.markHint'),
    };

    // Marking has more controls in its row, so its hint needs more room.
    const hintClasses =
        touchUpTool === 'mark'
            ? ['@min-[42rem]:inline', '@min-[42rem]:hidden']
            : ['@min-[28rem]:inline', '@min-[28rem]:hidden'];

    const touchUpGuide =
        touchUpTool === 'text'
            ? 'loading-images#place-text'
            : touchUpTool === 'mark'
              ? 'loading-images#mark-the-important-area'
              : 'loading-images#touch-up-pixels';

    const uploadButtonRef = React.useRef<HTMLButtonElement>(null);
    const moreButtonRef = React.useRef<HTMLButtonElement>(null);
    React.useImperativeHandle(
        pickFileButtonRef,
        () => ({
            // Once the toolbar has settled which tools fit.
            focus: (options) =>
                queueMicrotask(() =>
                    (uploadButtonRef.current ?? moreButtonRef.current)?.focus(options)
                ),
        }),
        []
    );

    // The buttons sit in one bar, split into groups by thin separators.
    const extras2d = mode === '2d' && hasImage;
    const allToolbarGroups: ToolbarGroup[] = [
        [
            [
                'render-mode',
                showModelViews && onPreviewRenderModeChange && (
                    <ViewMenu
                        options={previewModeOptions}
                        value={previewRenderMode}
                        onChange={onPreviewRenderModeChange}
                        label={t('previewActions.3dPreviewView')}
                        title={t('previewActions.previewViewTitle', { mode: previewModeLabel })}
                        ariaLabel={t('previewActions.choosePreviewView', {
                            mode: previewModeLabel,
                        })}
                        testId="preview-render-mode"
                        wordsClass={viewWordsClass}
                        footer={
                            onReliefScaleChange && (
                                <ReliefScaleControl
                                    value={reliefScale}
                                    onChange={onReliefScaleChange}
                                />
                            )
                        }
                    />
                ),
            ],
            [
                'color-mode',
                showModelViews && autoPaintEnabled && onPreviewColorModeChange && (
                    <ViewMenu
                        options={previewColorOptions}
                        value={previewColorMode}
                        onChange={onPreviewColorModeChange}
                        label={t('previewActions.previewColors')}
                        title={previewColorsTitle}
                        ariaLabel={previewColorsTitle}
                        testId="preview-color-mode"
                        wordsClass={viewWordsClass}
                    />
                ),
            ],
            [
                'camera',
                showModelViews && onToggleCamera && (
                    <Button
                        size="icon"
                        title={
                            isOrtho
                                ? t('previewActions.switchToPerspectiveCamera')
                                : t('previewActions.switchToOrthographicCamera')
                        }
                        aria-label={
                            isOrtho
                                ? t('previewActions.switchToPerspectiveCamera')
                                : t('previewActions.switchToOrthographicCamera')
                        }
                        onClick={onToggleCamera}
                        className={TOOL_BTN}
                    >
                        {isOrtho ? (
                            <Grid2x2 className="w-4 h-4" />
                        ) : (
                            <PerspectiveGrid className="w-4 h-4" />
                        )}
                    </Button>
                ),
            ],
        ],
        [
            [
                'history',
                showHistory && (
                    <>
                        <Button
                            size="icon"
                            title={
                                undoName
                                    ? t('history.undoStep', { step: undoName })
                                    : t('previewActions.undo')
                            }
                            aria-label={t('previewActions.undo')}
                            aria-keyshortcuts={mode === '2d' ? `${ariaCommandKey()}+Z` : undefined}
                            disabled={isCropMode || !canUndo}
                            onClick={onUndo}
                            className={TOOL_BTN}
                        >
                            <RotateCcw className="w-4 h-4" />
                        </Button>
                        <Button
                            size="icon"
                            title={
                                redoName
                                    ? t('history.redoStep', { step: redoName })
                                    : t('previewActions.redo')
                            }
                            aria-label={t('previewActions.redo')}
                            aria-keyshortcuts={mode === '2d' ? ariaRedoKeys() : undefined}
                            disabled={isCropMode || !canRedo}
                            onClick={onRedo}
                            className={TOOL_BTN}
                        >
                            <RotateCw className="w-4 h-4" />
                        </Button>
                        {mode === '2d' && historyRows && onHistoryJump && (
                            <HistoryMenu
                                rows={historyRows}
                                enabled={canUndo || canRedo}
                                disabled={isCropMode}
                                onJump={onHistoryJump}
                                className={TOOL_BTN}
                            />
                        )}
                    </>
                ),
            ],
        ],
        [
            [
                'touch-up',
                showTouchUpTools &&
                    renderToolButtons(
                        touchUpToolOptions.filter(({ value }) => value !== 'measure'),
                        touchUpTool,
                        'touchup-tool',
                        !imageAvailable,
                        onTouchUpToolChange
                    ),
            ],
        ],
        [
            [
                'crop',
                mode === '2d' && hasImage && (
                    <Button
                        size="icon"
                        title={t('previewActions.crop')}
                        aria-label={t('previewActions.crop')}
                        aria-keyshortcuts={isCropMode ? undefined : TOOL_KEYS.crop}
                        aria-pressed={isCropMode}
                        disabled={!imageAvailable && !isCropMode}
                        onClick={isCropMode ? onCancelCrop : onEnterCrop}
                        className={isCropMode ? TOOL_BTN_ACTIVE : TOOL_BTN}
                    >
                        <Crop className="w-4 h-4" />
                    </Button>
                ),
            ],
            [
                'turn',
                mode === '2d' && hasImage && !isCropMode && onTurnImage && (
                    <TurnImageMenu
                        disabled={!imageAvailable}
                        onTurn={onTurnImage}
                        className={TOOL_BTN}
                        itemClassName={MENU_ITEM_CLS}
                    />
                ),
            ],
            [
                'shape-edge',
                showShapeEdgeTools &&
                    renderToolButtons(
                        shapeEdgeToolOptions,
                        shapeEdgeTool,
                        'shape-edge-tool',
                        !imageAvailable,
                        onShapeEdgeToolChange
                    ),
            ],
            // Behind the tools that edit, so Crop stays in the bar on phones.
            [
                'measure',
                showTouchUpTools &&
                    renderToolButtons(
                        touchUpToolOptions.filter(({ value }) => value === 'measure'),
                        touchUpTool,
                        'touchup-tool',
                        !imageAvailable,
                        onTouchUpToolChange
                    ),
            ],
        ],
        [
            [
                'mark',
                showTouchUpTools &&
                    renderToolButtons(
                        [
                            {
                                value: 'mark',
                                label: t('previewActions.markImportantArea'),
                                icon: <Highlighter className="w-4 h-4" />,
                                shortcut: TOOL_KEYS.mark,
                            },
                        ],
                        touchUpTool,
                        'touchup-tool',
                        !imageAvailable,
                        onTouchUpToolChange
                    ),
            ],
        ],
        [
            [
                'picture',
                showModelViews && onSavePicture && (
                    <PictureMenu
                        onSave={onSavePicture}
                        disabled={pictureDisabled}
                        className={TOOL_BTN}
                    />
                ),
            ],
            [
                'download',
                mode === '2d' ? (
                    hasImage && (
                        <DownloadImageMenu
                            disabled={!imageAvailable}
                            onDownload={onExportImage}
                            onCopy={onCopyImage}
                        />
                    )
                ) : (
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                ref={downloadMenuButtonRef}
                                size="icon"
                                data-testid="download-3d-model"
                                title={
                                    exportingSTL
                                        ? t('previewActions.exportingProgress', {
                                              percent: Math.round(exportProgress * 100),
                                          })
                                        : t('previewActions.download3dModel')
                                }
                                aria-label={t('previewActions.download3dModel')}
                                disabled={!imageAvailable || exportingSTL || modelExportDisabled}
                                className={TOOL_BTN}
                            >
                                {exportingSTL ? (
                                    <Loader className="w-4 h-4 animate-spin" />
                                ) : (
                                    <Download className="w-4 h-4" />
                                )}
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent
                            align="end"
                            className="w-auto min-w-48 p-1 flex flex-col gap-1"
                        >
                            {/* Flat Paint slabs and multi-head builds need 3MF: one STL
                            can't carry their per-filament objects or head routing */}
                            {[
                                !stlUnavailable && {
                                    onClick: onExportStl,
                                    testId: 'download-stl',
                                    icon: <FileBox className="w-4 h-4 text-muted-foreground" />,
                                    label: t('previewActions.downloadStl'),
                                    hint: t('previewActions.downloadStlHint'),
                                },
                                {
                                    onClick: onExport3MF,
                                    testId: 'download-3mf',
                                    icon: <FileType className="w-4 h-4 text-muted-foreground" />,
                                    label: t('previewActions.download3mf'),
                                    hint: t('previewActions.download3mfHint'),
                                },
                                onOpenInSlicer && {
                                    onClick: onOpenInSlicer,
                                    testId: 'open-3mf-in-slicer',
                                    title: t('previewActions.openInSlicerHint'),
                                    icon: (
                                        <ExternalLink className="w-4 h-4 text-muted-foreground" />
                                    ),
                                    label: savedSlicerName
                                        ? t('previewActions.openInNamedSlicer', {
                                              name: savedSlicerName,
                                          })
                                        : t('previewActions.openInSlicer'),
                                },
                                onOpenInSlicer &&
                                    onChooseSlicer && {
                                        onClick: onChooseSlicer,
                                        testId: 'choose-slicer',
                                        title: t('previewActions.chooseSlicerHint'),
                                        icon: (
                                            <SlidersHorizontal className="w-4 h-4 text-muted-foreground" />
                                        ),
                                        label: t('previewActions.chooseSlicer'),
                                    },
                            ]
                                .filter((item): item is Exclude<typeof item, false | undefined> =>
                                    Boolean(item)
                                )
                                .map((item) => (
                                    <Button
                                        key={item.testId}
                                        variant="ghost"
                                        onClick={item.onClick}
                                        data-testid={item.testId}
                                        title={item.title}
                                        disabled={exportingSTL || modelExportDisabled}
                                        className={cn(MENU_ITEM_CLS, item.hint && 'h-auto py-2')}
                                    >
                                        {item.icon}
                                        <span className="text-left">
                                            {item.label}
                                            {item.hint && (
                                                <span className="block text-xs text-muted-foreground">
                                                    {item.hint}
                                                </span>
                                            )}
                                        </span>
                                    </Button>
                                ))}
                        </PopoverContent>
                    </Popover>
                ),
            ],
            [
                'background',
                extras2d && (
                    <ViewMenu
                        options={backgroundOptions}
                        value={canvasBackground}
                        onChange={onCanvasBackgroundChange}
                        label={t('previewActions.background')}
                        title={backgroundTitle}
                        ariaLabel={backgroundTitle}
                        testId="canvas-background"
                        wordsClass="hidden"
                    />
                ),
            ],
            [
                'histogram',
                extras2d && onToggleHistogram && (
                    <Button
                        size="icon"
                        title={t('previewActions.histogram')}
                        aria-label={t('previewActions.histogram')}
                        aria-pressed={showHistogram}
                        onClick={onToggleHistogram}
                        className={showHistogram ? TOOL_BTN_ON : TOOL_BTN}
                    >
                        <ChartArea className="w-4 h-4" />
                    </Button>
                ),
            ],
        ],
        [
            [
                'upload',
                extras2d && (
                    <Button
                        ref={uploadButtonRef}
                        size="icon"
                        title={t('previewActions.chooseFile')}
                        aria-label={t('previewActions.chooseFile')}
                        onClick={onPickFile}
                        disabled={pickFileDisabled}
                        className={TOOL_BTN}
                    >
                        <ImageIcon className="w-4 h-4" />
                    </Button>
                ),
            ],
        ],
        [
            [
                'remove',
                extras2d && (
                    <Button
                        size="icon"
                        title={t('previewActions.removeImage')}
                        aria-label={t('previewActions.removeImage')}
                        onClick={onClear}
                        disabled={!imageAvailable || isCropMode}
                        className={TOOL_BTN_DESTRUCTIVE}
                    >
                        <Trash2 className="w-4 h-4" />
                    </Button>
                ),
            ],
        ],
    ];
    const toolbarGroups = allToolbarGroups
        .map((group) => group.filter(([, node]) => Boolean(node)))
        .filter((group) => group.length > 0);

    // On phones, only the toolbar stays above the image. Let the options take up their
    // own space after the canvas so even a wrapped panel can scroll with the page.
    const toolPanel =
        mode === '2d' && hasImage && isCropMode ? (
            <CropToolOptions
                shape={cropShape}
                onShapeChange={(shape) => onCropShapeChange?.(shape)}
                onTrim={onTrimCrop}
                canApply={hasValidCropSelection}
                onCancel={onCancelCrop}
                onApply={() => void onSaveCrop()}
            />
        ) : (
            showShapeEdgeTools && shapeEdgeTool && shapeEdgeOptions
        );
    return (
        <div
            className={cn(
                placement === 'inline'
                    ? 'relative z-40 ml-auto flex flex-wrap justify-end gap-2'
                    : 'absolute top-4 right-4 max-w-[calc(100%-2rem)] flex flex-wrap justify-end gap-2 z-40',
                mode === '2d' && 'max-sm:inset-x-0 max-sm:top-0 max-sm:max-w-none',
                !!toolPanel && 'max-sm:contents'
            )}
            inert={inert}
            data-covers-model={mode === '3d' || undefined}
        >
            {toolbarGroups.length > 0 && (
                <PreviewToolbar
                    fullWidth={placement === 'overlay' && mode === '2d'}
                    aboveCanvas={!!toolPanel}
                    groups={toolbarGroups}
                    moreRef={moreButtonRef}
                />
            )}
            {toolPanel && <div className="w-full flex justify-end">{toolPanel}</div>}
            {showTouchUpTools && touchUpTool && imageAvailable && (
                <div className="@container flex w-full min-w-0 justify-end max-sm:px-2">
                    <div
                        className={cn(
                            'flex min-w-0 items-center gap-2 p-2 rounded-md border border-border/40 bg-card shadow-md',
                            // The colors and the settings each keep to one row where both do not
                            // fit side by side, and the settings of Text never do.
                            touchUpColorRelevant &&
                                touchUpTool !== 'picker' &&
                                'flex-col items-stretch max-sm:w-full',
                            (touchUpTool === 'brush' || touchUpTool === 'fill') &&
                                '@min-[34rem]:flex-row @min-[34rem]:flex-wrap @min-[34rem]:items-center @min-[34rem]:gap-x-3'
                        )}
                        data-testid="touchup-options"
                    >
                        <div className="flex min-w-0 items-center gap-2">
                            {touchUpColorRelevant && onTouchUpColorChange && (
                                <Popover
                                    open={colorPopoverOpen}
                                    onOpenChange={(open) => {
                                        setColorPopoverOpen(open);
                                        if (open) {
                                            setDraftColor(touchUpColor);
                                        } else if (draftColor !== touchUpColor) {
                                            onTouchUpColorChange(draftColor);
                                        }
                                    }}
                                >
                                    <PopoverTrigger asChild>
                                        <button
                                            type="button"
                                            title={t('previewActions.changeToolColor')}
                                            aria-label={t('previewActions.changeToolColor')}
                                            data-testid="touchup-color-chip"
                                            className="w-8 h-8 rounded-full border-2 border-border shadow-sm flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-transform hover:scale-105 cursor-pointer"
                                            style={{ backgroundColor: shownTouchUpColor }}
                                        />
                                    </PopoverTrigger>
                                    <PopoverContent
                                        ref={colorPopoverRef}
                                        className="w-auto p-3"
                                        align="end"
                                        onEscapeKeyDown={(e) => e.stopPropagation()}
                                    >
                                        <HexColorPickerBody
                                            title={t('previewActions.pickColor')}
                                            color={draftColor}
                                            onPickerChange={setDraftColor}
                                            onHexChange={setDraftColor}
                                            hexLabel={t('previewActions.hex')}
                                            paletteColors={paletteColors}
                                            paletteLabel={t('previewActions.imageColors')}
                                            paletteChipLabel={(hex) =>
                                                t('previewActions.useColor', { color: hex })
                                            }
                                        />
                                    </PopoverContent>
                                </Popover>
                            )}
                            {touchUpColorRelevant && onTouchUpColorChange && (
                                <ToolColorChips
                                    colors={mostUsedColors}
                                    value={touchUpColor}
                                    onChange={onTouchUpColorChange}
                                />
                            )}
                            {touchUpTool === 'eraser' && (
                                <div
                                    title={t('previewActions.theEraserPaintsTransparentPixels')}
                                    aria-label={t('previewActions.eraserColorTransparent')}
                                    className="w-8 h-8 rounded-full border-2 border-border shadow-sm flex-shrink-0"
                                    style={{
                                        background:
                                            'repeating-conic-gradient(rgba(255,255,255,0.35) 0% 25%, rgba(90,90,90,0.35) 0% 50%) 50% / 10px 10px',
                                    }}
                                />
                            )}
                        </div>
                        <div className="flex min-w-0 grow items-center gap-2 @max-[17rem]:gap-1">
                            {(touchUpTool === 'brush' || touchUpTool === 'eraser') &&
                                onTouchUpBrushSizeChange && (
                                    <PixelSizeSlider
                                        value={touchUpBrushSize}
                                        min={BRUSH_SIZE.min}
                                        max={BRUSH_SIZE.max}
                                        ariaLabel={t('previewActions.brushSize')}
                                        onChange={onTouchUpBrushSizeChange}
                                    />
                                )}
                            {touchUpTool === 'fill' && onTouchUpFillToleranceChange && (
                                <>
                                    <span className="text-xs text-muted-foreground" aria-hidden>
                                        {t('previewActions.similarColors')}
                                    </span>
                                    <PixelSizeSlider
                                        value={touchUpFillTolerance}
                                        min={FILL_TOLERANCE.min}
                                        max={FILL_TOLERANCE.max}
                                        unit=""
                                        ariaLabel={t('previewActions.similarColors')}
                                        onChange={onTouchUpFillToleranceChange}
                                    />
                                </>
                            )}
                            {touchUpTool === 'text' && onTouchUpTextSizeChange && (
                                <PixelSizeSlider
                                    value={touchUpTextSize}
                                    min={TEXT_SIZE.min}
                                    max={TEXT_SIZE.max}
                                    ariaLabel={t('previewActions.textSize')}
                                    onChange={onTouchUpTextSizeChange}
                                />
                            )}
                            {touchUpTool === 'text' &&
                                touchUpTextStyle &&
                                onTouchUpTextStyleChange && (
                                    <TextStyleOptions
                                        value={touchUpTextStyle}
                                        onChange={onTouchUpTextStyleChange}
                                    />
                                )}
                            {touchUpTool === 'mark' && (
                                <>
                                    <div
                                        role="group"
                                        aria-label={t('previewActions.markImportantArea')}
                                        className={cn('flex h-8 shrink-0 gap-0.5', SEGMENT_GROUP)}
                                    >
                                        {[
                                            {
                                                erase: false,
                                                label: t('previewActions.markPaint'),
                                                Icon: Highlighter,
                                            },
                                            {
                                                erase: true,
                                                label: t('previewActions.markErase'),
                                                Icon: Eraser,
                                            },
                                        ].map(({ erase, label, Icon }) => (
                                            <button
                                                key={label}
                                                type="button"
                                                aria-pressed={markErase === erase}
                                                aria-label={label}
                                                title={label}
                                                data-testid={erase ? 'mark-erase' : 'mark-paint'}
                                                onClick={() => onMarkEraseChange?.(erase)}
                                                className={segmentClass(
                                                    markErase === erase,
                                                    'flex h-6 items-center gap-1.5 px-2 text-xs'
                                                )}
                                            >
                                                <Icon className="h-3.5 w-3.5" aria-hidden />
                                                <span className="hidden @min-[28rem]:inline">
                                                    {label}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                    {onMarkSizeChange && (
                                        <PixelSizeSlider
                                            value={markSize}
                                            min={MARK_SIZE.min}
                                            max={MARK_SIZE.max}
                                            ariaLabel={t('previewActions.brushSize')}
                                            onChange={onMarkSizeChange}
                                        />
                                    )}
                                </>
                            )}
                            <span
                                className={cn(
                                    'hidden text-xs text-muted-foreground',
                                    !touchUpColorRelevant && hintClasses[0]
                                )}
                            >
                                {touchUpHints[touchUpTool]}
                            </span>
                            <span
                                className={cn(
                                    'flex',
                                    !touchUpColorRelevant && hintClasses[1]
                                )}
                            >
                                <InfoTip
                                    key={touchUpTool}
                                    label={touchUpHints[touchUpTool]}
                                    guide={touchUpGuide}
                                >
                                    {touchUpHints[touchUpTool]}
                                </InfoTip>
                            </span>
                            {touchUpTool === 'mark' && (
                                <Button
                                    variant="outline"
                                    className="h-8 shrink-0 px-2 text-xs"
                                    title={t('previewActions.clearMarks')}
                                    aria-label={t('previewActions.clearMarks')}
                                    disabled={!hasMarks}
                                    onClick={onClearMarks}
                                    data-testid="mark-clear"
                                >
                                    <Trash2 className="h-4 w-4 @min-[28rem]:hidden" aria-hidden />
                                    <span className="hidden @min-[28rem]:inline">
                                        {t('previewActions.clearMarksShort')}
                                    </span>
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
