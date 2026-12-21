import React from 'react';
import { useTranslation } from 'react-i18next';
import { Download, ExternalLink, Loader2, RefreshCw, Search, WifiOff, X } from 'lucide-react';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import {
    COMMUNITY_GUIDE_URL,
    downloadCommunityFile,
    loadCommunityIndex,
    type CalibrationPrint,
    type CommunityIndex,
    type CommunityPaletteEntry,
    type CommunityProfileEntry,
} from '../lib/communityCatalog';

type Props =
    | {
          kind: 'profiles';
          open: boolean;
          onOpenChange: (open: boolean) => void;
          /** Save the downloaded file as the user's own profile; false when it couldn't be saved. */
          onDownload: (entry: CommunityProfileEntry, text: string) => boolean;
      }
    | {
          kind: 'palettes';
          open: boolean;
          onOpenChange: (open: boolean) => void;
          onDownload: (entry: CommunityPaletteEntry, text: string) => boolean;
          /** Ids of palettes the user already has, to mark them as downloaded. */
          savedIds?: ReadonlySet<string>;
      };

type Status =
    | { state: 'loading' }
    | { state: 'failed' }
    | { state: 'ready'; index: CommunityIndex };

function Swatches({ colors, max }: { colors: readonly string[]; max: number }) {
    return (
        <span className="flex shrink-0 flex-wrap gap-0.5" aria-hidden>
            {colors.slice(0, max).map((color, i) => (
                <span
                    key={i}
                    className="h-3 w-3 rounded-full border border-border/60"
                    style={{ backgroundColor: color }}
                />
            ))}
            {colors.length > max && (
                <span className="ml-0.5 text-[10px] text-muted-foreground">
                    +{colors.length - max}
                </span>
            )}
        </span>
    );
}

/**
 * Browse the community catalog on GitHub and download a profile or palette into the user's
 * own list. Nothing is fetched until the dialog opens.
 */
export function CommunityLibraryDialog(props: Props) {
    const { kind, open, onOpenChange } = props;
    const { t, i18n } = useTranslation('workspace');
    const [status, setStatus] = React.useState<Status>({ state: 'loading' });
    const [attempt, setAttempt] = React.useState(0);
    const [query, setQuery] = React.useState('');
    const [busyId, setBusyId] = React.useState<string | null>(null);
    const [failedId, setFailedId] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (!open) return;
        let current = true;
        setStatus((previous) => (previous.state === 'ready' ? previous : { state: 'loading' }));
        loadCommunityIndex().then(
            (index) => current && setStatus({ state: 'ready', index }),
            (error: unknown) => {
                console.warn('Loading the community catalog failed', error);
                if (current) setStatus({ state: 'failed' });
            }
        );
        return () => {
            current = false;
        };
    }, [open, attempt]);

    // Closing the dialog abandons its downloads: a late file must not replace filaments or the
    // selection after the user moved on.
    const session = React.useRef(0);
    React.useEffect(() => {
        if (open) return;
        session.current++;
        setBusyId(null);
        setQuery('');
        setFailedId(null);
    }, [open]);
    React.useEffect(
        () => () => {
            session.current++;
        },
        []
    );

    const printName = (print: CalibrationPrint) =>
        print === 'hiding-distance'
            ? t('communityLibrary.printHidingDistance')
            : print === 'stack-matrix'
              ? t('communityLibrary.printStackMatrix')
              : t('communityLibrary.printPaletteProof');
    const title =
        kind === 'profiles'
            ? t('communityLibrary.profilesTitle')
            : t('communityLibrary.palettesTitle');
    const number = React.useMemo(
        () => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 3 }),
        [i18n.language]
    );
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (text: string) => {
        const haystack = text.toLowerCase();
        return words.every((word) => haystack.includes(word));
    };

    const download = async (
        entry: CommunityProfileEntry | CommunityPaletteEntry,
        save: (text: string) => boolean
    ) => {
        const started = session.current;
        setBusyId(entry.id);
        setFailedId(null);
        try {
            const text = await downloadCommunityFile(entry);
            if (session.current !== started) return;
            if (save(text)) onOpenChange(false);
            else setFailedId(entry.id);
        } catch (error) {
            console.warn('Community download failed', error);
            if (session.current === started) setFailedId(entry.id);
        } finally {
            if (session.current === started) setBusyId(null);
        }
    };

    const downloadButton = (
        entry: { id: string; name: string },
        onClick: () => void,
        done = false
    ) => (
        <div className="flex shrink-0 flex-col items-end gap-1">
            <Button
                type="button"
                size="sm"
                variant={done ? 'outline' : 'default'}
                className="h-7 text-xs max-sm:size-9 max-sm:border max-sm:border-primary/30 max-sm:bg-primary/5 max-sm:p-0 max-sm:text-primary max-sm:shadow-none max-sm:hover:bg-primary/15"
                disabled={busyId !== null}
                aria-label={t('communityLibrary.downloadNamed', { name: entry.name })}
                title={done ? t('communityLibrary.downloadAgain') : undefined}
                aria-busy={busyId === entry.id}
                onClick={onClick}
            >
                {busyId === entry.id ? (
                    <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span className="max-sm:sr-only">{t('communityLibrary.downloading')}</span>
                    </>
                ) : done ? (
                    <>
                        <RefreshCw className="sm:hidden" aria-hidden />
                        <span className="max-sm:sr-only">
                            {t('communityLibrary.downloadAgain')}
                        </span>
                    </>
                ) : (
                    <>
                        <Download className="sm:hidden" aria-hidden />
                        <span className="max-sm:sr-only">{t('communityLibrary.download')}</span>
                    </>
                )}
            </Button>
        </div>
    );

    const failedNote = (id: string) =>
        failedId === id && (
            <p role="alert" className="text-[11px] text-destructive">
                {t('communityLibrary.downloadFailed')}
            </p>
        );

    const profileCard = (entry: CommunityProfileEntry) => {
        const { meta } = entry;
        const measured = meta.kind === 'measured';
        const fact = 'text-[11px] text-muted-foreground';
        return (
            <li
                key={entry.id}
                className="space-y-1 rounded-md border border-border p-3"
                data-testid="community-entry"
            >
                <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <Swatches colors={entry.filaments.map((f) => f.color)} max={8} />
                            <span className="text-sm font-medium">{entry.name}</span>
                            <span
                                title={measured ? undefined : t('communityLibrary.estimatedNote')}
                                className={
                                    measured
                                        ? 'rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-400'
                                        : 'rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-400'
                                }
                            >
                                {measured
                                    ? t('communityLibrary.measured')
                                    : t('communityLibrary.estimated')}
                            </span>
                        </div>
                        {measured && (
                            <p className={fact}>
                                {t('communityLibrary.setup', {
                                    printer: meta.printer,
                                    nozzle: number.format(meta.nozzleMm ?? 0),
                                    layer: number.format(meta.layerHeightMm ?? 0),
                                })}
                            </p>
                        )}
                    </div>
                    {props.kind === 'profiles' &&
                        downloadButton(entry, () =>
                            download(entry, (text) => props.onDownload(entry, text))
                        )}
                </div>
                <details className="group">
                    <summary className="cursor-pointer select-none text-[11px] text-muted-foreground hover:text-foreground">
                        {t('communityLibrary.details')}
                    </summary>
                    <div className={`mt-1 space-y-0.5 ${fact}`}>
                        <p>
                            {t('communityLibrary.colors', {
                                list: entry.filaments.map((f) => f.name).join(', '),
                            })}
                        </p>
                        {measured ? (
                            <>
                                <p>
                                    {t('communityLibrary.firstLayer', {
                                        value: number.format(meta.firstLayerHeightMm ?? 0),
                                    })}{' '}
                                    · {t('communityLibrary.backing')}{' '}
                                    <span
                                        className="inline-block h-2.5 w-2.5 rounded-sm border border-border align-middle"
                                        style={{ backgroundColor: meta.backingColor }}
                                        aria-hidden
                                    />{' '}
                                    {meta.backingColor}
                                </p>
                                <p>
                                    {t('communityLibrary.prints', {
                                        prints: (meta.calibrationPrints ?? [])
                                            .map(printName)
                                            .join(', '),
                                    })}
                                </p>
                                <p>
                                    {t('communityLibrary.lighting', { value: meta.lighting })} ·{' '}
                                    {t('communityLibrary.camera', { value: meta.camera })}
                                </p>
                            </>
                        ) : (
                            <p>{t('communityLibrary.estimatedNote')}</p>
                        )}
                        {meta.notes && <p>{meta.notes}</p>}
                        <p>{t('communityLibrary.sharedBy', { name: meta.contributor })}</p>
                    </div>
                </details>
                {failedNote(entry.id)}
            </li>
        );
    };

    const paletteCard = (entry: CommunityPaletteEntry) => {
        const { meta } = entry;
        const includesMaterial = entry.name
            .toUpperCase()
            .split(/[^A-Z0-9]+/)
            .includes(meta.material);
        const saved = props.kind === 'palettes' && !!props.savedIds?.has(entry.id);
        return (
            <li
                key={entry.id}
                className="space-y-1 rounded-md border border-border p-3"
                data-testid="community-entry"
            >
                <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                            <span className="min-w-0 text-sm font-medium wrap-anywhere">
                                {entry.name}
                            </span>
                            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                                {includesMaterial
                                    ? t('controlsPanel.colorCount', { count: entry.colors.length })
                                    : meta.material}
                            </span>
                        </div>
                        <Swatches colors={entry.colors} max={24} />
                    </div>
                    {props.kind === 'palettes' &&
                        downloadButton(
                            entry,
                            () => download(entry, (text) => props.onDownload(entry, text)),
                            saved
                        )}
                </div>
                {failedNote(entry.id)}
            </li>
        );
    };

    let body: React.ReactNode;
    if (status.state === 'loading') {
        body = (
            <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('communityLibrary.loading')}
            </p>
        );
    } else if (status.state === 'failed') {
        body = (
            <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center text-sm">
                <WifiOff className="size-7 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                <p className="text-muted-foreground">{t('communityLibrary.loadFailed')}</p>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAttempt((n) => n + 1)}
                >
                    {t('communityLibrary.retry')}
                </Button>
            </div>
        );
    } else {
        const items =
            kind === 'profiles'
                ? status.index.profiles
                      .filter((entry) =>
                          matches(
                              [
                                  entry.name,
                                  entry.meta.brand,
                                  entry.meta.line,
                                  entry.meta.printer ?? '',
                                  ...entry.filaments.map((f) => f.name),
                              ].join(' ')
                          )
                      )
                      .map(profileCard)
                : status.index.palettes
                      .filter((entry) =>
                          matches([entry.name, entry.meta.material, ...entry.colorNames].join(' '))
                      )
                      .map(paletteCard);
        body =
            items.length === 0 ? (
                <p role="status" className="py-6 text-sm text-muted-foreground">
                    {t('communityLibrary.empty')}
                </p>
            ) : (
                <ul className="space-y-2" aria-label={title}>
                    {items}
                </ul>
            );
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="flex max-h-[min(42rem,calc(100dvh-2rem))] max-w-2xl flex-col gap-3 p-4 sm:p-6"
                data-testid={`community-${kind}-dialog`}
            >
                <DialogClose asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute right-3 top-3 h-7 w-7"
                        aria-label={t('communityLibrary.close')}
                    >
                        <X className="h-4 w-4" />
                    </Button>
                </DialogClose>
                <DialogHeader className="pr-8">
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription className="sr-only">
                        {kind === 'profiles'
                            ? t('communityLibrary.profilesDescription')
                            : t('communityLibrary.palettesDescription')}
                    </DialogDescription>
                </DialogHeader>
                <label className="relative block">
                    <span className="sr-only">{t('communityLibrary.search')}</span>
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t('communityLibrary.search')}
                        className="h-8 pl-8 text-sm"
                    />
                </label>
                <div className="min-h-0 flex-1 overflow-y-auto pr-1">{body}</div>
                <a
                    href={COMMUNITY_GUIDE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 self-start text-xs text-primary underline-offset-2 hover:underline"
                >
                    {t('communityLibrary.contribute')}
                    <ExternalLink className="h-3 w-3" />
                </a>
            </DialogContent>
        </Dialog>
    );
}
