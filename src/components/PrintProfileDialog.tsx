import { Fragment, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FileDown, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CornerClose } from '@/components/ui/corner-close';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { InfoTip } from '@/components/ui/info-tip';
import { Input, NumberInput } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { PrintProfileBrim, PrintProfileSettings } from '../types';
import {
    PRINT_PROFILE_BOUNDS,
    PRINT_PROFILE_BRIMS,
    PRINT_PROFILE_NOZZLES,
    readPrintProfileSettings,
} from '../lib/printProfile';
import { BED_SIDE, type PrinterBed } from '../lib/printerBed';
import { readSlicerProject } from '../lib/slicerProjectPresets';
import { formatTrimmed } from '../lib/numberFormat';

type NumberField = Exclude<keyof typeof PRINT_PROFILE_BOUNDS, 'nozzle'>;
const NUMBER_FIELDS = [
    'layerHeight',
    'firstLayerHeight',
    'lineWidth',
    'walls',
    'infill',
    'brimWidth',
] as const satisfies readonly NumberField[];
/** Radix selects cannot hold an empty value. */
const UNSET = 'unset';

const BRIM_KEYS: Record<PrintProfileBrim, string> = {
    auto_brim: 'printProfile.brimAuto',
    outer_only: 'printProfile.brimOuter',
    inner_only: 'printProfile.brimInner',
    outer_and_inner: 'printProfile.brimBoth',
    no_brim: 'printProfile.brimNone',
};

function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
    return (
        <section className="min-w-0 space-y-2">
            <h3 className="flex h-5 items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                {title}
            </h3>
            {children}
        </section>
    );
}

/** A label, its control and a button that gives the setting back to the slicer. */
function Row({
    id,
    label,
    set,
    onClear,
    error,
    children,
}: {
    id: string;
    label: string;
    set: boolean;
    onClear: () => void;
    error?: string;
    children: ReactNode;
}) {
    const { t } = useTranslation('printing');
    const clearLabel = t('printProfile.clear', { setting: label });
    return (
        <div>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_2rem] items-center gap-x-2">
                <label htmlFor={id} className="text-sm">
                    {label}
                </label>
                {children}
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={cn(
                        'h-8 w-8 bg-transparent text-muted-foreground',
                        !set && 'invisible'
                    )}
                    aria-label={clearLabel}
                    title={clearLabel}
                    onClick={onClear}
                >
                    <RotateCcw aria-hidden />
                </Button>
            </div>
            {error && (
                <p id={`${id}-error`} className="mt-1 text-xs text-red-500">
                    {error}
                </p>
            )}
        </div>
    );
}

export interface PrintProfileDraft {
    name: string;
    settings: PrintProfileSettings;
}

/** Edits a print profile (#330), laid out like a slicer's settings. */
export function PrintProfileDialog({
    initial,
    isNew,
    onSave,
    onClose,
}: {
    initial: PrintProfileDraft;
    isNew: boolean;
    /** False when the profile could not be saved; the dialog then stays open. */
    onSave: (draft: PrintProfileDraft) => boolean;
    onClose: () => void;
}) {
    const { t, i18n } = useTranslation('printing');
    const id = useId();
    const [name, setName] = useState(initial.name);
    const [settings, setSettings] = useState(initial.settings);
    const [numbers, setNumbers] = useState(() => numberTexts(initial.settings));
    const [bed, setBed] = useState(() => bedTexts(initial.settings));
    const [checked, setChecked] = useState(false);
    const [reading, setReading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const nameRef = useRef<HTMLInputElement>(null);

    const set = (changes: Partial<PrintProfileSettings>) =>
        setSettings((current) => ({ ...current, ...changes }));
    const formatNumber = (value: number) => formatTrimmed(value, 3, i18n.resolvedLanguage);

    const numberError = (key: NumberField): string | undefined => {
        const text = numbers[key].trim();
        if (!text) return undefined;
        const [min, max] = PRINT_PROFILE_BOUNDS[key];
        const value = Number(text);
        if (!(value >= min)) return t('runtime.minimumValue', { minimum: formatNumber(min) });
        if (value > max) return t('runtime.maximumValue', { maximum: formatNumber(max) });
        return undefined;
    };

    const readProject = async (file: File) => {
        setReading(true);
        setError(null);
        try {
            const project = await readSlicerProject(file);
            // A printer with different nozzles has no single size, so an earlier one goes.
            set({ nozzle: undefined, ...project.settings });
            setBed(bedTexts(project.settings));
            setNumbers((current) => ({ ...current, ...presentNumbers(project.settings) }));
            setName((current) => current.trim() || project.name);
        } catch (failure) {
            setError(
                failure instanceof Error && failure.message === 'noPreset'
                    ? t('printProfile.readNoPreset')
                    : t('printProfile.readFailed')
            );
        } finally {
            setReading(false);
        }
    };

    const bedProblem = (side: keyof PrinterBed): string | undefined => {
        const text = bed[side].trim();
        if (!text) return undefined;
        const [min, max] = BED_SIDE;
        const value = Number(text);
        if (!(value >= min)) return t('runtime.minimumValue', { minimum: formatNumber(min) });
        if (value > max) return t('runtime.maximumValue', { maximum: formatNumber(max) });
        return undefined;
    };
    const bedError = bedProblem('width') ?? bedProblem('depth');

    const submit = (event: FormEvent) => {
        event.preventDefault();
        // The form is inside the app's own; only this one saves.
        event.stopPropagation();
        setChecked(true);
        if (!name.trim()) {
            nameRef.current?.focus();
            return;
        }
        const invalid = NUMBER_FIELDS.find(numberError);
        if (invalid) {
            document.getElementById(`${id}-${invalid}`)?.focus();
            return;
        }
        if (bedError) {
            const side = bedProblem('width') ? 'width' : 'depth';
            document.getElementById(`${id}-bed-${side}`)?.focus();
            return;
        }
        const typed = Object.fromEntries(
            NUMBER_FIELDS.map((key) => [
                key,
                numbers[key].trim() ? Number(numbers[key]) : undefined,
            ])
        );
        const saved = onSave({
            name: name.trim(),
            settings: readPrintProfileSettings({
                ...settings,
                ...typed,
                // One side is enough for a square bed.
                bed: {
                    width: Number(bed.width.trim() || bed.depth),
                    depth: Number(bed.depth.trim() || bed.width),
                },
            }),
        });
        if (saved) onClose();
        else setError(t('messages:printProfiles.saveFailed'));
    };

    const numberRow = (key: NumberField, label: string, unit: string, step: number) => {
        const problem = numberError(key);
        const [min, max] = PRINT_PROFILE_BOUNDS[key];
        return (
            <Row
                id={`${id}-${key}`}
                label={label}
                set={numbers[key].trim() !== ''}
                onClear={() => setNumbers((current) => ({ ...current, [key]: '' }))}
                error={problem}
            >
                <span className="relative block">
                    <NumberInput
                        id={`${id}-${key}`}
                        data-testid={`print-profile-${key}`}
                        value={numbers[key]}
                        min={min}
                        max={max}
                        step={step}
                        placeholder={t('printProfile.fromSlicer')}
                        aria-invalid={problem ? true : undefined}
                        aria-describedby={problem ? `${id}-${key}-error` : undefined}
                        className={cn(
                            unit && 'pr-10',
                            problem && 'border-red-500 focus-visible:ring-red-500'
                        )}
                        onChange={(event) =>
                            setNumbers((current) => ({ ...current, [key]: event.target.value }))
                        }
                    />
                    {unit && (
                        <span
                            aria-hidden
                            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground"
                        >
                            {unit}
                        </span>
                    )}
                </span>
            </Row>
        );
    };

    const selectRow = (
        key: string,
        label: string,
        value: string | undefined,
        options: readonly (readonly [value: string, label: string])[],
        onChange: (value: string | undefined) => void
    ) => (
        <Row
            id={`${id}-${key}`}
            label={label}
            set={value !== undefined}
            onClear={() => onChange(undefined)}
        >
            <Select
                value={value ?? UNSET}
                onValueChange={(next) => onChange(next === UNSET ? undefined : next)}
            >
                <SelectTrigger
                    id={`${id}-${key}`}
                    data-testid={`print-profile-${key}`}
                    className={cn('min-w-0', value === undefined && 'text-muted-foreground')}
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={UNSET}>{t('printProfile.fromSlicer')}</SelectItem>
                    {options.map(([option, text]) => (
                        <SelectItem key={option} value={option}>
                            {text}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Row>
    );

    const { slicer } = settings;
    const nozzles = [...new Set([...PRINT_PROFILE_NOZZLES, settings.nozzle ?? 0.4])].sort(
        (a, b) => a - b
    );
    const clearBedLabel = t('printProfile.clear', { setting: t('printProfile.bed') });
    const nameMissing = checked && !name.trim();

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                className="max-h-[90dvh] max-w-3xl overflow-y-auto"
                data-testid="print-profile-dialog"
                onOpenAutoFocus={(event) => {
                    if (isNew) return;
                    // Editing starts from the settings, not from a selected name.
                    event.preventDefault();
                    (event.currentTarget as HTMLElement).focus();
                }}
            >
                <form className="grid gap-5" onSubmit={submit} noValidate>
                    <DialogHeader className="space-y-0">
                        <DialogTitle>
                            {t(isNew ? 'printProfile.newTitle' : 'printProfile.editTitle')}
                        </DialogTitle>
                        <DialogDescription className="sr-only">
                            {t('printProfile.description')}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                            ref={nameRef}
                            data-testid="print-profile-name"
                            aria-label={t('printProfile.name')}
                            placeholder={t('printProfile.name')}
                            value={name}
                            maxLength={256}
                            aria-invalid={nameMissing || undefined}
                            className={cn(
                                'min-w-0 shrink-0 sm:flex-1',
                                nameMissing && 'border-red-500 focus-visible:ring-red-500'
                            )}
                            onChange={(event) => setName(event.target.value)}
                        />
                        <Button
                            type="button"
                            variant="outline"
                            className="shrink-0"
                            disabled={reading}
                            title={t('printProfile.readHint')}
                            data-testid="print-profile-read"
                            onClick={() => fileRef.current?.click()}
                        >
                            {reading ? (
                                <Loader2 className="animate-spin" aria-hidden />
                            ) : (
                                <FileDown aria-hidden />
                            )}
                            {t('printProfile.read')}
                        </Button>
                        <input
                            ref={fileRef}
                            type="file"
                            accept=".3mf"
                            className="hidden"
                            data-testid="print-profile-read-input"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = '';
                                if (file) void readProject(file);
                            }}
                        />
                    </div>
                    {error && (
                        <p role="alert" className="-mt-2 text-sm text-destructive">
                            {error}
                        </p>
                    )}

                    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                        <Section
                            title={
                                <>
                                    {t('printProfile.slicerPresets')}
                                    <InfoTip
                                        label={t('printProfile.aboutPresets')}
                                        guide="3d-mode#print-profiles"
                                    >
                                        {t('printProfile.presetsHelp')}
                                    </InfoTip>
                                </>
                            }
                        >
                            {(['printer', 'process'] as const).map((kind) => (
                                <div
                                    key={kind}
                                    className="grid grid-cols-[4.5rem_minmax(0,1fr)_2rem] items-center gap-x-2"
                                >
                                    <span className="text-sm">{t(`printProfile.${kind}`)}</span>
                                    <span
                                        className={cn(
                                            'flex h-9 min-w-0 items-center rounded-md border border-input bg-muted/30 px-3 text-sm',
                                            !slicer && 'text-muted-foreground'
                                        )}
                                        title={slicer?.[kind].name}
                                        data-testid={`print-profile-${kind}`}
                                    >
                                        <span className="truncate">
                                            {slicer?.[kind].name ?? t('printProfile.none')}
                                        </span>
                                    </span>
                                    {kind === 'printer' ? (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className={cn(
                                                'h-8 w-8 bg-transparent text-muted-foreground',
                                                !slicer && 'invisible'
                                            )}
                                            aria-label={t('printProfile.clearPresets')}
                                            title={t('printProfile.clearPresets')}
                                            onClick={() => set({ slicer: undefined })}
                                        >
                                            <RotateCcw aria-hidden />
                                        </Button>
                                    ) : null}
                                </div>
                            ))}
                            <div>
                                <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_2rem] items-center gap-x-2">
                                    <span className="text-sm">{t('printProfile.bed')}</span>
                                    <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                                        {(['width', 'depth'] as const).map((side) => {
                                            const label =
                                                side === 'width'
                                                    ? t('printProfile.bedWidth')
                                                    : t('printProfile.bedDepth');
                                            const problem = bedProblem(side);
                                            return (
                                                <Fragment key={side}>
                                                    {side === 'depth' && <span aria-hidden>×</span>}
                                                    <NumberInput
                                                        id={`${id}-bed-${side}`}
                                                        data-testid={`print-profile-bed-${side}`}
                                                        aria-label={label}
                                                        title={label}
                                                        value={bed[side]}
                                                        min={BED_SIDE[0]}
                                                        max={BED_SIDE[1]}
                                                        step={1}
                                                        placeholder={
                                                            bed[
                                                                side === 'width' ? 'depth' : 'width'
                                                            ]
                                                        }
                                                        aria-invalid={problem ? true : undefined}
                                                        aria-describedby={
                                                            problem ? `${id}-bed-error` : undefined
                                                        }
                                                        className={cn(
                                                            'min-w-0 flex-1 text-foreground',
                                                            problem &&
                                                                'border-red-500 focus-visible:ring-red-500'
                                                        )}
                                                        onChange={(event) =>
                                                            setBed((current) => ({
                                                                ...current,
                                                                [side]: event.target.value,
                                                            }))
                                                        }
                                                    />
                                                </Fragment>
                                            );
                                        })}
                                        <span aria-hidden>mm</span>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className={cn(
                                            'h-8 w-8 bg-transparent text-muted-foreground',
                                            !bed.width && !bed.depth && 'invisible'
                                        )}
                                        aria-label={clearBedLabel}
                                        title={clearBedLabel}
                                        onClick={() => setBed({ width: '', depth: '' })}
                                    >
                                        <RotateCcw aria-hidden />
                                    </Button>
                                </div>
                                {bedError && (
                                    <p id={`${id}-bed-error`} className="mt-1 text-xs text-red-500">
                                        {bedError}
                                    </p>
                                )}
                            </div>
                        </Section>

                        <Section title={t('printProfile.quality')}>
                            {selectRow(
                                'nozzle',
                                t('printProfile.nozzle'),
                                settings.nozzle?.toString(),
                                nozzles.map((size) => [
                                    size.toString(),
                                    t('printProfile.millimeters', { value: formatNumber(size) }),
                                ]),
                                (value) =>
                                    set({ nozzle: value === undefined ? undefined : Number(value) })
                            )}
                            {numberRow('layerHeight', t('printProfile.layerHeight'), 'mm', 0.04)}
                            {numberRow(
                                'firstLayerHeight',
                                t('printProfile.firstLayerHeight'),
                                'mm',
                                0.04
                            )}
                            {numberRow('lineWidth', t('printProfile.lineWidth'), 'mm', 0.01)}
                        </Section>

                        <Section title={t('printProfile.strength')}>
                            {numberRow('walls', t('printProfile.walls'), '', 1)}
                            {numberRow('infill', t('printProfile.infill'), '%', 5)}
                        </Section>

                        <Section title={t('printProfile.adhesion')}>
                            {selectRow(
                                'brim',
                                t('printProfile.brim'),
                                settings.brim,
                                PRINT_PROFILE_BRIMS.map((type) => [type, t(BRIM_KEYS[type])]),
                                (value) => set({ brim: value as PrintProfileBrim | undefined })
                            )}
                            {numberRow('brimWidth', t('printProfile.brimWidth'), 'mm', 1)}
                            {selectRow(
                                'primeTower',
                                t('printProfile.primeTower'),
                                settings.primeTower === undefined
                                    ? undefined
                                    : settings.primeTower
                                      ? 'on'
                                      : 'off',
                                [
                                    ['on', t('printProfile.on')],
                                    ['off', t('printProfile.off')],
                                ],
                                (value) =>
                                    set({
                                        primeTower:
                                            value === undefined ? undefined : value === 'on',
                                    })
                            )}
                        </Section>
                    </div>

                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            {t('printProfile.cancel')}
                        </Button>
                        <Button
                            type="submit"
                            disabled={reading}
                            data-testid="print-profile-save-dialog"
                        >
                            {t('printProfile.save')}
                        </Button>
                    </DialogFooter>
                </form>
                <CornerClose kind="dialog" />
            </DialogContent>
        </Dialog>
    );
}

function presentNumbers(settings: PrintProfileSettings) {
    return Object.fromEntries(
        NUMBER_FIELDS.filter((key) => settings[key] !== undefined).map((key) => [
            key,
            String(settings[key]),
        ])
    );
}

function bedTexts({ bed }: PrintProfileSettings): Record<keyof PrinterBed, string> {
    return { width: bed ? String(bed.width) : '', depth: bed ? String(bed.depth) : '' };
}

function numberTexts(settings: PrintProfileSettings) {
    return {
        ...Object.fromEntries(NUMBER_FIELDS.map((key) => [key, ''])),
        ...presentNumbers(settings),
    } as Record<NumberField, string>;
}
