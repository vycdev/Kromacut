import { useTranslation } from 'react-i18next';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { applyAdjustments, type Adjustments } from '@/lib/applyAdjustments';
import { formatHexRgb, parseHexRgb } from '@/lib/colorSpace';
import {
    IMAGE_STYLE_IDS,
    STYLE_STRENGTH_MAX,
    withImageStyle,
    type ImageStyleId,
    type StyleColors,
} from '@/lib/imageStyles';

const THUMB_WIDTH = 240;
const THUMB_HEIGHT = 160;

/** The middle of the image, filling one thumbnail. */
function thumbnailPixels(image: HTMLCanvasElement): ImageData | null {
    const canvas = document.createElement('canvas');
    canvas.width = THUMB_WIDTH;
    canvas.height = THUMB_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const scale = Math.max(THUMB_WIDTH / image.width, THUMB_HEIGHT / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    ctx.drawImage(image, (THUMB_WIDTH - width) / 2, (THUMB_HEIGHT - height) / 2, width, height);
    return ctx.getImageData(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
}

/** Runs `work` once the browser is idle, so loading an image is never held up by it. */
function whenIdle(work: () => void): () => void {
    if (typeof requestIdleCallback === 'function') {
        const id = requestIdleCallback(work, { timeout: 2000 });
        return () => cancelIdleCallback(id);
    }
    const id = setTimeout(work, 200);
    return () => clearTimeout(id);
}

const Thumbnail = React.memo(
    ({ pixels, adjustments }: { pixels: ImageData | null; adjustments: Adjustments }) => {
        const ref = useRef<HTMLCanvasElement>(null);
        const key = JSON.stringify(adjustments);
        useEffect(() => {
            const ctx = ref.current?.getContext('2d');
            if (!ctx) return;
            if (pixels) ctx.putImageData(applyAdjustments(pixels, JSON.parse(key)), 0, 0);
            else ctx.clearRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
        }, [pixels, key]);
        return (
            <canvas
                ref={ref}
                aria-hidden
                width={THUMB_WIDTH}
                height={THUMB_HEIGHT}
                className="block w-full rounded-md bg-muted"
            />
        );
    }
);
Thumbnail.displayName = 'Thumbnail';

interface StylePresetsProps {
    /** The image before adjustments; its middle fills the thumbnails. */
    image: HTMLCanvasElement | null;
    /** The applied slider positions, which the thumbnails show too. */
    adjustments: Adjustments;
    active: ImageStyleId | null;
    colors: StyleColors;
    disabled?: boolean;
    /** The chosen style, or null when the active one is clicked again. */
    onChoose: (id: ImageStyleId | null) => void;
}

/** The style presets, each shown on the image itself. */
export const StylePresets: React.FC<StylePresetsProps> = ({
    image,
    adjustments,
    active,
    colors,
    disabled,
    onChoose,
}) => {
    const { t } = useTranslation('workspace');
    const [pixels, setPixels] = useState<ImageData | null>(null);
    useEffect(() => {
        if (!image) {
            setPixels(null);
            return;
        }
        return whenIdle(() => setPixels(thumbnailPixels(image)));
    }, [image]);
    const looks = useMemo(
        () =>
            IMAGE_STYLE_IDS.map((id) => ({
                id,
                values: withImageStyle(adjustments, { id, strength: STYLE_STRENGTH_MAX, colors }),
            })),
        [adjustments, colors]
    );
    return (
        <div
            role="group"
            aria-label={t('adjustmentsPanel.group.style')}
            className="col-span-3 grid grid-cols-3 items-start gap-2 p-0.5"
        >
            {looks.map(({ id, values }) => {
                const pressed = id === active;
                return (
                    <button
                        key={id}
                        type="button"
                        aria-pressed={pressed}
                        disabled={disabled}
                        onClick={() => onChoose(pressed ? null : id)}
                        data-testid={`style-preset-${id}`}
                        className={cn(
                            'group min-w-0 cursor-pointer rounded-md text-center text-xs leading-tight outline-none disabled:cursor-not-allowed disabled:opacity-50',
                            pressed
                                ? 'font-semibold text-primary'
                                : 'text-muted-foreground hover:text-foreground'
                        )}
                    >
                        <span
                            className={cn(
                                'block rounded-md ring-1 transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-ring',
                                pressed ? 'ring-2 ring-primary' : 'ring-border'
                            )}
                        >
                            <Thumbnail pixels={pixels} adjustments={values} />
                        </span>
                        <span className="mt-1.5 block break-words hyphens-auto">
                            {t(`adjustmentsPanel.style.${id}`)}
                        </span>
                    </button>
                );
            })}
        </div>
    );
};

const normalizeHex = (value: string) => {
    const rgb = parseHexRgb(value);
    return rgb && formatHexRgb(...rgb);
};

function ColorButton({
    label,
    color,
    disabled,
    testId,
    onChange,
    onDone,
}: {
    label: string;
    color: string;
    disabled?: boolean;
    testId: string;
    onChange: (hex: string) => void;
    onDone: () => void;
}) {
    const { t } = useTranslation('workspace');
    const [draft, setDraft] = useState(color);
    const change = (value: string) => {
        setDraft(value);
        // A short `#rgb` may still be on its way to six digits.
        const hex = value.replace('#', '').trim().length === 6 ? normalizeHex(value) : null;
        if (hex && hex !== color) onChange(hex);
    };
    const close = () => {
        const hex = normalizeHex(draft);
        if (hex && hex !== color) onChange(hex);
        onDone();
    };
    return (
        <Popover onOpenChange={(open) => (open ? setDraft(color) : close())}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    className="h-8 min-w-0 flex-1 justify-start gap-2 px-2 text-xs font-normal"
                    disabled={disabled}
                    title={color}
                    aria-label={`${label}: ${color}`}
                    data-testid={testId}
                >
                    <span
                        className="size-4 flex-shrink-0 rounded-sm border border-border"
                        style={{ backgroundColor: color }}
                    />
                    <span className="truncate">{label}</span>
                </Button>
            </PopoverTrigger>
            <PopoverContent
                className="w-auto p-3"
                align="start"
                onEscapeKeyDown={(event) => event.stopPropagation()}
            >
                <HexColorPickerBody
                    title={label}
                    color={draft}
                    pickerColor={normalizeHex(draft) ?? color}
                    onPickerChange={change}
                    onHexChange={change}
                    hexLabel={t('previewActions.hex')}
                    hexTestId={`${testId}-hex`}
                />
            </PopoverContent>
        </Popover>
    );
}

/** The two colors of the Two colors style, with a button to swap them. */
export const StyleColorPickers: React.FC<{
    colors: StyleColors;
    disabled?: boolean;
    onChange: (colors: StyleColors) => void;
    /** A picker closed. */
    onDone: () => void;
}> = ({ colors, disabled, onChange, onDone }) => {
    const { t } = useTranslation('workspace');
    const swap = t('adjustmentsPanel.styleSwap');
    return (
        <div className="col-span-3 flex items-center gap-2 px-0.5 pt-1">
            <ColorButton
                label={t('adjustmentsPanel.styleDark')}
                color={colors.dark}
                disabled={disabled}
                testId="style-dark"
                onChange={(dark) => onChange({ ...colors, dark })}
                onDone={onDone}
            />
            <Button
                type="button"
                size="icon"
                variant="outline"
                className="size-8 flex-shrink-0"
                disabled={disabled}
                title={swap}
                aria-label={swap}
                onClick={() => onChange({ dark: colors.light, light: colors.dark })}
                data-testid="style-swap"
            >
                <ArrowLeftRight className="size-3.5" />
            </Button>
            <ColorButton
                label={t('adjustmentsPanel.styleLight')}
                color={colors.light}
                disabled={disabled}
                testId="style-light"
                onChange={(light) => onChange({ ...colors, light })}
                onDone={onDone}
            />
        </div>
    );
};
