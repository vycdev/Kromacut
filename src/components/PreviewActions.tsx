import { useTranslation } from 'react-i18next';
import React from 'react';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { PreviewColorMode, PreviewRenderMode, ShapeEdgeTool, TouchUpTool } from '@/types';
import {
    RotateCcw,
    RotateCw,
    Crop,
    Save,
    X,
    Loader,
    Download,
    ExternalLink,
    SlidersHorizontal,
    Grid3x3,
    Upload,
    Trash2,
    FileBox,
    FileType,
    Box,
    Camera,
    Check,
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

export interface PreviewActionsProps {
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
    onEnterCrop: () => void;
    onSaveCrop: () => Promise<void>;
    onCancelCrop: () => void;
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
    /** Current image palette for palette-aware color selection */
    paletteColors?: string[];
    /** 2D shape-edge tool shown after crop; one at a time, like the touch-up tools. */
    shapeEdgeTool?: ShapeEdgeTool | null;
    onShapeEdgeToolChange?: (tool: ShapeEdgeTool | null) => void;
    /** The open shape-edge tool's options row, shown under the toolbar. */
    shapeEdgeOptions?: React.ReactNode;
}

const PRIMARY_BTN = 'bg-primary hover:bg-primary/80 text-primary-foreground';
const PRIMARY_BTN_DISABLED = `${PRIMARY_BTN} disabled:opacity-50 disabled:cursor-not-allowed`;
const DESTRUCTIVE_BTN = 'bg-destructive hover:bg-destructive/80 text-destructive-foreground';
const MENU_ITEM_CLS = 'justify-start gap-2 h-9 px-2 font-normal';

function renderToolButtons<T extends string>(
    options: ReadonlyArray<{ value: T; label: string; icon: React.ReactNode }>,
    activeValue: T | null,
    testIdPrefix: string,
    disabled: boolean,
    onChange?: (value: T | null) => void
) {
    return options.map(({ value, label, icon }) => {
        const active = activeValue === value;
        return (
            <Button
                key={value}
                size="icon"
                title={label}
                aria-label={label}
                aria-pressed={active}
                data-testid={`${testIdPrefix}-${value}`}
                disabled={disabled}
                onClick={() => onChange?.(active ? null : value)}
                className={
                    PRIMARY_BTN_DISABLED +
                    (active ? ' ring-2 ring-ring ring-offset-2 ring-offset-background' : '')
                }
            >
                {icon}
            </Button>
        );
    });
}

function PixelSizeSlider({
    value,
    min,
    max,
    ariaLabel,
    badge,
    onChange,
}: {
    value: number;
    min: number;
    max: number;
    ariaLabel: string;
    badge: string;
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
                className="w-28 cursor-pointer"
            />
            <div className="flex-shrink-0 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-mono font-semibold whitespace-nowrap">
                {badge}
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
    onEnterCrop,
    onSaveCrop,
    onCancelCrop,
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
    paletteColors = [],
    shapeEdgeTool = null,
    onShapeEdgeToolChange,
    shapeEdgeOptions,
}) => {
    const { t } = useTranslation('workspace');
    const [previewModeMenuOpen, setPreviewModeMenuOpen] = React.useState(false);
    // Local color while the picker popover is open: react-colorful fires
    // onChange continuously during drags, and pushing every sample into app
    // state re-renders the whole app. The chosen color is committed on close.
    const [colorPopoverOpen, setColorPopoverOpen] = React.useState(false);
    const [draftColor, setDraftColor] = React.useState(touchUpColor);
    const shownTouchUpColor = colorPopoverOpen ? draftColor : touchUpColor;
    const previewModeOptions: Array<{
        value: PreviewRenderMode;
        label: string;
        icon: React.ReactNode;
    }> = [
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
    const activePreviewMode =
        previewModeOptions.find((option) => option.value === previewRenderMode) ??
        previewModeOptions[1];
    const touchUpToolOptions: Array<{
        value: TouchUpTool;
        label: string;
        icon: React.ReactNode;
    }> = [
        { value: 'brush', label: t('previewActions.brush'), icon: <Brush className="w-4 h-4" /> },
        {
            value: 'eraser',
            label: t('previewActions.eraser'),
            icon: <Eraser className="w-4 h-4" />,
        },
        {
            value: 'fill',
            label: t('previewActions.fill'),
            icon: <PaintBucket className="w-4 h-4" />,
        },
        { value: 'text', label: t('previewActions.text'), icon: <Type className="w-4 h-4" /> },
        {
            value: 'picker',
            label: t('previewActions.pickColorFromImage'),
            icon: <Pipette className="w-4 h-4" />,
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
    };

    return (
        <div
            className={
                placement === 'inline'
                    ? 'relative z-40 ml-auto flex flex-wrap justify-end gap-2'
                    : 'absolute top-4 right-4 flex flex-wrap justify-end gap-2 z-40'
            }
            inert={inert}
        >
            {mode === '3d' && onPreviewRenderModeChange && (
                <Popover open={previewModeMenuOpen} onOpenChange={setPreviewModeMenuOpen}>
                    <PopoverTrigger asChild>
                        <Button
                            size="icon"
                            title={t('previewActions.previewViewTitle', {
                                mode: activePreviewMode.label,
                            })}
                            aria-label={t('previewActions.choosePreviewView', {
                                mode: activePreviewMode.label,
                            })}
                            data-testid="preview-render-mode-trigger"
                            className={PRIMARY_BTN}
                        >
                            {activePreviewMode.icon}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-44 p-1.5">
                        <div
                            role="radiogroup"
                            aria-label={t('previewActions.3dPreviewView')}
                            className="grid gap-1"
                        >
                            {previewModeOptions.map(({ value, label, icon }) => {
                                const selected = previewRenderMode === value;
                                return (
                                    <label
                                        key={value}
                                        onClick={() => {
                                            if (selected) setPreviewModeMenuOpen(false);
                                        }}
                                        className={`flex h-9 cursor-pointer items-center gap-2 rounded-sm px-2 text-sm transition-colors focus-within:ring-1 focus-within:ring-ring ${
                                            selected
                                                ? 'bg-primary/10 text-primary'
                                                : 'text-foreground hover:bg-accent'
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="preview-render-mode"
                                            value={value}
                                            checked={selected}
                                            onChange={() => {
                                                onPreviewRenderModeChange(value);
                                                setPreviewModeMenuOpen(false);
                                            }}
                                            className="sr-only"
                                            data-testid={`preview-render-mode-${value}`}
                                        />
                                        {icon}
                                        <span className="flex-1">{label}</span>
                                        {selected && <Check className="w-4 h-4" aria-hidden />}
                                    </label>
                                );
                            })}
                        </div>
                    </PopoverContent>
                </Popover>
            )}
            {mode === '3d' && autoPaintEnabled && onPreviewColorModeChange && (
                <Button
                    size="icon"
                    title={
                        previewColorMode === 'physical'
                            ? t(
                                  'previewActions.showingPhysicalFilamentColorsSwitchToSimulatedColors'
                              )
                            : t(
                                  'previewActions.showingSimulatedColorsSwitchToPhysicalFilamentColors'
                              )
                    }
                    aria-label={
                        previewColorMode === 'physical'
                            ? t('previewActions.switchPreviewToSimulatedColors')
                            : t('previewActions.switchPreviewToPhysicalFilamentColors')
                    }
                    aria-pressed={previewColorMode === 'physical'}
                    data-testid="preview-color-mode-toggle"
                    onClick={() =>
                        onPreviewColorModeChange(
                            previewColorMode === 'physical' ? 'simulated' : 'physical'
                        )
                    }
                    className={PRIMARY_BTN}
                >
                    {previewColorMode === 'physical' ? (
                        <Layers className="w-4 h-4" />
                    ) : (
                        <Blend className="w-4 h-4" />
                    )}
                </Button>
            )}
            {mode === '3d' && onToggleCamera && (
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
                    className={PRIMARY_BTN}
                >
                    {isOrtho ? <Box className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                </Button>
            )}
            {showHistory && (
                <>
                    <Button
                        size="icon"
                        title={t('previewActions.undo')}
                        aria-label={t('previewActions.undo')}
                        disabled={isCropMode || !canUndo}
                        onClick={onUndo}
                        className={PRIMARY_BTN_DISABLED}
                    >
                        <RotateCcw className="w-4 h-4" />
                    </Button>
                    <Button
                        size="icon"
                        title={t('previewActions.redo')}
                        aria-label={t('previewActions.redo')}
                        disabled={isCropMode || !canRedo}
                        onClick={onRedo}
                        className={PRIMARY_BTN_DISABLED}
                    >
                        <RotateCw className="w-4 h-4" />
                    </Button>
                </>
            )}

            {showTouchUpTools &&
                renderToolButtons(
                    touchUpToolOptions,
                    touchUpTool,
                    'touchup-tool',
                    !imageAvailable,
                    onTouchUpToolChange
                )}
            {mode === '2d' &&
                hasImage &&
                (!isCropMode ? (
                    <Button
                        size="icon"
                        title={t('previewActions.crop')}
                        aria-label={t('previewActions.crop')}
                        disabled={!imageAvailable}
                        onClick={onEnterCrop}
                        className={PRIMARY_BTN_DISABLED}
                    >
                        <Crop className="w-4 h-4" />
                    </Button>
                ) : (
                    <>
                        <Button
                            size="icon"
                            title={t('previewActions.saveCrop')}
                            aria-label={t('previewActions.saveCrop')}
                            disabled={!hasValidCropSelection}
                            onClick={onSaveCrop}
                            className={PRIMARY_BTN_DISABLED}
                        >
                            <Save className="w-4 h-4" />
                        </Button>
                        <Button
                            size="icon"
                            title={t('previewActions.cancelCrop')}
                            aria-label={t('previewActions.cancelCrop')}
                            onClick={onCancelCrop}
                            className={DESTRUCTIVE_BTN}
                        >
                            <X className="w-4 h-4" />
                        </Button>
                    </>
                ))}
            {showShapeEdgeTools &&
                renderToolButtons(
                    shapeEdgeToolOptions,
                    shapeEdgeTool,
                    'shape-edge-tool',
                    !imageAvailable,
                    onShapeEdgeToolChange
                )}

            {/* Download button logic */}
            {mode === '2d' ? (
                hasImage && (
                    <Button
                        size="icon"
                        title={t('previewActions.downloadImage')}
                        aria-label={t('previewActions.downloadImage')}
                        disabled={!imageAvailable}
                        onClick={onExportImage}
                        className={PRIMARY_BTN_DISABLED}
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
                            className={PRIMARY_BTN_DISABLED}
                        >
                            {exportingSTL ? (
                                <Loader className="w-4 h-4 animate-spin" />
                            ) : (
                                <Download className="w-4 h-4" />
                            )}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-auto min-w-48 p-1 flex flex-col gap-1">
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
                                icon: <ExternalLink className="w-4 h-4 text-muted-foreground" />,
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
            )}

            {mode === '2d' && hasImage && (
                <>
                    <Button
                        size="icon"
                        title={t('previewActions.toggleCheckerboard')}
                        aria-label={t('previewActions.toggleCheckerboard')}
                        onClick={onToggleCheckerboard}
                        className={PRIMARY_BTN}
                    >
                        <Grid3x3 className="w-4 h-4" />
                    </Button>
                    <Button
                        ref={pickFileButtonRef}
                        size="icon"
                        title={t('previewActions.chooseFile')}
                        aria-label={t('previewActions.chooseFile')}
                        onClick={onPickFile}
                        disabled={pickFileDisabled}
                        className={PRIMARY_BTN_DISABLED}
                    >
                        <Upload className="w-4 h-4" />
                    </Button>
                    <Button
                        size="icon"
                        title={t('previewActions.removeImage')}
                        aria-label={t('previewActions.removeImage')}
                        onClick={onClear}
                        disabled={!imageAvailable || isCropMode}
                        className={`${DESTRUCTIVE_BTN} disabled:opacity-50 disabled:cursor-not-allowed`}
                    >
                        <Trash2 className="w-4 h-4" />
                    </Button>
                </>
            )}
            {showShapeEdgeTools && shapeEdgeTool && shapeEdgeOptions && (
                <div className="w-full flex justify-end">{shapeEdgeOptions}</div>
            )}
            {showTouchUpTools && touchUpTool && imageAvailable && (
                <div className="w-full flex justify-end">
                    <div
                        className="flex items-center gap-2 p-2 rounded-md border border-border/40 bg-card shadow-md"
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
                                    min={1}
                                    max={64}
                                    ariaLabel={t('previewActions.brushSize')}
                                    badge={t('previewActions.pixelSize', {
                                        size: touchUpBrushSize,
                                    })}
                                    onChange={onTouchUpBrushSizeChange}
                                />
                            )}
                        {touchUpTool === 'text' && onTouchUpTextSizeChange && (
                            <PixelSizeSlider
                                value={touchUpTextSize}
                                min={6}
                                max={128}
                                ariaLabel={t('previewActions.textSize')}
                                badge={t('previewActions.pixelSize', { size: touchUpTextSize })}
                                onChange={onTouchUpTextSizeChange}
                            />
                        )}
                        <span className="text-xs text-muted-foreground whitespace-nowrap">
                            {touchUpHints[touchUpTool]}
                        </span>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PreviewActions;
