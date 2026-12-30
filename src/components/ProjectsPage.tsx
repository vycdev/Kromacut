import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Copy,
    Download,
    Folder,
    FolderOpen,
    FolderSearch,
    ImageOff,
    Loader2,
    Pencil,
    Plus,
    Search,
    Trash2,
} from 'lucide-react';
import { ActionMenu, ActionMenuItem } from '@/components/ui/action-menu';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MenuSeparator } from '@/components/ui/menu-item';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { folderProblemKey, type ProjectFolderSetting } from '../hooks/useProjectFolder';
import { useProjectList } from '../hooks/useProjectList';
import type { ShelfSource } from '../hooks/useProjectWorkspace';
import { projectStem, type ShelfEntry } from '../lib/projectShelf';
import { projectSortPreference, type ProjectSort } from '../lib/projectSort';
import type { ProjectProblem } from '../lib/projectProblem';

interface ProjectsPageProps {
    projectFolder: ProjectFolderSetting;
    /** Changes when a save has finished, whose file the page then lists. */
    saves: number;
    /** The workspace is busy; opening a project waits. */
    blocked: boolean;
    /** The project being opened. */
    opening: string | null;
    openProblem: ProjectProblem | 'openError' | null;
    /** Something else was started, so that problem no longer matters. */
    onDismissProblem: () => void;
    isOwnFile: (source: ShelfSource) => boolean;
    onOpen: (source: ShelfSource) => void;
    onOpenFile: () => void;
    onNew: () => void;
    /** A project's file was renamed, or with null deleted. */
    onFileChanged: (source: ShelfSource, renamed: ShelfEntry | null) => void;
}

/** All saved projects at once (#329), over the workspace like the guides. */
export function ProjectsPage({
    projectFolder,
    saves,
    blocked,
    opening,
    openProblem,
    onDismissProblem,
    isOwnFile,
    onOpen,
    onOpenFile,
    onNew,
    onFileChanged,
}: ProjectsPageProps) {
    const { t, i18n } = useTranslation('workspace');
    const list = useProjectList(projectFolder.folder, saves, () => {
        onDismissProblem();
        projectFolder.dismissProblem();
    });
    const { folder, entries, problem } = list;
    const [search, setSearch] = useState('');
    const [sort, setSort] = useState<ProjectSort>(projectSortPreference.load);
    const [deleting, setDeleting] = useState<ShelfEntry | null>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    // Like the guides, the page takes the focus from the control that opened it.
    useEffect(() => heading.current?.focus(), []);

    const shown = useMemo(() => {
        const wanted = search.trim().toLocaleLowerCase(i18n.resolvedLanguage);
        const names = new Intl.Collator(i18n.resolvedLanguage, { numeric: true });
        return entries
            .filter(({ name }) =>
                projectStem(name).toLocaleLowerCase(i18n.resolvedLanguage).includes(wanted)
            )
            .sort((a, b) =>
                sort === 'name' ? names.compare(a.name, b.name) : b.modified - a.modified
            );
    }, [entries, search, sort, i18n.resolvedLanguage]);

    const whenFormats = useMemo(
        () => ({
            time: new Intl.DateTimeFormat(i18n.resolvedLanguage, { timeStyle: 'short' }),
            date: new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium' }),
        }),
        [i18n.resolvedLanguage]
    );
    const today = new Date().toDateString();
    const when = ({ modified }: ShelfEntry) => {
        const changed = new Date(modified);
        return whenFormats[changed.toDateString() === today ? 'time' : 'date'].format(changed);
    };

    const failure = openProblem ?? problem;
    const failureText = projectFolder.problem
        ? t(folderProblemKey(projectFolder.problem))
        : failure === 'actionFailed'
          ? t('projects.actionFailed')
          : failure && t(`project.${failure}`);
    const searchField = useRef<HTMLInputElement>(null);
    const grid = useRef<HTMLUListElement>(null);
    /** Gives the focus back to a card whose name field had it. */
    const focusCard = (fileName: string, frames = 30) =>
        requestAnimationFrame(() => {
            const card = grid.current?.querySelector<HTMLElement>(
                `[data-file="${CSS.escape(fileName)}"] [aria-haspopup]`
            );
            // A renamed project's new card can take a few frames to replace the old one.
            if (!card && frames > 0) return void focusCard(fileName, frames - 1);
            if (document.activeElement !== document.body) return;
            // The search may no longer show it.
            (card ?? searchField.current)?.focus();
        });
    // One object for every card and render, so typing in the search renders no card again.
    const latest = {
        open: (entry: ShelfEntry) => onOpen({ folder, entry }),
        rename: async (entry: ShelfEntry, name: string) => {
            const renamed = await list.rename(entry, name);
            if (renamed) onFileChanged({ folder, entry }, renamed);
            focusCard((renamed ?? entry).name);
        },
        nameLeft: (entry: ShelfEntry) => focusCard(entry.name),
        duplicate: (entry: ShelfEntry) => void list.duplicate(entry),
        reveal: (entry: ShelfEntry) => void list.reveal(entry),
        download: (entry: ShelfEntry) => void list.download(entry),
        remove: setDeleting,
    };
    const actions = useRef<CardActions>(latest);
    actions.current = latest;
    const chooseFolder = async () => {
        onDismissProblem();
        // The same folder chosen again may only now be readable.
        if (await projectFolder.choose()) await list.refresh();
    };
    const folderButton = projectFolder.supported && (
        <Button
            variant="outline"
            className="h-9 max-w-64 border-input bg-transparent"
            title={projectFolder.folder?.shelf.location ?? t('projects.folderHint')}
            data-testid="projects-folder"
            onClick={() => void chooseFolder()}
        >
            <Folder aria-hidden />
            <span className="truncate">
                {projectFolder.folder?.shelf.label ?? t('project.chooseFolder')}
            </span>
        </Button>
    );

    return (
        <main
            className="flex-1 min-h-0 overflow-y-auto bg-background"
            data-testid="projects-page"
            aria-labelledby="projects-title"
        >
            <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
                <h1
                    id="projects-title"
                    ref={heading}
                    tabIndex={-1}
                    className="mb-5 text-2xl font-bold outline-none"
                >
                    {t('projects.title')}
                </h1>
                <div className="mb-5 flex flex-wrap items-center gap-2">
                    <div className="relative min-w-44 flex-1 sm:max-w-80">
                        <Search
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                            aria-hidden
                        />
                        <Input
                            ref={searchField}
                            type="search"
                            className="pl-9"
                            aria-label={t('projects.search')}
                            placeholder={t('projects.search')}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </div>
                    <Select
                        value={sort}
                        onValueChange={(next) => {
                            setSort(next as ProjectSort);
                            projectSortPreference.save(next as ProjectSort);
                        }}
                    >
                        <SelectTrigger
                            className="h-9 w-auto gap-2"
                            aria-label={t('projects.sort')}
                            data-testid="projects-sort"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="modified">{t('projects.sortModified')}</SelectItem>
                            <SelectItem value="name">{t('projects.sortName')}</SelectItem>
                        </SelectContent>
                    </Select>
                    <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>button]:flex-1 sm:ml-auto">
                        {folderButton}
                        <Button
                            variant="outline"
                            className="h-9 border-input bg-transparent"
                            disabled={blocked}
                            onClick={onOpenFile}
                        >
                            <FolderOpen aria-hidden />
                            {t('projects.openFile')}
                        </Button>
                        <Button className="h-9" disabled={blocked} onClick={onNew}>
                            <Plus aria-hidden />
                            {t('project.new')}
                        </Button>
                    </div>
                </div>

                {failureText && (
                    <div
                        role="alert"
                        className="mb-5 flex flex-wrap items-center gap-3 rounded-md border border-destructive/50 p-3 text-sm text-destructive"
                    >
                        <span className="min-w-0 flex-1">{failureText}</span>
                        {!projectFolder.problem && failure === 'folderDenied' && (
                            <Button size="sm" variant="outline" onClick={() => void list.allow()}>
                                {t('projects.allow')}
                            </Button>
                        )}
                    </div>
                )}

                {list.needsAccess ? (
                    <Empty text={t('projects.needsAccess', { folder: folder.shelf.label })}>
                        <Button onClick={() => void list.allow()} data-testid="projects-allow">
                            {t('projects.allow')}
                        </Button>
                    </Empty>
                ) : list.loading && !entries.length ? (
                    <div className="flex justify-center py-16" role="status">
                        <Loader2
                            className="h-6 w-6 animate-spin text-muted-foreground"
                            aria-label={t('projects.loading')}
                        />
                    </div>
                ) : !entries.length && !problem ? (
                    <Empty text={t('projects.empty')} />
                ) : !shown.length && entries.length ? (
                    <Empty text={t('projects.noMatch')} />
                ) : (
                    <ul
                        ref={grid}
                        className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] sm:gap-4"
                        aria-label={t('projects.title')}
                    >
                        {shown.map((entry) => (
                            <ProjectCard
                                key={entry.name}
                                entry={entry}
                                when={when(entry)}
                                thumbnail={list.thumbnail}
                                disabled={blocked || opening !== null}
                                opening={opening === entry.name}
                                current={isOwnFile({ folder, entry })}
                                canReveal={!!folder.shelf.reveal}
                                canDownload={list.isBrowserCopies}
                                actions={actions}
                            />
                        ))}
                    </ul>
                )}
                {list.isBrowserCopies && entries.length > 0 && (
                    <p className="mt-6 text-xs text-muted-foreground">{t('projects.copiesNote')}</p>
                )}
            </div>
            {deleting && (
                <AlertDialog open onOpenChange={(open) => !open && setDeleting(null)}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                {t('projects.deleteTitle', { name: projectStem(deleting.name) })}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {t(
                                    list.isBrowserCopies
                                        ? 'projects.deleteCopy'
                                        : folder.shelf.removesTo === 'trash'
                                          ? 'projects.deleteTrash'
                                          : 'projects.deleteForever'
                                )}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t('project.cancel')}</AlertDialogCancel>
                            <AlertDialogAction
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                onClick={() => {
                                    const source = { folder, entry: deleting };
                                    void list.remove(deleting).then((removed) => {
                                        if (removed) onFileChanged(source, null);
                                    });
                                }}
                            >
                                {t('projects.delete')}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
        </main>
    );
}

function Empty({ text, children }: { text: string; children?: React.ReactNode }) {
    return (
        <div className="flex flex-col items-center gap-4 rounded-xl border-2 border-dashed border-border px-4 py-16 text-center">
            <p className="max-w-md text-sm text-muted-foreground">{text}</p>
            {children}
        </div>
    );
}

interface CardActions {
    open: (entry: ShelfEntry) => void;
    rename: (entry: ShelfEntry, name: string) => Promise<void>;
    /** The name field closed from the keyboard. */
    nameLeft: (entry: ShelfEntry) => void;
    duplicate: (entry: ShelfEntry) => void;
    reveal: (entry: ShelfEntry) => void;
    download: (entry: ShelfEntry) => void;
    remove: (entry: ShelfEntry) => void;
}

const ProjectCard = memo(function ProjectCard({
    entry,
    when,
    thumbnail,
    disabled,
    opening,
    current,
    canReveal,
    canDownload,
    actions,
}: {
    entry: ShelfEntry;
    /** When it was last changed, as shown. */
    when: string;
    thumbnail: (entry: ShelfEntry) => Promise<string | null>;
    disabled: boolean;
    opening: boolean;
    /** The project in the workspace. */
    current: boolean;
    canReveal: boolean;
    canDownload: boolean;
    actions: RefObject<CardActions>;
}) {
    const { t } = useTranslation('workspace');
    const name = projectStem(entry.name);
    const [draft, setDraft] = useState<string | null>(null);
    const card = useRef<HTMLLIElement>(null);
    const [picture, setPicture] = useState<string | null | undefined>(undefined);
    useEffect(() => {
        let live = true;
        // Pictures load as their cards come into view, so a long list opens at once.
        const observer = new IntersectionObserver(
            ([item]) => {
                if (!item.isIntersecting) return;
                observer.disconnect();
                void thumbnail(entry).then((url) => live && setPicture(url));
            },
            { rootMargin: '300px' }
        );
        if (card.current) observer.observe(card.current);
        return () => {
            live = false;
            observer.disconnect();
        };
    }, [entry, thumbnail]);

    const finish = (next: string | null) => {
        setDraft(null);
        const wanted = next?.trim();
        if (wanted && wanted !== name) void actions.current.rename(entry, wanted);
    };

    return (
        <li
            ref={card}
            data-testid="project-card"
            data-file={entry.name}
            className={cn(
                'group relative overflow-hidden rounded-xl border bg-card shadow-sm transition-colors focus-within:border-ring hover:border-primary/50',
                current && 'border-primary'
            )}
        >
            <button
                type="button"
                className="block w-full cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default"
                aria-label={t('projects.open', { name })}
                aria-busy={opening}
                disabled={disabled}
                onClick={() => actions.current.open(entry)}
            >
                <span className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-canvas p-2 sm:p-3">
                    {opening ? (
                        <Loader2
                            className="h-6 w-6 animate-spin text-muted-foreground"
                            aria-hidden
                        />
                    ) : picture ? (
                        <img
                            src={picture}
                            alt=""
                            className="h-full w-full object-contain"
                            draggable={false}
                        />
                    ) : (
                        picture === null && (
                            <ImageOff className="h-6 w-6 text-muted-foreground/60" aria-hidden />
                        )
                    )}
                </span>
            </button>
            <div className="flex items-center gap-1 border-t py-2 pl-3 pr-1.5">
                <div className="min-w-0 flex-1">
                    {draft === null ? (
                        <p className="truncate text-sm font-medium" title={name}>
                            {name}
                        </p>
                    ) : (
                        <Input
                            autoFocus
                            aria-label={t('project.name')}
                            className="-ml-2 h-7 px-2 text-sm font-medium"
                            value={draft}
                            maxLength={200}
                            onFocus={(event) => event.target.select()}
                            onChange={(event) => setDraft(event.target.value)}
                            onBlur={() => finish(draft)}
                            onKeyDown={(event) => {
                                if (event.nativeEvent.isComposing) return;
                                if (event.key !== 'Enter' && event.key !== 'Escape') return;
                                finish(event.key === 'Enter' ? draft : null);
                                actions.current.nameLeft(entry);
                            }}
                        />
                    )}
                    <p className="truncate text-xs text-muted-foreground">
                        {current ? t('projects.current', { when }) : when}
                    </p>
                </div>
                <ActionMenu
                    label={t('projects.actions', { name })}
                    testId="project-card-menu"
                    className="h-8 w-8 border-transparent bg-transparent text-muted-foreground"
                >
                    <ActionMenuItem icon={<Pencil aria-hidden />} onSelect={() => setDraft(name)}>
                        {t('project.rename')}
                    </ActionMenuItem>
                    <ActionMenuItem
                        icon={<Copy aria-hidden />}
                        onSelect={() => actions.current.duplicate(entry)}
                    >
                        {t('projects.duplicate')}
                    </ActionMenuItem>
                    {canReveal && (
                        <ActionMenuItem
                            icon={<FolderSearch aria-hidden />}
                            onSelect={() => actions.current.reveal(entry)}
                        >
                            {t('projects.reveal')}
                        </ActionMenuItem>
                    )}
                    {canDownload && (
                        <ActionMenuItem
                            icon={<Download aria-hidden />}
                            onSelect={() => actions.current.download(entry)}
                        >
                            {t('projects.download')}
                        </ActionMenuItem>
                    )}
                    <MenuSeparator />
                    <ActionMenuItem
                        icon={<Trash2 aria-hidden />}
                        destructive
                        onSelect={() => actions.current.remove(entry)}
                    >
                        {t('projects.delete')}
                    </ActionMenuItem>
                </ActionMenu>
            </div>
        </li>
    );
});
