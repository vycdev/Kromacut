import { useState } from 'react';
import { ChevronDown, Grid3x3, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { InfoTip } from '@/components/ui/info-tip';
import { NumberInput } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { BED_SIDE, COMMON_BEDS, placeOnBed, type PrinterBed } from '../lib/printerBed';
import { cn } from '../lib/utils';

const bedSize = ({ width, depth }: PrinterBed) => `${width} × ${depth} mm`;
const isPreset = (bed: PrinterBed, preset: PrinterBed) =>
    !bed.custom && bed.width === preset.width && bed.depth === preset.depth;

function BedSide({
    label,
    value,
    onChange,
}: {
    label: string;
    value: number;
    onChange: (value: number) => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    const typed = draft === null ? NaN : Number.parseFloat(draft);
    const invalid = draft !== null && !(typed >= BED_SIDE.min && typed <= BED_SIDE.max);
    return (
        <NumberInput
            value={draft ?? value}
            min={BED_SIDE.min}
            max={BED_SIDE.max}
            step={1}
            aria-label={label}
            title={label}
            aria-invalid={invalid || undefined}
            className="h-8 w-16 px-2 text-sm tabular-nums aria-[invalid=true]:border-destructive"
            onChange={(event) => {
                setDraft(event.target.value);
                const next = Number.parseFloat(event.target.value);
                if (next >= BED_SIDE.min && next <= BED_SIDE.max) onChange(next);
            }}
            onBlur={() => {
                if (invalid && Number.isFinite(typed))
                    onChange(Math.max(BED_SIDE.min, Math.min(BED_SIDE.max, typed)));
                setDraft(null);
            }}
        />
    );
}

/**
 * The size of the user's print bed, for the preview only. The chip names the bed and says when
 * the print is too big for it.
 */
export default function PrinterBedMenu({
    bed,
    onChange,
    model,
}: {
    bed: PrinterBed | null;
    onChange: (bed: PrinterBed | null) => void;
    /** Width and depth of the built print in mm. */
    model: { width: number; depth: number };
}) {
    const { t } = useTranslation('printing');
    const tooBig = bed !== null && !placeOnBed(model.width, model.depth, bed).fits;
    const Icon = tooBig ? TriangleAlert : Grid3x3;
    const option = (
        key: string,
        checked: boolean,
        pick: () => void,
        text: string,
        printers?: string
    ) => (
        <label
            key={key}
            className={cn(
                'flex min-h-8 cursor-pointer items-center gap-3 rounded-sm px-2 text-sm transition-colors focus-within:ring-1 focus-within:ring-ring',
                checked ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-accent'
            )}
        >
            <input
                type="radio"
                name="printer-bed"
                checked={checked}
                onChange={pick}
                className="sr-only"
                data-testid={`printer-bed-${key}`}
            />
            <span className="shrink-0 tabular-nums">{text}</span>
            {printers && (
                <span className="ml-auto text-right text-xs text-muted-foreground">{printers}</span>
            )}
        </label>
    );
    const custom = bed?.custom ? bed : null;
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    title={t('threeDView.printBed')}
                    data-testid="printer-bed"
                    className={cn(
                        'flex h-6 cursor-pointer items-center gap-1 rounded-full bg-background/85 px-2 text-xs font-medium tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                        tooBig ? 'text-foreground' : 'text-muted-foreground'
                    )}
                >
                    <Icon className="size-3.5 shrink-0" aria-hidden />
                    {bed === null
                        ? t('threeDView.printBed')
                        : tooBig
                          ? t('threeDView.tooBigForBed', { size: bedSize(bed) })
                          : bedSize(bed)}
                    <ChevronDown className="size-3 opacity-70" aria-hidden />
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                collisionPadding={8}
                aria-label={t('threeDView.printBed')}
                className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto p-2"
            >
                <div className="flex items-center gap-1 px-2 pb-1 text-sm font-semibold">
                    {t('threeDView.printBed')}
                    <InfoTip label={t('threeDView.aboutPrintBed')}>
                        {t('threeDView.printBedTip')}
                    </InfoTip>
                </div>
                <div
                    role="radiogroup"
                    aria-label={t('threeDView.printBed')}
                    className="grid gap-0.5"
                >
                    {option(
                        'automatic',
                        bed === null,
                        () => onChange(null),
                        t('threeDView.bedAutomatic')
                    )}
                    {COMMON_BEDS.map(({ printers, ...preset }) =>
                        option(
                            `${preset.width}x${preset.depth}`,
                            bed !== null && isPreset(bed, preset),
                            () => onChange(preset),
                            bedSize(preset),
                            printers
                        )
                    )}
                    <div className="flex min-h-9 items-center justify-between gap-2">
                        {option(
                            'custom',
                            custom !== null,
                            () =>
                                onChange({
                                    width: bed?.width ?? 200,
                                    depth: bed?.depth ?? 200,
                                    custom: true,
                                }),
                            t('threeDView.bedCustom')
                        )}
                        {custom && (
                            <span className="flex items-center gap-1.5 pr-2 text-xs text-muted-foreground">
                                <BedSide
                                    label={t('threeDView.bedWidth')}
                                    value={custom.width}
                                    onChange={(width) => onChange({ ...custom, width })}
                                />
                                ×
                                <BedSide
                                    label={t('threeDView.bedDepth')}
                                    value={custom.depth}
                                    onChange={(depth) => onChange({ ...custom, depth })}
                                />
                                {'mm'}
                            </span>
                        )}
                    </div>
                </div>
            </PopoverContent>
        </Popover>
    );
}
