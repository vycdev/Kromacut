import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
    ArrowLeft,
    ArrowRightLeft,
    Check,
    Copy,
    Download,
    FileUp,
    Plus,
    Search,
    Trash2,
    Wand2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CornerClose } from '@/components/ui/corner-close';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { UnitInput } from '@/components/ui/unit-input';
import { cn } from '@/lib/utils';
import type { Filament } from '../types';
import { useBuildSettings } from '../hooks/useBuildSettings';
import type { FilamentLibraryState } from '../hooks/useFilamentLibrary';
import { loadAutoPaintPersisted } from '../lib/autoPaintStorage';
import { estimateHidingDistanceFromColor, toHex6 } from '../lib/colorUtils';
import { filamentKey, type LibraryFilament } from '../lib/filamentLibrary';
import { filamentDisplayName } from '../lib/filamentNames';
import { translateMessage } from '../lib/runtimeMessages';
import { ConvertFromTd } from './ConvertFromTd';
import { FilamentSlicerFields } from './FilamentSlicerFields';
import { clampHd, HD_MAX, HD_MIN, hdText } from '../lib/hdField';

/** Same height and border for the buttons beside a field. */
const FIELD_BUTTON = 'h-9 border-input bg-card shadow-sm hover:border-input';

/** Phones swap the list and the details, which hides the focused control; focus the other's. */
function focusWhenShown(find: () => HTMLElement | null | undefined) {
    requestAnimationFrame(() => {
        const target = find();
        if (target?.offsetParent) target.focus();
    });
}

type LibraryEdit = (changes: Partial<Omit<LibraryFilament, 'id'>>) => void;

function Field({ id, label, children }: { id: string; label: ReactNode; children: ReactNode }) {
    return (
        <div className="min-w-0 space-y-1.5">
            <div className="flex h-5 items-center gap-1">
                <Label htmlFor={id} className="text-xs text-muted-foreground">
                    {label}
                </Label>
            </div>
            {children}
        </div>
    );
}

/** A text field that saves when it loses focus or on Enter. */
function CommitInput({
    value,
    placeholder,
    onCommit,
    ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'onBlur'> & {
    value: string;
    onCommit: (value: string) => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <Input
            {...props}
            type="text"
            value={draft ?? value}
            placeholder={placeholder}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
                if (draft === null) return;
                setDraft(null);
                if (draft.trim() !== value) onCommit(draft.trim());
            }}
            onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
            }}
        />
    );
}

function StartingHd({ entry, onEdit }: { entry: LibraryFilament; onEdit: LibraryEdit }) {
    const { t } = useTranslation('printing');
    const shown = hdText(entry.td);
    const [draft, setDraft] = useState<string | null>(null);
    const [convertOpen, setConvertOpen] = useState(false);
    const commit = () => {
        const value = parseFloat(draft ?? '');
        setDraft(null);
        // An unchanged field keeps the full precision of a downloaded value.
        if (!Number.isNaN(value) && value !== Number(shown)) onEdit({ td: clampHd(value) });
    };
    return (
        <div className="space-y-1.5">
            <div className="flex h-5 items-center gap-1">
                <Label htmlFor="library-hd" className="text-xs text-muted-foreground">
                    {t('filamentLibrary.startingHd')}
                </Label>
                <InfoTip
                    label={t('autoPaintTab.aboutSetting', {
                        setting: t('filamentLibrary.startingHd'),
                    })}
                >
                    {t('filamentLibrary.startingHdTip')}
                </InfoTip>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <UnitInput
                    id="library-hd"
                    data-testid="library-hd"
                    unit="mm"
                    min={HD_MIN}
                    max={HD_MAX}
                    step={0.01}
                    value={draft ?? shown}
                    onChange={(event) => setDraft(event.target.value)}
                    onBlur={commit}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                    }}
                    wrapperClassName="w-28"
                    className="h-9 text-sm"
                />
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={FIELD_BUTTON}
                    onClick={() => onEdit({ td: estimateHidingDistanceFromColor(entry.color) })}
                >
                    <Wand2 aria-hidden />
                    {t('filamentLibrary.estimateFromColor')}
                </Button>
                <Popover open={convertOpen} onOpenChange={setConvertOpen}>
                    <PopoverTrigger asChild>
                        <Button type="button" variant="outline" size="sm" className={FIELD_BUTTON}>
                            <ArrowRightLeft aria-hidden />
                            {t('filamentRow.convertFromTdMenu')}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-64 p-3" align="start">
                        <ConvertFromTd
                            onConvert={(td) => {
                                onEdit({ td });
                                setConvertOpen(false);
                            }}
                        />
                    </PopoverContent>
                </Popover>
            </div>
        </div>
    );
}

/**
 * The color as the picker shows it, saved once by `save` when the picker closes. Closing the
 * library or choosing another filament saves it too.
 */
function useColorDraft(entry: LibraryFilament, onEdit: LibraryEdit, open: boolean) {
    const [draft, setDraft] = useState<string | null>(null);
    const save = () => {
        const color = draft === null ? undefined : toHex6(draft)?.toLowerCase();
        setDraft(null);
        if (color && color !== entry.color.toLowerCase()) onEdit({ color });
    };
    const saveRef = useRef(save);
    saveRef.current = save;
    useEffect(() => () => saveRef.current(), []);
    useEffect(() => {
        if (!open) saveRef.current();
    }, [open]);
    return { color: draft ?? entry.color, pick: setDraft, save };
}

function FilamentDetails({
    entry,
    usedIn,
    inUse,
    focusName,
    profileNames,
    open,
    onEdit,
    onDuplicate,
    onDelete,
}: {
    entry: LibraryFilament;
    usedIn: ReturnType<FilamentLibraryState['usage']>;
    /** In a saved profile or the working list. */
    inUse: boolean;
    focusName: boolean;
    /** Slicer profile names other filaments use. */
    profileNames: readonly string[];
    /** False while the library closes. */
    open: boolean;
    onEdit: LibraryEdit;
    onDuplicate: () => void;
    onDelete: () => void;
}) {
    const { t, i18n } = useTranslation('printing');
    const { color, pick, save: saveColor } = useColorDraft(entry, onEdit, open);
    const measured = usedIn.filter((profile) => profile.measured).map(({ name }) => name);
    const nameRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (focusName) nameRef.current?.focus();
    }, [focusName]);
    return (
        <div className="flex min-h-full flex-col gap-4" data-testid="library-details">
            <div className="flex items-end gap-3">
                <Popover onOpenChange={(shown) => !shown && saveColor()}>
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            title={t('filamentRow.changeFilamentColor')}
                            aria-label={t('filamentRow.changeFilamentColor')}
                            className="h-[3.875rem] w-[3.875rem] shrink-0 cursor-pointer rounded-xl border-2 border-border shadow-sm transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            style={{ backgroundColor: color }}
                        />
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-3" align="start">
                        <HexColorPickerBody
                            title={t('filamentRow.pickColor')}
                            color={color}
                            onPickerChange={pick}
                            onHexChange={pick}
                            hexLabel={t('filamentRow.hex')}
                        />
                    </PopoverContent>
                </Popover>
                <div className="flex-1">
                    <Field id="library-name" label={t('filamentRow.name')}>
                        <CommitInput
                            ref={nameRef}
                            id="library-name"
                            value={entry.name ?? ''}
                            placeholder={filamentDisplayName({ color })}
                            onCommit={(name) => onEdit({ name })}
                            className="h-9 text-sm"
                        />
                    </Field>
                </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
                <Field id="library-brand" label={t('filamentLibrary.brand')}>
                    <CommitInput
                        id="library-brand"
                        value={entry.brand ?? ''}
                        onCommit={(brand) => onEdit({ brand })}
                        className="h-9 text-sm"
                    />
                </Field>
                <Field id="library-color" label={t('filamentLibrary.color')}>
                    <CommitInput
                        id="library-color"
                        value={color.toUpperCase()}
                        onCommit={(value) => {
                            const hex = toHex6(value.startsWith('#') ? value : `#${value}`);
                            if (hex) onEdit({ color: hex.toLowerCase() });
                        }}
                        className="h-9 text-sm uppercase"
                    />
                </Field>
            </div>
            <StartingHd entry={entry} onEdit={onEdit} />
            <FilamentSlicerFields
                settings={entry.slicer}
                onChange={(slicer) => onEdit({ slicer })}
                profileNames={profileNames}
            />
            {usedIn.length > 0 && (
                <section className="space-y-2.5 border-t border-border pt-4">
                    <h3 className="text-sm font-semibold">{t('filamentLibrary.usedIn')}</h3>
                    <ul className="flex flex-wrap gap-1.5" data-testid="library-used-in">
                        {usedIn.map((profile) => (
                            <li
                                key={profile.id}
                                className="max-w-full truncate rounded-full border border-border px-2.5 py-1 text-xs"
                            >
                                {profile.name}
                            </li>
                        ))}
                    </ul>
                    {measured.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                            {t('filamentLibrary.measuredNote', {
                                profiles: new Intl.ListFormat(i18n.resolvedLanguage).format(
                                    measured
                                ),
                            })}
                        </p>
                    )}
                </section>
            )}
            <div className="mt-auto flex gap-2 pt-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={FIELD_BUTTON}
                    onClick={onDuplicate}
                >
                    <Copy aria-hidden />
                    {t('filamentLibrary.duplicate')}
                </Button>
                {/* The span keeps the reason readable while the button is disabled. */}
                <span title={inUse ? t('filamentLibrary.deleteInUse') : undefined}>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={inUse}
                        className={cn(FIELD_BUTTON, 'text-destructive')}
                        onClick={onDelete}
                    >
                        <Trash2 aria-hidden />
                        {t('filamentLibrary.delete')}
                    </Button>
                </span>
            </div>
        </div>
    );
}

/** Entries by brand, brands in alphabetical order and entries without one last. */
function groupByBrand(entries: readonly LibraryFilament[], language: string | undefined) {
    const groups = new Map<string, LibraryFilament[]>();
    for (const entry of entries) {
        const brand = entry.brand ?? '';
        const group = groups.get(brand);
        if (group) group.push(entry);
        else groups.set(brand, [entry]);
    }
    return [...groups].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b, language));
}

interface FilamentLibraryDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    library: FilamentLibraryState;
    /** The working filaments; ticking an entry adds it to them. */
    filaments: readonly Filament[];
    /** The selected profile's name, when there is one. */
    profileName?: string;
    /** The entry to show; null shows the list, with its first entry beside it. */
    selectedId: string | null;
    onSelect: (id: string | null) => void;
    /** Start with a new filament when the library opens. */
    createOnOpen?: boolean;
}

/** The filaments shared by every profile: choose which ones this profile uses, and edit them. */
export function FilamentLibraryDialog({
    open,
    onOpenChange,
    library,
    filaments,
    profileName,
    selectedId,
    onSelect,
    createOnOpen = false,
}: FilamentLibraryDialogProps) {
    const { t, i18n } = useTranslation('printing');
    const [query, setQuery] = useState('');
    const [createdId, setCreatedId] = useState<string | null>(null);
    // The entry last edited, or left on a phone. The details and the focus stay with it when an edit
    // moves it in the list. Selecting it instead would undo the tap that closed its color picker.
    const [lastId, setLastId] = useState<string | null>(null);
    const importRef = useRef<HTMLInputElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const backRef = useRef<HTMLButtonElement>(null);
    const openerRef = useRef<Element | null>(null);
    const { library: entries, feedback, finish, edit } = library;

    useEffect(() => {
        if (open) return;
        setQuery('');
        setCreatedId(null);
        setLastId(null);
        finish();
    }, [open, finish]);

    const workingKeys = useMemo(() => new Set(filaments.map(filamentKey)), [filaments]);
    // While a project is open, the saved settings have filaments of their own.
    const { persistAutoPaint } = useBuildSettings();
    const savedKeys = useMemo(() => {
        const saved = open && !persistAutoPaint ? loadAutoPaintPersisted()?.filaments : undefined;
        return new Set(saved?.map(filamentKey));
        // An edit in the library can rename them.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, persistAutoPaint, entries]);
    const groups = useMemo(() => {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const matches = entries.filter((entry) => {
            const text = [filamentDisplayName(entry), entry.brand, entry.color]
                .join(' ')
                .toLowerCase();
            return words.every((word) => text.includes(word));
        });
        return groupByBrand(matches, i18n.resolvedLanguage);
    }, [entries, query, i18n.resolvedLanguage]);
    const chosen = entries.find((entry) => entry.id === selectedId);
    const shown = chosen ?? entries.find((entry) => entry.id === lastId) ?? groups[0]?.[1][0];
    const onEdit = useMemo<LibraryEdit>(
        () => (changes) => {
            if (!shown?.id) return;
            setLastId(shown.id);
            edit(shown.id, changes);
        },
        [edit, shown?.id]
    );
    // Opening at a filament far down the list shows its row.
    useEffect(() => {
        if (!open || !selectedId) return;
        const frame = requestAnimationFrame(() =>
            listRef.current
                ?.querySelector('[aria-current="true"]')
                ?.scrollIntoView({ block: 'nearest' })
        );
        return () => cancelAnimationFrame(frame);
    }, [open, selectedId]);

    const profileNames = useMemo(
        () => [...new Set(entries.flatMap((entry) => entry.slicer?.profile ?? []))].sort(),
        [entries]
    );
    const usedIn = shown ? library.usage(shown) : [];
    const includedCount = entries.filter((entry) => workingKeys.has(filamentKey(entry))).length;
    const create = () => {
        const id = library.add();
        if (!id) return;
        setQuery('');
        setCreatedId(id);
        onSelect(id);
    };
    const createRef = useRef(create);
    createRef.current = create;
    useEffect(() => {
        if (!open) return;
        // Creating a filament focuses its name, so remember the opener first.
        openerRef.current = document.activeElement;
        if (createOnOpen) createRef.current();
    }, [open, createOnOpen]);

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                // Unmounting a focused field doesn't blur it, so save its text first.
                if (!next && contentRef.current?.contains(document.activeElement)) {
                    (document.activeElement as HTMLElement).blur();
                }
                onOpenChange(next);
            }}
        >
            <DialogContent
                ref={contentRef}
                data-testid="filament-library"
                className="flex h-[min(46rem,calc(100dvh-2rem))] max-w-[min(67.5rem,calc(100vw-2rem))] flex-col gap-0 overflow-hidden bg-popover p-0 max-sm:!max-w-none max-sm:!overflow-hidden"
                // The first field would open the keyboard on phones.
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    if (!createdId) contentRef.current?.focus();
                }}
                // Radix returns the focus only to a trigger, and this dialog has none.
                onCloseAutoFocus={(event) => {
                    const opener = openerRef.current;
                    if (!(opener instanceof HTMLElement) || !opener.isConnected) return;
                    event.preventDefault();
                    opener.focus();
                }}
                tabIndex={-1}
            >
                <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-border py-2.5 pl-5 pr-14">
                    <DialogTitle className="mr-auto">{t('filamentLibrary.title')}</DialogTitle>
                    <DialogDescription className="sr-only">
                        {t('filamentLibrary.description')}
                    </DialogDescription>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 border-input bg-card shadow-sm hover:border-input max-sm:w-8 max-sm:px-0"
                        title={t('filamentLibrary.importTip')}
                        onClick={() => importRef.current?.click()}
                    >
                        <FileUp aria-hidden />
                        <span className="max-sm:sr-only">{t('filamentLibrary.import')}</span>
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 border-input bg-card shadow-sm hover:border-input max-sm:w-8 max-sm:px-0"
                        disabled={entries.length === 0}
                        onClick={() => void library.exportFile()}
                    >
                        <Download aria-hidden />
                        <span className="max-sm:sr-only">{t('filamentLibrary.export')}</span>
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        className="h-8 max-sm:w-8 max-sm:px-0"
                        onClick={create}
                    >
                        <Plus aria-hidden />
                        <span className="max-sm:sr-only">{t('filamentLibrary.new')}</span>
                    </Button>
                    <input
                        ref={importRef}
                        type="file"
                        accept=".kfil,.kapp,.json,.csv,.tsv"
                        data-testid="library-import-input"
                        className="hidden"
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) void library.importFile(file);
                        }}
                    />
                </header>
                {feedback && (
                    <p
                        role="status"
                        className="shrink-0 border-b border-primary/20 bg-primary/10 px-5 py-1.5 text-xs text-primary"
                    >
                        {translateMessage(feedback)}
                    </p>
                )}
                <div className="flex min-h-0 flex-1">
                    {/* Phones show the list or one filament, never both. */}
                    <div
                        className={cn(
                            'flex min-h-0 w-full flex-col gap-2 p-3 pb-0 md:w-[25rem] md:shrink-0 md:border-r md:border-border',
                            chosen && 'max-md:hidden'
                        )}
                    >
                        <label className="relative block shrink-0">
                            <span className="sr-only">{t('filamentLibrary.search')}</span>
                            <Search
                                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                                aria-hidden
                            />
                            <Input
                                ref={searchRef}
                                type="search"
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder={t('filamentLibrary.search')}
                                className="h-9 pl-8 text-sm"
                            />
                        </label>
                        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto pb-3">
                            {groups.length === 0 && (
                                <p
                                    role="status"
                                    className="px-2 py-8 text-center text-sm text-muted-foreground"
                                >
                                    {t(
                                        entries.length === 0
                                            ? 'filamentLibrary.empty'
                                            : 'filamentLibrary.noMatches'
                                    )}
                                </p>
                            )}
                            {groups.map(([brand, group]) => (
                                <section key={brand} aria-label={brand || undefined}>
                                    {(brand || groups.length > 1) && (
                                        <h3 className="px-2 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                            {brand || t('filamentLibrary.noBrand')}
                                        </h3>
                                    )}
                                    <ul className="space-y-0.5">
                                        {group.map((entry) => {
                                            const name = filamentDisplayName(entry);
                                            const included = workingKeys.has(filamentKey(entry));
                                            const count = library.usage(entry).length;
                                            return (
                                                <li
                                                    key={entry.id}
                                                    data-testid="library-row"
                                                    className={cn(
                                                        'flex h-10 items-center rounded-md pl-2 transition-colors hover:bg-muted/50',
                                                        entry.id === shown?.id && 'md:bg-muted'
                                                    )}
                                                >
                                                    <button
                                                        type="button"
                                                        role="checkbox"
                                                        aria-checked={included}
                                                        aria-label={t('filamentLibrary.include', {
                                                            name,
                                                        })}
                                                        title={t('filamentLibrary.include', {
                                                            name,
                                                        })}
                                                        onClick={() =>
                                                            library.setInProfile(entry, !included)
                                                        }
                                                        className="flex h-full w-7 shrink-0 cursor-pointer items-center focus-visible:outline-none [&:focus-visible>span]:ring-2 [&:focus-visible>span]:ring-ring"
                                                    >
                                                        <span
                                                            className={cn(
                                                                'flex h-[1.125rem] w-[1.125rem] items-center justify-center rounded border',
                                                                included
                                                                    ? 'border-primary bg-primary text-primary-foreground'
                                                                    : 'border-muted-foreground/60'
                                                            )}
                                                        >
                                                            {included && (
                                                                <Check
                                                                    className="h-3.5 w-3.5"
                                                                    aria-hidden
                                                                />
                                                            )}
                                                        </span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        aria-current={entry.id === shown?.id}
                                                        onClick={() => {
                                                            onSelect(entry.id);
                                                            focusWhenShown(() => backRef.current);
                                                        }}
                                                        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-1.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                    >
                                                        <span
                                                            aria-hidden
                                                            className="h-6 w-6 shrink-0 rounded-full border-2 border-border"
                                                            style={{ backgroundColor: entry.color }}
                                                        />
                                                        <span className="min-w-0 flex-1 truncate text-sm font-medium">
                                                            {name}
                                                        </span>
                                                        <span className="shrink-0 pr-1 text-xs text-muted-foreground">
                                                            {count > 0
                                                                ? t(
                                                                      'filamentLibrary.profileCount',
                                                                      { count }
                                                                  )
                                                                : !included &&
                                                                  !savedKeys.has(
                                                                      filamentKey(entry)
                                                                  ) &&
                                                                  t('filamentLibrary.unused')}
                                                        </span>
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </section>
                            ))}
                        </div>
                    </div>
                    <div
                        className={cn(
                            'min-h-0 min-w-0 flex-1 overflow-y-auto p-5',
                            !chosen && 'max-md:hidden'
                        )}
                    >
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            ref={backRef}
                            className="-ml-2 mb-3 h-8 bg-transparent px-2 md:hidden"
                            onClick={() => {
                                if (shown) setLastId(shown.id);
                                onSelect(null);
                                // The search can hide an entry once it is renamed.
                                focusWhenShown(
                                    () =>
                                        listRef.current?.querySelector<HTMLElement>(
                                            '[aria-current="true"]'
                                        ) ?? searchRef.current
                                );
                            }}
                        >
                            <ArrowLeft aria-hidden />
                            {t('filamentLibrary.back')}
                        </Button>
                        {shown && (
                            <FilamentDetails
                                key={shown.id}
                                entry={shown}
                                usedIn={usedIn}
                                inUse={
                                    usedIn.length > 0 ||
                                    workingKeys.has(filamentKey(shown)) ||
                                    savedKeys.has(filamentKey(shown))
                                }
                                focusName={shown.id === createdId}
                                profileNames={profileNames}
                                open={open}
                                onEdit={onEdit}
                                onDuplicate={() => {
                                    const id = library.duplicate(shown.id);
                                    if (!id) return;
                                    setCreatedId(id);
                                    onSelect(id);
                                }}
                                onDelete={() => {
                                    if (library.remove(shown.id)) onSelect(null);
                                }}
                            />
                        )}
                    </div>
                </div>
                <footer className="flex min-h-14 shrink-0 items-center gap-3 border-t border-border px-5 py-2.5">
                    <p
                        className="mr-auto min-w-0 truncate text-xs text-muted-foreground"
                        data-testid="library-count"
                    >
                        {profileName
                            ? t('filamentLibrary.countInProfile', {
                                  count: includedCount,
                                  total: entries.length,
                                  profile: profileName,
                              })
                            : t('filamentLibrary.countSelected', {
                                  count: includedCount,
                                  total: entries.length,
                              })}
                    </p>
                    <DialogClose asChild>
                        <Button type="button" size="sm" className="h-8 px-4">
                            {t('filamentLibrary.done')}
                        </Button>
                    </DialogClose>
                </footer>
                <CornerClose kind="dialog" />
            </DialogContent>
        </Dialog>
    );
}
