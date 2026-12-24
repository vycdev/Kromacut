import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import {
    ChevronDown,
    File as FileIcon,
    FolderOpen,
    LayoutGrid,
    Pencil,
    Save,
    SaveAll,
    X,
} from 'lucide-react';
import { decodeProject, type ProjectFile } from '../lib/projectFile';
import { cn } from '@/lib/utils';
import { CornerClose } from '@/components/ui/corner-close';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { useProjectShortcuts } from '../hooks/useProjectShortcuts';
import type { ProjectSave } from '../hooks/useProjectWorkspace';
import { projectProblem, type ProjectProblem } from '../lib/projectProblem';

export interface ProjectMenuHandle {
    /** Opens the project file picker. */
    pickFile: () => void;
    /** Reads a project file and asks before it replaces the workspace. */
    openFile: (file: File) => void;
}

interface Props {
    ref?: Ref<ProjectMenuHandle>;
    /** In the header beside the logo, or on phones in its own row above the controls. */
    placement: 'header' | 'sidebar';
    disabled: boolean;
    /** Ctrl/Cmd+S and Ctrl/Cmd+O work; off while the guides cover the workspace. */
    shortcuts: boolean;
    canSave: boolean;
    /** Changes to the image, its history or the 3D settings that no project file has yet. */
    unsaved: boolean;
    /** Empty for a project nobody has named. */
    name: string;
    onNameChange: (name: string) => void;
    /** Starts over without an image. */
    onNew: () => void;
    /** Opens the Projects page (#329). */
    onOpenProjects: () => void;
    /**
     * Saves to the project folder, or to a file the user picks without one or with `elsewhere`;
     * null when they cancel.
     */
    onSave: (options?: { elsewhere?: boolean }) => Promise<ProjectSave | null>;
    /** `source` is the file the project was read from. */
    onRestore: (project: ProjectFile, source: File) => Promise<void>;
    /** The project folder's name (#328); null saves each project to a file the user picks. */
    folder: string | null;
    onChooseFolder: () => Promise<boolean>;
}

type Failure = ProjectProblem | 'error' | 'openError';
type Status = { failure: Failure } | { note: 'saved' | 'opened' } | { savedTo: string };

/** Success notes in the header go away; errors stay until dismissed or the next action. */
const NOTE_MS = 6000;
const MENU_ITEM =
    'flex w-full cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50';

/** The project's name as a title. Its menu starts, saves, opens and renames projects. */
export default function ProjectMenu({
    ref,
    placement,
    disabled,
    shortcuts,
    canSave,
    unsaved,
    name,
    onNameChange,
    onNew,
    onOpenProjects,
    onSave,
    onRestore,
    folder,
    onChooseFolder,
}: Props) {
    const { t } = useTranslation('workspace');
    const [busy, setBusy] = useState(false);
    const running = useRef(false);
    const [status, setStatus] = useState<Status | null>(null);
    /** A project file picked while something else runs, opened once that is done. */
    const [waitingFile, setWaitingFile] = useState<File | null>(null);
    const [pending, setPending] = useState<{ project: ProjectFile; source: File } | null>(null);
    const [menuOpen, setMenuOpen] = useState(false);
    /** The name being typed; null while it shows as a title. */
    const [draft, setDraft] = useState<string | null>(null);
    const [saveRequested, setSaveRequested] = useState(false);
    const title = useRef<HTMLButtonElement>(null);
    // Renaming starts from the menu, which would otherwise give focus back to the title.
    const renaming = useRef(false);
    const input = useRef<HTMLInputElement>(null),
        dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        if (pending) dialog.current?.showModal();
    }, [pending]);
    // Opening names the likely cause; saving keeps the general message.
    const error = (e: unknown, fallback: 'error' | 'openError' = 'error') =>
        setStatus({ failure: projectProblem(e) ?? fallback });
    async function save(options?: { elsewhere?: boolean }) {
        if (running.current || disabled || !canSave) return;
        running.current = true;
        setBusy(true);
        setStatus(null);
        try {
            const saved = await onSave(options);
            if (saved) {
                setStatus(saved.folder === null ? { note: 'saved' } : { savedTo: saved.folder });
            }
        } catch (e) {
            console.warn('Project could not be saved', e);
            error(e);
        } finally {
            running.current = false;
            setBusy(false);
        }
    }
    async function open(file: File) {
        if (running.current || disabled) {
            setWaitingFile(file);
            return;
        }
        setWaitingFile(null);
        running.current = true;
        setBusy(true);
        setStatus(null);
        try {
            setPending({ project: await decodeProject(file), source: file });
        } catch (e) {
            console.warn('Project could not be opened', e);
            error(e, 'openError');
        } finally {
            running.current = false;
            setBusy(false);
        }
    }
    async function restore() {
        if (!pending || running.current || disabled) return;
        running.current = true;
        setBusy(true);
        setStatus(null);
        try {
            await onRestore(pending.project, pending.source);
            setPending(null);
            setStatus({ note: 'opened' });
        } catch (e) {
            console.warn('Project could not be opened', e);
            setPending(null);
            error(e, 'openError');
        } finally {
            running.current = false;
            setBusy(false);
        }
    }
    const failure = !busy && status && 'failure' in status ? status.failure : null;
    const failed = failure !== null;
    const inHeader = placement === 'header';
    const passing = inHeader && !busy && !failed && status !== null;
    useEffect(() => {
        if (!passing) return;
        const timer = window.setTimeout(() => setStatus(null), NOTE_MS);
        return () => window.clearTimeout(timer);
    }, [passing, status]);

    const pickFile = () => input.current?.click();
    useImperativeHandle(ref, () => ({ pickFile, openFile: (file) => void open(file) }));
    const saveDisabled = busy || disabled || !canSave;
    const openDisabled = busy || disabled;
    const shortcutKeys = useProjectShortcuts({
        enabled: shortcuts,
        onSave: () => {
            setMenuOpen(false);
            // A name still being typed is kept first; the save starts once it has landed.
            if (draft !== null) finishRename(draft);
            setSaveRequested(true);
        },
        onOpen: () => {
            setMenuOpen(false);
            if (!openDisabled) pickFile();
        },
    });
    useEffect(() => {
        if (!saveRequested) return;
        setSaveRequested(false);
        if (!saveDisabled) void save();
        // `save` is this render's, with the name just set.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [saveRequested]);
    useEffect(() => {
        if (waitingFile && !openDisabled) void open(waitingFile);
        // `open` is this render's.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [waitingFile, openDisabled]);
    const finishRename = (next: string | null) => {
        if (next !== null) onNameChange(next.trim());
        setDraft(null);
        // The title is back on the next frame.
        requestAnimationFrame(() => title.current?.focus());
    };
    const choose = (action: () => void) => {
        setMenuOpen(false);
        action();
    };
    const shownName = name || t('project.untitled');
    const message =
        busy || status ? (
            <p
                role={failed ? 'alert' : 'status'}
                className={cn(
                    'text-xs',
                    failed ? 'text-destructive' : 'text-muted-foreground',
                    inHeader && (failed ? 'flex-1 leading-5' : 'min-w-0 truncate')
                )}
            >
                {busy || !status
                    ? t('project.busy')
                    : 'savedTo' in status
                      ? t('project.savedTo', { folder: status.savedTo })
                      : t(`project.${'failure' in status ? status.failure : status.note}`)}
            </p>
        ) : null;

    return (
        <section
            className={
                inHeader
                    ? 'relative flex min-w-0 flex-1 items-center gap-2'
                    : 'space-y-1.5 border-b px-3 py-2'
            }
            aria-label={t('project.title')}
        >
            {draft !== null ? (
                <Input
                    autoFocus
                    aria-label={t('project.name')}
                    placeholder={t('project.untitled')}
                    className={cn('h-8 font-medium', inHeader ? 'w-64' : 'w-full')}
                    value={draft}
                    maxLength={256}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => {
                        onNameChange(draft.trim());
                        setDraft(null);
                    }}
                    onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter') finishRename(draft);
                        else if (e.key === 'Escape') {
                            e.stopPropagation();
                            finishRename(null);
                        }
                    }}
                />
            ) : (
                <Popover open={menuOpen} onOpenChange={setMenuOpen}>
                    <PopoverTrigger asChild>
                        <button
                            ref={title}
                            type="button"
                            data-testid="project-menu"
                            aria-label={`${t('project.menu', { name: shownName })}${unsaved ? ` · ${t('project.unsaved')}` : ''}`}
                            title={shownName}
                            className={cn(
                                'flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted',
                                inHeader ? 'max-w-72' : 'max-w-full'
                            )}
                        >
                            <span className={cn('truncate', !name && 'text-muted-foreground')}>
                                {shownName}
                            </span>
                            {unsaved && (
                                <span
                                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                                    title={t('project.unsaved')}
                                    data-testid="project-unsaved"
                                />
                            )}
                            <ChevronDown
                                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                aria-hidden
                            />
                        </button>
                    </PopoverTrigger>
                    <PopoverContent
                        align="start"
                        data-project-menu=""
                        className="w-60 p-1"
                        onCloseAutoFocus={(e) => {
                            if (!renaming.current) return;
                            renaming.current = false;
                            e.preventDefault();
                        }}
                    >
                        <button
                            type="button"
                            className={MENU_ITEM}
                            disabled={openDisabled}
                            onClick={() => choose(onNew)}
                        >
                            <FileIcon className="h-4 w-4 shrink-0" aria-hidden />
                            {t('project.new')}
                        </button>
                        <button
                            type="button"
                            className={MENU_ITEM}
                            data-testid="project-open-projects"
                            onClick={() => choose(onOpenProjects)}
                        >
                            <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden />
                            {t('project.all')}
                        </button>
                        <button
                            type="button"
                            className={MENU_ITEM}
                            disabled={saveDisabled}
                            onClick={() => choose(() => void save())}
                        >
                            <Save className="h-4 w-4 shrink-0" aria-hidden />
                            <span className="flex-1">{t('project.save')}</span>
                            <kbd className="font-sans text-xs text-muted-foreground" aria-hidden>
                                {shortcutKeys.save}
                            </kbd>
                        </button>
                        {folder !== null && (
                            <button
                                type="button"
                                className={MENU_ITEM}
                                disabled={saveDisabled}
                                data-testid="project-save-as"
                                onClick={() => choose(() => void save({ elsewhere: true }))}
                            >
                                <SaveAll className="h-4 w-4 shrink-0" aria-hidden />
                                {t('project.saveAs')}
                            </button>
                        )}
                        <button
                            type="button"
                            className={MENU_ITEM}
                            disabled={openDisabled}
                            onClick={() => choose(pickFile)}
                        >
                            <FolderOpen className="h-4 w-4 shrink-0" aria-hidden />
                            <span className="flex-1">{t('project.open')}</span>
                            <kbd className="font-sans text-xs text-muted-foreground" aria-hidden>
                                {shortcutKeys.open}
                            </kbd>
                        </button>
                        <button
                            type="button"
                            className={MENU_ITEM}
                            disabled={openDisabled}
                            onClick={() => {
                                renaming.current = true;
                                choose(() => setDraft(name));
                            }}
                        >
                            <Pencil className="h-4 w-4 shrink-0" aria-hidden />
                            {t('project.rename')}
                        </button>
                    </PopoverContent>
                </Popover>
            )}
            <input
                ref={input}
                type="file"
                accept=".kproj"
                data-testid="project-file-input"
                className="hidden"
                disabled={openDisabled}
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void open(file);
                }}
            />
            {failure !== null ? (
                <div
                    className={cn(
                        'flex items-start gap-2 rounded-md border border-destructive/50 bg-popover p-3',
                        inHeader && 'absolute left-0 top-full z-50 mt-2 w-80 shadow-lg'
                    )}
                >
                    <div className="min-w-0 flex-1 space-y-2">
                        {message}
                        {failure.startsWith('folder') && (
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={saveDisabled}
                                    onClick={() => void save({ elsewhere: true })}
                                >
                                    {t('project.saveAs')}
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        void onChooseFolder().then(
                                            (chosen) => chosen && setSaveRequested(true)
                                        );
                                    }}
                                >
                                    {t('project.chooseFolder')}
                                </Button>
                            </div>
                        )}
                    </div>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="-mr-1 -mt-1 h-7 w-7 shrink-0 bg-transparent text-muted-foreground"
                        aria-label={t('common:dialog.close')}
                        title={t('common:dialog.close')}
                        onClick={() => setStatus(null)}
                    >
                        <X aria-hidden />
                    </Button>
                </div>
            ) : (
                message
            )}
            {pending && (
                <dialog
                    ref={dialog}
                    aria-label={t('project.open')}
                    onCancel={(e) => {
                        e.preventDefault();
                        if (!busy) setPending(null);
                    }}
                    className="phone-sheet fixed inset-0 m-auto grid h-fit w-[min(32rem,calc(100vw-2rem))] gap-4 rounded-lg border bg-background p-6 text-foreground shadow-lg backdrop:bg-background/70 backdrop:backdrop-blur-sm"
                >
                    <div className="flex flex-col space-y-2 pr-8 text-left">
                        <h2 className="text-lg font-semibold">
                            {t('project.openTitle', {
                                name: pending.project.state.name || t('project.untitled'),
                            })}
                        </h2>
                        <p className="text-sm text-muted-foreground">{t('project.replace')}</p>
                    </div>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <Button variant="outline" disabled={busy} onClick={() => setPending(null)}>
                            {t('project.cancel')}
                        </Button>
                        <Button disabled={busy || disabled} onClick={restore}>
                            {t('project.open')}
                        </Button>
                    </div>
                    <CornerClose disabled={busy} onClick={() => setPending(null)} />
                </dialog>
            )}
        </section>
    );
}
