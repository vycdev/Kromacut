import { useTranslation } from 'react-i18next';
import React from 'react';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/ui/info-tip';
import { NumberInput } from '@/components/ui/input';
import { SEGMENT_GROUP, segmentClass } from '@/components/ui/segmented';
import { Slider } from '@/components/ui/slider';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { TOOL_KEYS } from '../hooks/useCanvasShortcuts';
import { ariaCommandKey, ariaRedoKeys } from '../lib/shortcutKeys';
import { BRUSH_SIZE, MARK_SIZE, TEXT_SIZE } from '../lib/touchup';
import type { CropShape } from '../lib/cropBox';
import type { HistoryRow } from '../lib/historyTimeline';
import { CropToolOptions } from './CropToolOptions';
import { HistoryMenu } from './HistoryMenu';
import type { PreviewColorMode, PreviewRenderMode, ShapeEdgeTool, TouchUpTool } from '@/types';
import {
    ChevronDown,
    ChevronLeft,
    ChevronRight,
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
    Camera,
    Check,
    createLucideIcon,
    Eye,
    Blend,
    Layers,
    Brush,
    Eraser,
    PaintBucket,
    Palette,
    Pipette,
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
    showCheckerboard?: boolean;
    onToggleCheckerboard: () => void;
    onPickFile: () => void;
    /** Image imports are refused while quantize or dedither is running. */
    pickFileDisabled?: boolean;
    onClear: () => void;
    onExportImage: () => Promise<void>;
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
    pickFileButtonRef?: React.Ref<HTMLButtonElement>;
    /** Saves the 3D view as a PNG, without the controls. */
    onSavePicture?: () => Promise<void>;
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
    touchUpTextSize?: number;
    onTouchUpTextSizeChange?: (size: number) => void;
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
/** The checker pattern shows; not blue, as it is a view setting rather than a tool. */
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

/** The pattern behind transparent pixels, drawn like it looks. */
const CheckerIcon = () => (
    <svg viewBox="0 0 16 16" aria-hidden>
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

function PreviewToolbar({
    fullWidth,
    aboveCanvas,
    children,
}: React.PropsWithChildren<{ fullWidth: boolean; aboveCanvas: boolean }>) {
    const { t } = useTranslation('workspace');
    const barRef = React.useRef<HTMLDivElement>(null);
    const scrollRef = React.useRef<HTMLDivElement>(null);
    const toolsRef = React.useRef<HTMLDivElement>(null);
    const [left, setLeft] = React.useState(false);
    const [right, setRight] = React.useState(false);

    // The left arrow changes the viewport offset even when the bar stays the same size.
    React.useLayoutEffect(() => {
        const bar = barRef.current!;
        const viewport = scrollRef.current!;
        const tools = toolsRef.current!;
        const update = () => {
            // Compare against the whole bar so the arrows can't keep themselves visible.
            const overflow = tools.offsetWidth > bar.clientWidth;
            const atStart = viewport.scrollLeft <= 1;
            const showLeft = overflow && !atStart;
            // Hide the end arrow once the remaining tools fit in the space it frees.
            const available = bar.clientWidth - viewport.offsetLeft;
            const showRight =
                overflow && (atStart || viewport.scrollLeft + available < tools.offsetWidth - 1);
            // Hand keyboard focus to the revealed edge before removing its arrow.
            if (!showLeft && viewport.previousElementSibling?.matches(':focus-visible')) {
                tools
                    .querySelector<HTMLButtonElement>('button:enabled')
                    ?.focus({ preventScroll: true });
            } else if (!showRight && viewport.nextElementSibling?.matches(':focus-visible')) {
                const buttons = tools.querySelectorAll<HTMLButtonElement>('button:enabled');
                buttons[buttons.length - 1]?.focus({ preventScroll: true });
            }
            setLeft(showLeft);
            setRight(showRight);
        };
        const observer = new ResizeObserver(update);
        observer.observe(bar);
        observer.observe(tools);
        viewport.addEventListener('scroll', update, { passive: true });
        update();
        return () => {
            viewport.removeEventListener('scroll', update);
            observer.disconnect();
        };
    }, [left]);

    const arrow = (direction: -1 | 1) => {
        const Icon = direction === -1 ? ChevronLeft : ChevronRight;
        const label =
            direction === -1
                ? t('previewActions.scrollToolsLeft')
                : t('previewActions.scrollToolsRight');
        return (
            <Button
                variant="ghost"
                size="icon"
                className="mx-1 h-8 w-8 shrink-0 border bg-card shadow-sm"
                aria-label={label}
                title={label}
                onClick={() => {
                    const viewport = scrollRef.current!;
                    viewport.scrollBy({
                        left: direction * Math.max(40, viewport.clientWidth - 80),
                    });
                }}
            >
                <Icon />
            </Button>
        );
    };

    return (
        <div
            ref={barRef}
            className={cn(
                'relative flex min-w-0 max-w-full items-center rounded-lg border border-border bg-card/95 shadow-md backdrop-blur-sm',
                fullWidth &&
                    'max-sm:w-full max-sm:rounded-none max-sm:border-x-0 max-sm:border-t-0 max-sm:shadow-none',
                aboveCanvas && 'max-sm:absolute max-sm:top-0 max-sm:z-40'
            )}
        >
            {left && arrow(-1)}
            <div
                ref={scrollRef}
                data-testid="preview-toolbar"
                className="min-w-0 flex-auto overflow-x-auto motion-safe:scroll-smooth"
                onFocus={({ currentTarget, target }) => {
                    // The initial focus can arrive before the overflow arrows are in place.
                    requestAnimationFrame(() => {
                        if (!target.matches(':focus-visible') || !currentTarget.contains(target))
                            return;
                        const viewport = currentTarget.getBoundingClientRect();
                        const tool = target.getBoundingClientRect();
                        if (tool.left < viewport.left + 2 || tool.right > viewport.right - 2) {
                            currentTarget.scrollBy({
                                left: tool.left - viewport.left - (viewport.width - tool.width) / 2,
                                behavior: 'instant',
                            });
                        }
                    });
                }}
            >
                <div
                    ref={toolsRef}
                    className={cn(
                        'flex w-max items-center gap-0.5 p-1',
                        fullWidth
                            ? 'max-sm:px-3 max-sm:py-2'
                            : // In the 3D header row, so every tool fits beside the view switch.
                              '@max-[26rem]:gap-px max-[350px]:[&_button]:w-7 max-[350px]:[&_button]:px-1.5'
                    )}
                >
                    {children}
                </div>
            </div>
            {right && arrow(1)}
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

/** A toolbar button that names the current 3D view choice and opens the list of choices. */
function ViewMenu<T extends string>({
    options,
    value,
    onChange,
    label,
    title,
    ariaLabel,
    testId,
    wordsClass,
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
            </PopoverContent>
        </Popover>
    );
}

function PixelSizeSlider({
    value,
    min,
    max,
    ariaLabel,
    onChange,
}: {
    value: number;
    min: number;
    max: number;
    ariaLabel: string;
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
                className="w-28 min-w-8 cursor-pointer"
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
                    aria-label={`${ariaLabel} (${PIXEL_UNIT})`}
                    className="h-8 w-16 pl-2 pr-7 text-sm tabular-nums"
                    data-testid="touchup-size"
                />
                <span
                    aria-hidden
                    className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground"
                >
                    {PIXEL_UNIT}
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
    showCheckerboard = false,
    onToggleCheckerboard,
    onPickFile,
    pickFileDisabled = false,
    onClear,
    onExportImage,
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
    autoPaintEnabled = false,
    previewColorMode = 'simulated',
    onPreviewColorModeChange,
    touchUpTool = null,
    onTouchUpToolChange,
    touchUpColor = '#000000',
    onTouchUpColorChange,
    touchUpBrushSize = 4,
    onTouchUpBrushSizeChange,
    touchUpTextSize = 24,
    onTouchUpTextSizeChange,
    markSize = MARK_SIZE.default,
    onMarkSizeChange,
    markErase = false,
    onMarkEraseChange,
    hasMarks = false,
    onClearMarks,
    paletteColors = [],
    shapeEdgeTool = null,
    onShapeEdgeToolChange,
    shapeEdgeOptions,
}) => {
    const { t } = useTranslation('workspace');
    // Local color while the picker popover is open: react-colorful fires
    // onChange continuously during drags, and pushing every sample into app
    // state re-renders the whole app. The chosen color is committed on close.
    const [colorPopoverOpen, setColorPopoverOpen] = React.useState(false);
    const [draftColor, setDraftColor] = React.useState(touchUpColor);
    const shownTouchUpColor = colorPopoverOpen ? draftColor : touchUpColor;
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
    const labelOf = <T extends string>(options: Array<ViewMenuOption<T>>, value: T) =>
        options.find((option) => option.value === value)?.label ?? '';
    const previewModeLabel = labelOf(previewModeOptions, previewRenderMode);
    const previewColorsTitle = t('previewActions.previewColorsTitle', {
        colors: labelOf(previewColorOptions, previewColorMode),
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
        mark: t('previewActions.markHint'),
    };

    // Marking has more controls in its row, so its hint needs more room.
    const hintClasses =
        touchUpTool === 'mark'
            ? ['@min-[42rem]:inline', '@min-[42rem]:hidden']
            : ['@min-[28rem]:inline', '@min-[28rem]:hidden'];

    // The buttons sit in one bar, split into groups by thin separators.
    const extras2d = mode === '2d' && hasImage;
    const allToolbarGroups: Array<Array<[string, React.ReactNode]>> = [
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
                        touchUpToolOptions,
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
                    <Button
                        size="icon"
                        title={t('previewActions.savePicture')}
                        aria-label={t('previewActions.savePicture')}
                        disabled={pictureDisabled}
                        onClick={() => void onSavePicture()}
                        data-testid="save-3d-picture"
                        className={TOOL_BTN}
                    >
                        <Camera className="w-4 h-4" />
                    </Button>
                ),
            ],
            [
                'download',
                mode === '2d' ? (
                    hasImage && (
                        <Button
                            size="icon"
                            title={t('previewActions.downloadImage')}
                            aria-label={t('previewActions.downloadImage')}
                            disabled={!imageAvailable}
                            onClick={onExportImage}
                            className={TOOL_BTN}
                        >
                            <Download className="w-4 h-4" />
                        </Button>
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
                                },
                                {
                                    onClick: onExport3MF,
                                    testId: 'download-3mf',
                                    icon: <FileType className="w-4 h-4 text-muted-foreground" />,
                                    label: t('previewActions.download3mf'),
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
                                        className={MENU_ITEM_CLS}
                                    >
                                        {item.icon}
                                        <span>{item.label}</span>
                                    </Button>
                                ))}
                        </PopoverContent>
                    </Popover>
                ),
            ],
            [
                'checkerboard',
                extras2d && (
                    <Button
                        size="icon"
                        title={t('previewActions.toggleCheckerboard')}
                        aria-label={t('previewActions.toggleCheckerboard')}
                        aria-pressed={showCheckerboard}
                        onClick={onToggleCheckerboard}
                        className={showCheckerboard ? TOOL_BTN_ON : TOOL_BTN}
                    >
                        <CheckerIcon />
                    </Button>
                ),
            ],
        ],
        [
            [
                'upload',
                extras2d && (
                    <Button
                        ref={pickFileButtonRef}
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
                >
                    {toolbarGroups.map((group, index) => (
                        <React.Fragment key={group[0][0]}>
                            {index > 0 && (
                                <span
                                    aria-hidden
                                    className={cn(
                                        'mx-1 h-5 w-px shrink-0 bg-border',
                                        placement === 'inline' && '@max-[26rem]:mx-0.5'
                                    )}
                                />
                            )}
                            {group.map(([key, node]) => (
                                <React.Fragment key={key}>{node}</React.Fragment>
                            ))}
                        </React.Fragment>
                    ))}
                </PreviewToolbar>
            )}
            {toolPanel && <div className="w-full flex justify-end">{toolPanel}</div>}
            {showTouchUpTools && touchUpTool && imageAvailable && (
                <div className="@container flex w-full min-w-0 justify-end max-sm:px-2">
                    <div
                        className="flex min-w-0 items-center gap-2 p-2 rounded-md border border-border/40 bg-card shadow-md"
                        data-testid="touchup-options"
                    >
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
                        {touchUpTool === 'text' && onTouchUpTextSizeChange && (
                            <PixelSizeSlider
                                value={touchUpTextSize}
                                min={TEXT_SIZE.min}
                                max={TEXT_SIZE.max}
                                ariaLabel={t('previewActions.textSize')}
                                onChange={onTouchUpTextSizeChange}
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
                            className={cn('hidden text-xs text-muted-foreground', hintClasses[0])}
                        >
                            {touchUpHints[touchUpTool]}
                        </span>
                        <span className={cn('flex', hintClasses[1])}>
                            <InfoTip key={touchUpTool} label={touchUpHints[touchUpTool]}>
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
            )}
        </div>
    );
};
