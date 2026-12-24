import { useEffect, useMemo, useRef, useState } from 'react';
import * as Slider from '@radix-ui/react-slider';
import { useTranslation } from 'react-i18next';
import { Check, Loader, SlidersHorizontal } from 'lucide-react';
import {
    MAX_THRESHOLD_COLORS,
    MIN_THRESHOLD_COLORS,
    brightnessHistogram,
    evenThresholds,
    resizeBandColors,
    seedThresholdColors,
    sortByBrightness,
} from '../lib/thresholds';
import { toHex6 } from '../lib/colorUtils';
import { useScrollableTouch } from '../hooks/useScrollableTouch';
import { useThresholdPreview, type ThresholdRenderer } from '../hooks/useThresholdPreview';
import { useThresholdSession, type ThresholdSessionError } from '../hooks/useThresholdSession';
import type { ThresholdCapture } from '../types';
import type { HistoryOp } from '../lib/historySteps';
import { ToolRow } from '@/components/ToolsCard';
import { paletteDisplayName } from '@/lib/paletteNames';
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { CornerClose } from '@/components/ui/corner-close';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    disabled: boolean;
    imageSrc: string | null;
    imageLoading: boolean;
    /** Nontransparent image colors; seed the bands when the image is already reduced. */
    imageColors: string[];
    imageColorsLoading: boolean;
    capture: (signal: AbortSignal) => Promise<ThresholdCapture | null>;
    palettes: { id: string; label: string; colors: string[] }[];
    render: ThresholdRenderer;
    onApply: (image: Blob, op: HistoryOp) => boolean;
}

const ERROR_KEYS: Record<ThresholdSessionError, string> = {
    busy: 'threshold.errorBusy',
    capture: 'threshold.errorCapture',
    render: 'threshold.error',
};

/**
 * An integer field that keeps an out-of-range draft visible and marks it invalid. With
 * `commitTyped`, typed text stays a draft until Enter or blur, so the intermediate "3" of "32"
 * is never applied; the stepper buttons and arrow keys still commit at once.
 */
function BoundedNumberInput({
    id,
    label,
    min,
    max,
    value,
    onChange,
    commitTyped = false,
}: {
    id: string;
    label: string;
    min: number;
    max: number;
    value: number;
    onChange: (value: number) => void;
    commitTyped?: boolean;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    const valid = (next: number) => Number.isInteger(next) && next >= min && next <= max;
    const invalid = draft !== null && !valid(Number(draft));
    const commit = (text: string) => {
        const next = text.trim() === '' ? NaN : Number(text);
        if (valid(next) && next !== value) onChange(next);
    };
    return (
        <Input
            id={id}
            type="number"
            aria-label={label}
            aria-invalid={invalid}
            className="h-8 w-20 aria-[invalid=true]:border-destructive"
            min={min}
            max={max}
            step={1}
            value={draft ?? value}
            onBlur={() => {
                if (commitTyped && draft !== null) commit(draft);
                setDraft(null);
            }}
            onKeyDown={(event) => {
                if (!commitTyped || event.key !== 'Enter' || draft === null) return;
                commit(draft);
                setDraft(null);
            }}
            onChange={(event) => {
                const text = event.currentTarget.value;
                // Typing, deleting and pasting carry an inputType; stepping does not, except in
                // Firefox, which calls it a replacement.
                const { inputType } = event.nativeEvent as InputEvent;
                const typed = !!inputType && inputType !== 'insertReplacementText';
                if (commitTyped && typed) {
                    setDraft(text);
                    return;
                }
                setDraft(commitTyped ? null : text);
                commit(text);
            }}
        />
    );
}

/** A band color: a swatch that opens the shared picker, plus a hex field. */
function BandColorField({
    index,
    color,
    imageColors,
    onChange,
}: {
    index: number;
    color: string;
    imageColors: readonly string[];
    onChange: (hex: string) => void;
}) {
    const { t } = useTranslation('workspace');
    const [draft, setDraft] = useState<string | null>(null);
    const label = t('threshold.color', { n: index + 1 });
    const commit = (text: string) => {
        setDraft(text);
        const hex = /^#?[0-9a-f]{6}$/i.test(text.trim()) ? toHex6(text) : null;
        if (hex) onChange(hex);
    };
    return (
        <div className="flex items-center gap-2">
            <Popover>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        aria-label={t('threshold.pickColor', { n: index + 1 })}
                        className="h-7 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-border shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        style={{ backgroundColor: color }}
                    />
                </PopoverTrigger>
                <PopoverContent className="w-auto p-3" align="start">
                    <HexColorPickerBody
                        title={label}
                        color={draft ?? color.toLowerCase()}
                        pickerColor={color}
                        onPickerChange={(hex) => {
                            setDraft(null);
                            onChange(hex.toUpperCase());
                        }}
                        onHexChange={commit}
                        hexLabel={t('previewActions.hex')}
                        paletteColors={imageColors}
                        paletteLabel={t('previewActions.imageColors')}
                        paletteChipLabel={(hex) => t('previewActions.useColor', { color: hex })}
                    />
                </PopoverContent>
            </Popover>
            <Input
                aria-label={label}
                aria-invalid={draft !== null && !/^#?[0-9a-f]{6}$/i.test(draft.trim())}
                className="h-8 w-24 font-mono text-xs aria-[invalid=true]:border-destructive"
                // Hex codes read lowercase everywhere in the app; the stored value is unchanged.
                value={draft ?? color.toLowerCase()}
                onChange={(event) => commit(event.target.value)}
                onBlur={() => setDraft(null)}
            />
        </div>
    );
}

/**
 * The image's brightness curve on the slider's own scale, with a line at each boundary. A pixel
 * on a boundary joins the brighter band, so the column of brightness n starts at position n.
 */
function BrightnessCurve({
    source,
    boundaries,
}: {
    source: HTMLCanvasElement | null;
    boundaries: readonly number[];
}) {
    const path = useMemo(() => {
        const context = source?.getContext('2d');
        if (!source || !context) return '';
        const counts = brightnessHistogram(
            context.getImageData(0, 0, source.width, source.height).data
        );
        // Square roots keep small peaks visible next to one large background color.
        const top = Math.sqrt(counts.reduce((max, count) => Math.max(max, count), 1));
        const columns = Array.from(counts, (count) => {
            const y = Math.round((1 - Math.sqrt(count) / top) * 1000) / 1000;
            return `V${y}h1`;
        });
        return `M0 1${columns.join('')}V1Z`;
    }, [source]);
    return (
        <svg
            aria-hidden
            data-testid="threshold-curve"
            viewBox="1 0 254 1"
            preserveAspectRatio="none"
            className="absolute inset-x-2.5 bottom-full h-12 w-[calc(100%-1.25rem)] overflow-visible pb-0.5"
        >
            {/* Takes clicks above the curve too: the slider moves the nearest triangle. */}
            <rect width="256" height="1" fill="transparent" />
            <path d={path} className="fill-muted-foreground/50" />
            {boundaries.map((value, i) => (
                <line
                    key={i}
                    x1={value}
                    x2={value}
                    y2="1"
                    vectorEffect="non-scaling-stroke"
                    className="stroke-foreground/60"
                />
            ))}
        </svg>
    );
}

export default function ThresholdPanel({
    open,
    onOpenChange,
    disabled,
    imageSrc,
    imageLoading,
    imageColors,
    imageColorsLoading,
    capture,
    palettes,
    render,
    onApply,
}: Props) {
    const { t } = useTranslation('workspace');
    const [colors, setColors] = useState<string[]>(() => seedThresholdColors([]));
    const [boundaries, setBoundaries] = useState(() => evenThresholds(colors.length));
    const [original, setOriginal] = useState(false);
    const [slider, setSlider] = useState<HTMLElement | null>(null);
    useScrollableTouch(slider);
    const canvas = useRef<HTMLCanvasElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const blocked = disabled || imageLoading;
    const close = () => onOpenChange(false);
    const session = useThresholdSession({
        open,
        imageSrc,
        blocked,
        capture,
        render,
        onApply,
        onClose: close,
    });
    const bands = useMemo(() => ({ boundaries, colors }), [boundaries, colors]);
    const { frame, error: previewError } = useThresholdPreview(
        open && !blocked ? session.source : null,
        bands,
        render
    );
    const choosablePalettes = palettes.filter(
        (p) => p.colors.length >= MIN_THRESHOLD_COLORS && p.colors.length <= MAX_THRESHOLD_COLORS
    );
    const errorKey = session.error
        ? ERROR_KEYS[session.error]
        : previewError
          ? ERROR_KEYS.render
          : null;

    // A crop, processing run or removed image ends the session.
    useEffect(() => {
        if (open && (disabled || !imageSrc)) onOpenChange(false);
    }, [open, disabled, imageSrc, onOpenChange]);

    useEffect(() => {
        const image = original ? session.source : frame;
        const c = canvas.current;
        if (!open || !image || !c) return;
        c.width = image.width;
        c.height = image.height;
        c.getContext('2d')?.drawImage(image, 0, 0);
    }, [open, session.source, frame, original]);

    function replaceColors(next: string[]) {
        setColors(next);
        if (next.length !== colors.length) setBoundaries(evenThresholds(next.length));
    }
    function openEditor() {
        if (blocked || !imageSrc) return;
        // Every session starts evenly spaced, even when the band count is unchanged.
        const seeded = seedThresholdColors(imageColors, imageColorsLoading);
        setColors(seeded);
        setBoundaries(evenThresholds(seeded.length));
        setOriginal(false);
        onOpenChange(true);
    }
    function changeCount(count: number) {
        setColors((prev) => resizeBandColors(prev, count));
        setBoundaries(evenThresholds(count));
    }
    function changeBoundary(index: number, value: number) {
        setBoundaries((prev) => prev.map((boundary, i) => (i === index ? value : boundary)));
    }
    function choosePalette(id: string) {
        const palette = choosablePalettes.find((p) => p.id === id);
        const normalized = palette?.colors.map(toHex6);
        if (!normalized?.every((color): color is string => !!color)) return;
        replaceColors(sortByBrightness(normalized));
    }

    return (
        <>
            <ToolRow
                icon={SlidersHorizontal}
                title={t('threshold.title')}
                description={t('threshold.summary')}
                buttonRef={trigger}
                disabled={!imageSrc || blocked}
                onOpen={openEditor}
                testId="threshold-open"
            />
            <AlertDialog
                open={open}
                onOpenChange={(next) => {
                    if (!next) session.cancel();
                }}
            >
                <AlertDialogContent
                    role="dialog"
                    className="flex max-h-[95vh] w-[min(1100px,95vw)] max-w-none flex-col gap-4 overflow-auto p-5"
                    onEscapeKeyDown={(event) => {
                        event.preventDefault();
                        session.cancel();
                    }}
                    onCloseAutoFocus={(event) => {
                        // The trigger is not a Radix trigger, so return focus explicitly.
                        event.preventDefault();
                        trigger.current?.focus();
                    }}
                >
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t('threshold.title')}</AlertDialogTitle>
                        <AlertDialogDescription>{t('threshold.help')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <fieldset
                        disabled={session.busy || blocked}
                        className="grid min-w-0 gap-6 md:grid-cols-[1fr_300px]"
                    >
                        <div className="min-w-0">
                            <div className="flex h-[min(52vh,550px)] items-center justify-center rounded-md bg-muted">
                                <canvas
                                    ref={canvas}
                                    data-testid="threshold-preview"
                                    className="max-h-full max-w-full object-contain"
                                />
                            </div>
                            <div className="mt-3 flex items-center gap-2">
                                <Switch
                                    id="threshold-show-original"
                                    checked={original}
                                    onCheckedChange={setOriginal}
                                />
                                <Label htmlFor="threshold-show-original">
                                    {t('threshold.original')}
                                </Label>
                            </div>
                            <div className="mt-15 px-3 pb-9">
                                <Slider.Root
                                    ref={setSlider}
                                    min={1}
                                    max={255}
                                    step={1}
                                    minStepsBetweenThumbs={1}
                                    value={boundaries}
                                    onValueChange={setBoundaries}
                                    data-testid="threshold-slider"
                                    className="relative flex h-10 w-full touch-pan-y select-none items-center"
                                >
                                    <BrightnessCurve
                                        source={session.source}
                                        boundaries={boundaries}
                                    />
                                    {/* Radix keeps each thumb inside the track. The first and last
                                        bands extend half a thumb beyond the range of its center. */}
                                    <span
                                        aria-hidden
                                        data-testid="threshold-colors"
                                        className="pointer-events-none absolute inset-x-0 top-0 flex h-[7px] overflow-hidden rounded-sm outline outline-1 -outline-offset-1 outline-border/50"
                                    >
                                        {colors.map((color, i) => (
                                            <span
                                                key={i}
                                                className="basis-0 first:basis-2.5 last:basis-2.5"
                                                style={{
                                                    backgroundColor: color,
                                                    flexGrow:
                                                        (boundaries[i] ?? 255) -
                                                        (boundaries[i - 1] ?? 1),
                                                }}
                                            />
                                        ))}
                                    </span>
                                    <Slider.Track
                                        className="relative h-5 grow rounded border"
                                        style={{
                                            background: 'linear-gradient(to right, #000, #fff)',
                                        }}
                                    />
                                    {boundaries.map((value, i) => (
                                        <Slider.Thumb
                                            key={i}
                                            aria-label={t('threshold.boundary', { n: i + 1 })}
                                            data-testid="threshold-handle"
                                            className="relative block h-10 w-5 cursor-ew-resize rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                                        >
                                            <span
                                                className="absolute left-0 top-5 h-[17px] w-5"
                                                style={{
                                                    filter: 'drop-shadow(0 0 1px white) drop-shadow(0 1px 1px black)',
                                                }}
                                            >
                                                <span
                                                    data-testid="threshold-marker"
                                                    className="block h-full w-full"
                                                    style={{
                                                        clipPath:
                                                            'polygon(50% 0, 100% 100%, 0 100%)',
                                                        background: `linear-gradient(to right, ${colors[i]} 50%, ${colors[i + 1]} 50%)`,
                                                    }}
                                                />
                                            </span>
                                            <span
                                                data-testid="threshold-number"
                                                className="absolute left-1/2 top-[43px] -translate-x-1/2 text-[13px] leading-none font-semibold tabular-nums text-foreground"
                                            >
                                                {value}
                                            </span>
                                        </Slider.Thumb>
                                    ))}
                                </Slider.Root>
                            </div>
                        </div>
                        <div className="max-h-[65vh] space-y-3 overflow-auto pr-1">
                            <div className="space-y-1.5">
                                <Label htmlFor="threshold-palette">{t('threshold.cached')}</Label>
                                <Select value="" onValueChange={choosePalette}>
                                    <SelectTrigger id="threshold-palette">
                                        <SelectValue placeholder={t('threshold.chooseCached')} />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {choosablePalettes.map((p) => (
                                            <SelectItem key={p.id} value={p.id}>
                                                {paletteDisplayName(p, t)} ({p.colors.length})
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <Label htmlFor="threshold-count">{t('threshold.count')}</Label>
                                <BoundedNumberInput
                                    id="threshold-count"
                                    label={t('threshold.count')}
                                    min={MIN_THRESHOLD_COLORS}
                                    max={MAX_THRESHOLD_COLORS}
                                    value={colors.length}
                                    onChange={changeCount}
                                    commitTyped
                                />
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full"
                                onClick={() => setBoundaries(evenThresholds(colors.length))}
                            >
                                {t('threshold.reset')}
                            </Button>
                            {colors.map((color, i) => (
                                // Bands are positional: editing a color never reorders them.
                                <div key={i} className="space-y-2 rounded-md border p-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <BandColorField
                                            index={i}
                                            color={color}
                                            imageColors={imageColors}
                                            onChange={(hex) =>
                                                setColors((prev) =>
                                                    prev.map((c, n) => (n === i ? hex : c))
                                                )
                                            }
                                        />
                                        <span className="font-mono text-xs text-muted-foreground">
                                            {i ? boundaries[i - 1] : 0}–
                                            {i < boundaries.length ? boundaries[i] - 1 : 255}
                                        </span>
                                    </div>
                                    {i < boundaries.length && (
                                        <div className="flex items-center justify-between gap-2 text-sm">
                                            <Label htmlFor={`threshold-boundary-${i}`}>
                                                {t('threshold.boundary', { n: i + 1 })}
                                            </Label>
                                            <BoundedNumberInput
                                                id={`threshold-boundary-${i}`}
                                                label={t('threshold.value', { n: i + 1 })}
                                                min={i ? boundaries[i - 1] + 1 : 1}
                                                max={
                                                    i + 1 < boundaries.length
                                                        ? boundaries[i + 1] - 1
                                                        : 255
                                                }
                                                value={boundaries[i]}
                                                onChange={(value) => changeBoundary(i, value)}
                                            />
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </fieldset>
                    {errorKey && (
                        <p role="alert" className="text-sm text-destructive">
                            {t(errorKey)}
                        </p>
                    )}
                    <AlertDialogFooter>
                        {/* Radix focuses Cancel on open; closing routes through session.cancel. */}
                        <AlertDialogCancel type="button">{t('threshold.cancel')}</AlertDialogCancel>
                        <Button
                            type="button"
                            disabled={!session.source || session.busy || blocked}
                            onClick={() => void session.apply(bands)}
                        >
                            {session.busy ? <Loader className="animate-spin" /> : <Check />}
                            {t(session.busy ? 'threshold.applying' : 'threshold.apply')}
                        </Button>
                    </AlertDialogFooter>
                    <CornerClose onClick={session.cancel} />
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
