import React from 'react';
import { useTranslation } from 'react-i18next';
import LanguageSetting from './LanguageSetting';
import { ShortcutsMenu } from './ShortcutsMenu';
import SettingsDialog, { SECTION_START } from './SettingsDialog';
import { Button } from '@/components/ui/button';
import { DeleteDataDialog, YourDataSetting } from './YourData';
import { SEGMENT_GROUP, segmentClass } from '@/components/ui/segmented';
import {
    AlertCircle,
    BookOpen,
    CheckCircle2,
    ChevronRight,
    Download,
    Github,
    Heart,
    Loader2,
    Moon,
    Sun,
    RefreshCw,
    Settings,
    Monitor,
    MessageCircle,
    FileJson,
    FolderOpen,
    ExternalLink,
    ArrowLeft,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';
import {
    checkForDesktopUpdates,
    isDesktopUpdateSupported,
    openDesktopReleasesPage,
    type VersionInfo,
} from '@/lib/desktopUpdates';
import { useThemeMode } from '@/hooks/useThemeMode';
import type { ThemeMode } from '@/lib/theme';
import {
    getUpdateCheckOnStartup,
    saveUpdateCheckOnStartup,
    subscribeToUpdateCheckOnStartup,
} from '@/lib/updatePreferences';
import {
    getWasmEnabled,
    saveWasmEnabled,
    subscribeToWasmEnabled,
} from '@/lib/experimentalFeatures';
import logo from '../assets/logo.png';
import redditIcon from '../assets/reddit.svg';
import { landingPath, publicPath } from '@/lib/routes';
import { invoke, isTauri } from '@tauri-apps/api/core';
import {
    getAutoPaintDiagnosticsEnabled,
    saveAutoPaintDiagnosticsEnabled,
    subscribeToAutoPaintDiagnosticsEnabled,
} from '@/lib/diagnosticPreferences';
import { openAutoPaintDiagnosticsDirectory } from '@/lib/desktopDiagnostics';
import { localizedReleaseNotes } from '@/lib/localizedReleaseNotes';
import type { SlicerPreference } from '@/lib/slicerPreference';
import type { ProjectFolderSetting } from '@/hooks/useProjectFolder';

interface SlicerSetting {
    preference: SlicerPreference | null;
    /** Opens the slicer chooser to save a different slicer. */
    onChange: () => void;
    /** Forgets the saved slicer, so Open in Slicer asks again. */
    onForget: () => void;
}

interface Props {
    modeTabs: React.ReactNode;
    /** Saves the open project before its data is deleted; undefined while it can't be saved. */
    saveProject?: () => Promise<boolean>;
    /** The project title and its menu; hidden while the guides are open. */
    project?: React.ReactNode;
    notifications: { enabled: boolean; change: (enabled: boolean) => void };
    docsOpen: boolean;
    onBackToApp: () => void;
    actionSearch: React.ReactNode;
    onOpenDocs: () => void;
    /** Desktop only: the slicer Open in Slicer uses without asking. */
    slicer?: SlicerSetting;
    /** Where Save puts projects (#328); hidden where the browser can't save to a folder. */
    projectFolder: ProjectFolderSetting;
}

const appVersion = __APP_VERSION__;
type UpdateCheckStatus = 'idle' | 'checking' | 'available' | 'current' | 'error';
const legalLinks = [
    { path: '/privacy', labelKey: 'public:navigation.privacy' },
    { path: '/terms', labelKey: 'public:navigation.terms' },
    { path: '/awards', labelKey: 'public:navigation.awards' },
] as const;

function useStoredToggle(
    get: () => boolean,
    save: (enabled: boolean) => void,
    subscribe: (listener: (enabled: boolean) => void) => () => void,
    enabled = true
) {
    const [value, setValue] = React.useState(get);
    React.useEffect(() => (enabled ? subscribe(setValue) : undefined), [enabled, subscribe]);
    const update = React.useCallback(
        (next: boolean) => {
            save(next);
            setValue(next);
        },
        [save]
    );
    return [value, update] as const;
}

function SettingsSwitchRow({
    id,
    title,
    description,
    checked,
    onCheckedChange,
    ariaLabel,
    testId,
    icon,
    footer,
}: {
    id: string;
    title: string;
    description: string;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    ariaLabel: string;
    testId?: string;
    icon?: React.ReactNode;
    footer?: React.ReactNode;
}) {
    return (
        <div className="rounded-md border border-border bg-background p-3">
            <div className={`flex ${icon ? 'items-start' : 'items-center'} justify-between gap-4`}>
                <label htmlFor={id} className="min-w-0 cursor-pointer">
                    <div
                        className={
                            icon
                                ? 'flex items-center gap-2 text-sm font-medium text-foreground'
                                : 'text-sm font-medium text-foreground'
                        }
                    >
                        {icon}
                        {title}
                    </div>
                    <div
                        className={
                            icon
                                ? 'mt-1 text-xs leading-5 text-muted-foreground'
                                : 'mt-1 text-xs text-muted-foreground'
                        }
                    >
                        {description}
                    </div>
                </label>
                <Switch
                    id={id}
                    checked={checked}
                    onCheckedChange={onCheckedChange}
                    aria-label={ariaLabel}
                    data-testid={testId}
                />
            </div>
            {footer}
        </div>
    );
}

/** Where Save puts projects: choose, change or forget the folder. */
function ProjectFolderSection({ folder, problem, choose, forget }: ProjectFolderSetting) {
    const { t } = useTranslation('common');
    const titleId = React.useId();
    const currentId = React.useId();
    const chooseRef = React.useRef<HTMLButtonElement>(null);
    return (
        <section
            className="mt-5 space-y-3 border-t border-border pt-5"
            data-testid="settings-project-folder"
        >
            <div>
                <div id={titleId} className="text-sm font-medium text-foreground">
                    {t('settings.folder')}
                </div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t('settings.folderDescription')}
                </p>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-background p-3">
                <div className="min-w-0">
                    <div
                        id={currentId}
                        className="truncate text-sm font-medium text-foreground"
                        title={folder?.shelf.label}
                        data-testid="settings-project-folder-current"
                    >
                        {folder?.shelf.label ?? t('settings.folderNone')}
                    </div>
                    {folder?.shelf.location && (
                        <div
                            className="mt-1 truncate text-xs text-muted-foreground"
                            title={folder.shelf.location}
                        >
                            {folder.shelf.location}
                        </div>
                    )}
                </div>
                <div className="flex flex-shrink-0 items-center gap-2">
                    <Button
                        ref={chooseRef}
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-describedby={`${titleId} ${currentId}`}
                        onClick={() => void choose()}
                        data-testid="settings-project-folder-choose"
                    >
                        {t(folder ? 'settings.folderChange' : 'settings.folderPick')}
                    </Button>
                    {folder && (
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-describedby={`${titleId} ${currentId}`}
                            onClick={() => {
                                // Forget goes away with the folder; keep the focus in the row.
                                chooseRef.current?.focus();
                                void forget();
                            }}
                            data-testid="settings-project-folder-forget"
                        >
                            {t('settings.folderForget')}
                        </Button>
                    )}
                </div>
            </div>
            {problem && (
                <p role="alert" className="text-xs text-destructive">
                    {t(
                        problem === 'readOnly' || problem === 'denied'
                            ? 'settings.folderNotWritable'
                            : 'settings.folderFailed'
                    )}
                </p>
            )}
        </section>
    );
}

export const Header: React.FC<Props> = ({
    modeTabs,
    saveProject,
    project,
    docsOpen,
    onBackToApp,
    actionSearch,
    onOpenDocs,
    slicer,
    projectFolder,
    notifications,
}) => {
    const { t, i18n } = useTranslation('common');
    const [themeMode, setTheme] = useThemeMode();
    const [settingsOpen, setSettingsOpen] = React.useState(false);
    const [deletingData, setDeletingData] = React.useState(false);
    const isDesktopApp = isDesktopUpdateSupported();
    const [checkOnStartup, setStartupUpdateChecks] = useStoredToggle(
        getUpdateCheckOnStartup,
        saveUpdateCheckOnStartup,
        subscribeToUpdateCheckOnStartup,
        isDesktopApp
    );
    const [wasmEnabled, setWasm] = useStoredToggle(
        getWasmEnabled,
        saveWasmEnabled,
        subscribeToWasmEnabled
    );
    const [diagnosticsEnabled, setDiagnostics] = useStoredToggle(
        getAutoPaintDiagnosticsEnabled,
        saveAutoPaintDiagnosticsEnabled,
        subscribeToAutoPaintDiagnosticsEnabled,
        isDesktopApp
    );
    const [diagnosticsError, setDiagnosticsError] = React.useState('');
    const [legalLinkFailed, setLegalLinkFailed] = React.useState(false);
    const [updateStatus, setUpdateStatus] = React.useState<UpdateCheckStatus>('idle');
    const [availableUpdate, setAvailableUpdate] = React.useState<VersionInfo | null>(null);
    const releaseNotes = availableUpdate
        ? localizedReleaseNotes(availableUpdate, i18n.resolvedLanguage)
        : null;
    const [updateError, setUpdateError] = React.useState('');
    const settingsTitleId = React.useId();
    const notificationSwitchId = React.useId();
    const updateStartupSwitchId = React.useId();
    const wasmSwitchId = React.useId();
    const slicerTitleId = React.useId();
    const slicerCurrentId = React.useId();
    const diagnosticsSwitchId = React.useId();
    const settingsButtonRef = React.useRef<HTMLButtonElement>(null);
    const settingsDialogRef = React.useRef<HTMLDivElement>(null);
    const slicerChangeRef = React.useRef<HTMLButtonElement>(null);

    React.useEffect(() => {
        if (!settingsOpen) return;

        const previouslyFocused = document.activeElement as HTMLElement | null;
        const settingsTrigger = settingsButtonRef.current;
        const dialog = settingsDialogRef.current;
        const getFocusable = () =>
            Array.from(
                dialog?.querySelectorAll<HTMLElement>(
                    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
                ) ?? []
                // Sections that are not shown.
            ).filter((element) => element.getClientRects().length > 0);
        getFocusable()[0]?.focus();

        const handleKeyDown = (event: KeyboardEvent) => {
            // Nested shared controls handle Escape/Tab before the settings dialog.
            if (event.defaultPrevented) return;
            if (event.key === 'Escape') {
                setSettingsOpen(false);
                return;
            }
            if (event.key !== 'Tab') return;

            const focusable = getFocusable();
            if (focusable.length === 0) {
                event.preventDefault();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            (previouslyFocused?.isConnected ? previouslyFocused : settingsTrigger)?.focus();
        };
    }, [settingsOpen]);

    React.useEffect(() => {
        if (settingsOpen) return;

        setUpdateStatus('idle');
        setAvailableUpdate(null);
        setUpdateError('');
        setDiagnosticsError('');
    }, [settingsOpen]);

    const handleOpenDiagnosticsDirectory = async () => {
        setDiagnosticsError('');
        try {
            await openAutoPaintDiagnosticsDirectory();
        } catch (error) {
            console.error('Failed to open the diagnostics directory:', error);
            setDiagnosticsError('diagnostics.folderFailed');
        }
    };

    const handleCheckForUpdates = async () => {
        setUpdateStatus('checking');
        setAvailableUpdate(null);
        setUpdateError('');

        try {
            const updateInfo = await checkForDesktopUpdates();
            setAvailableUpdate(updateInfo);
            setUpdateStatus(updateInfo ? 'available' : 'current');
        } catch (error) {
            console.error('Failed to check for updates:', error);
            setUpdateError('updates.checkFailed');
            setUpdateStatus('error');
        }
    };

    const handleDownloadUpdate = async () => {
        try {
            await openDesktopReleasesPage();
        } catch (error) {
            console.error('Failed to open releases page:', error);
            setUpdateError('updates.downloadFailed');
            setUpdateStatus('error');
        }
    };

    const handleLegalLinkClick = async (
        event: React.MouseEvent<HTMLAnchorElement>,
        path: string
    ) => {
        if (!isDesktopApp) {
            setSettingsOpen(false);
            return;
        }
        event.preventDefault();
        setLegalLinkFailed(false);
        try {
            await invoke('open_legal_page', { path });
            setSettingsOpen(false);
        } catch (error) {
            console.error('Failed to open legal page:', error);
            setLegalLinkFailed(true);
        }
    };

    return (
        <header className="h-12 flex items-center justify-between px-4 border-b border-border bg-sidebar">
            <div className="flex min-w-0 flex-1 items-center gap-2">
                {docsOpen ? (
                    <button
                        type="button"
                        onClick={onBackToApp}
                        className="-ml-1 flex cursor-pointer items-center gap-2 rounded-md p-1 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                        aria-label={t('navigation.backToApp')}
                        title={t('navigation.backToApp')}
                    >
                        <img src={logo} alt="" className="h-7 w-auto" />
                        <span className="font-extrabold text-base text-foreground tracking-wide ml-1 select-none max-md:hidden">
                            Kromacut
                        </span>
                    </button>
                ) : (
                    <a
                        href={landingPath(isTauri())}
                        className="flex items-center gap-2 rounded-md p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                        aria-label={t('navigation.home')}
                        title={t('navigation.backHome')}
                    >
                        <img src={logo} alt="Kromacut" className="h-7 w-auto" />
                        <span className="font-extrabold text-base text-foreground tracking-wide ml-1 select-none max-md:hidden">
                            Kromacut
                        </span>
                    </a>
                )}
                {project && (
                    <div
                        className={docsOpen ? 'hidden' : 'flex min-w-0 flex-1 items-center gap-1.5'}
                    >
                        <span className="text-muted-foreground/60 select-none" aria-hidden>
                            /
                        </span>
                        {project}
                    </div>
                )}
            </div>
            {!docsOpen && <div className="w-42 shrink-0 sm:hidden">{modeTabs}</div>}
            <div className="flex items-center justify-end gap-2.5 max-sm:flex-1">
                {actionSearch}
                {!docsOpen && (
                    <Button
                        variant="ghost"
                        onClick={onOpenDocs}
                        data-testid="header-guides"
                        title={t('navigation.guides')}
                        aria-label={t('navigation.guides')}
                        className="h-8 gap-1.5 bg-transparent px-2.5 max-sm:w-8 max-sm:px-0"
                    >
                        <BookOpen className="h-4 w-4" aria-hidden />
                        <span className="max-sm:hidden">{t('navigation.guides')}</span>
                    </Button>
                )}
                {docsOpen && (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onBackToApp}
                        data-testid="docs-back-to-app"
                        className="h-8 gap-1.5 border-border bg-transparent hover:bg-muted hover:border-border"
                    >
                        <ArrowLeft className="h-4 w-4" aria-hidden />
                        {t('navigation.backToApp')}
                    </Button>
                )}
                {!docsOpen && <ShortcutsMenu />}
                <Button
                    ref={settingsButtonRef}
                    size="icon"
                    variant="ghost"
                    onClick={() => setSettingsOpen(true)}
                    title={t('settings.open')}
                    aria-label={t('settings.open')}
                    className="h-8 w-8 bg-transparent"
                >
                    <Settings className="w-4 h-4" />
                </Button>
            </div>
            {settingsOpen && (
                <div
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm"
                    onClick={() => setSettingsOpen(false)}
                >
                    <SettingsDialog
                        ref={settingsDialogRef}
                        titleId={settingsTitleId}
                        updates={isDesktopApp}
                        onClose={() => setSettingsOpen(false)}
                    >
                        <section className="space-y-3">
                            <div className="text-sm font-medium text-foreground">
                                {t('settings.theme')}
                            </div>
                            <div
                                role="group"
                                aria-label={t('settings.theme')}
                                className={cn('grid grid-cols-3 gap-1', SEGMENT_GROUP)}
                            >
                                {(
                                    [
                                        {
                                            value: 'system',
                                            label: t('settings.system'),
                                            icon: Monitor,
                                        },
                                        { value: 'dark', label: t('settings.dark'), icon: Moon },
                                        { value: 'light', label: t('settings.light'), icon: Sun },
                                    ] satisfies Array<{
                                        value: ThemeMode;
                                        label: string;
                                        icon: typeof Monitor;
                                    }>
                                ).map(({ value, label, icon: Icon }) => (
                                    <button
                                        key={value}
                                        type="button"
                                        onClick={() => setTheme(value)}
                                        aria-pressed={themeMode === value}
                                        className={segmentClass(
                                            themeMode === value,
                                            'flex min-h-8 min-w-0 items-center justify-center gap-2 px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:flex-col max-sm:gap-1 max-sm:px-1 max-sm:py-2 max-sm:text-xs'
                                        )}
                                    >
                                        <Icon className="w-4 h-4 shrink-0" />
                                        <span className="[overflow-wrap:anywhere]">{label}</span>
                                    </button>
                                ))}
                            </div>
                        </section>

                        <LanguageSetting />

                        <div className="mt-5 flex items-center justify-between gap-4 border-t border-border pt-5">
                            <label
                                htmlFor={notificationSwitchId}
                                className="min-w-0 cursor-pointer"
                            >
                                <span className="block text-sm font-medium">
                                    {t('settings.notifications')}
                                </span>
                                <span className="mt-1 block text-xs text-muted-foreground">
                                    {t('settings.notificationsDescription')}
                                </span>
                            </label>
                            <Switch
                                id={notificationSwitchId}
                                checked={notifications.enabled}
                                onCheckedChange={notifications.change}
                                aria-label={t('settings.notifications')}
                            />
                        </div>

                        {projectFolder.supported && <ProjectFolderSection {...projectFolder} />}

                        {slicer && (
                            <section
                                className="mt-5 space-y-3 border-t border-border pt-5"
                                data-testid="settings-slicer"
                            >
                                <div>
                                    <div
                                        id={slicerTitleId}
                                        className="text-sm font-medium text-foreground"
                                    >
                                        {t('settings.slicer')}
                                    </div>
                                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                        {t('settings.slicerDescription')}
                                    </p>
                                </div>

                                <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-background p-3">
                                    <div className="min-w-0">
                                        <div
                                            id={slicerCurrentId}
                                            className="truncate text-sm font-medium text-foreground"
                                            title={
                                                slicer.preference?.kind === 'app'
                                                    ? slicer.preference.app.name
                                                    : undefined
                                            }
                                            data-testid="settings-slicer-current"
                                        >
                                            {slicer.preference === null
                                                ? t('settings.slicerAskEveryTime')
                                                : slicer.preference.kind === 'system'
                                                  ? t('workspace:slicerChooser.systemDefault')
                                                  : slicer.preference.app.name}
                                        </div>
                                        {slicer.preference?.kind === 'app' && (
                                            <div
                                                className="mt-1 truncate text-xs text-muted-foreground"
                                                title={slicer.preference.app.path}
                                            >
                                                {slicer.preference.app.path}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-shrink-0 items-center gap-2">
                                        <Button
                                            ref={slicerChangeRef}
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            aria-describedby={`${slicerTitleId} ${slicerCurrentId}`}
                                            onClick={() => {
                                                // The chooser returns focus here once it closes.
                                                settingsButtonRef.current?.focus();
                                                setSettingsOpen(false);
                                                slicer.onChange();
                                            }}
                                            data-testid="settings-slicer-change"
                                        >
                                            {t('settings.slicerChange')}
                                        </Button>
                                        {slicer.preference && (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                aria-describedby={`${slicerTitleId} ${slicerCurrentId}`}
                                                onClick={() => {
                                                    slicer.onForget();
                                                    // Forget disappears, so keep focus in Settings.
                                                    slicerChangeRef.current?.focus();
                                                }}
                                                data-testid="settings-slicer-forget"
                                            >
                                                {t('settings.slicerForget')}
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            </section>
                        )}

                        <YourDataSetting
                            onDelete={() => {
                                // The dialog returns focus here once it closes.
                                settingsButtonRef.current?.focus();
                                setSettingsOpen(false);
                                setDeletingData(true);
                            }}
                        />

                        {isDesktopApp && (
                            <section
                                data-section="advanced"
                                className={cn(
                                    'mt-5 space-y-3 border-t border-border pt-5',
                                    SECTION_START
                                )}
                            >
                                <div>
                                    <div className="text-sm font-medium text-foreground">
                                        {t('diagnostics.title')}
                                    </div>
                                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                        {t('diagnostics.description')}
                                    </p>
                                </div>

                                <SettingsSwitchRow
                                    id={diagnosticsSwitchId}
                                    icon={<FileJson className="h-4 w-4 text-primary" />}
                                    title={t('diagnostics.record')}
                                    description={t('diagnostics.recordDescription')}
                                    checked={diagnosticsEnabled}
                                    onCheckedChange={setDiagnostics}
                                    ariaLabel={t('diagnostics.record')}
                                    footer={
                                        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
                                            <span className="text-xs text-muted-foreground">
                                                {t('diagnostics.newCalculations')}
                                            </span>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                onClick={handleOpenDiagnosticsDirectory}
                                            >
                                                <FolderOpen className="h-4 w-4" />
                                                {t('diagnostics.openFolder')}
                                            </Button>
                                        </div>
                                    }
                                />

                                {diagnosticsError && (
                                    <div
                                        role="alert"
                                        className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-foreground"
                                    >
                                        <AlertCircle className="h-4 w-4 flex-shrink-0 text-destructive" />
                                        {t(diagnosticsError)}
                                    </div>
                                )}
                            </section>
                        )}

                        {isDesktopApp && (
                            <section
                                data-section="updates"
                                className={cn(
                                    'mt-5 space-y-3 border-t border-border pt-5',
                                    SECTION_START
                                )}
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <div className="text-sm font-medium text-foreground">
                                        {t('updates.title')}
                                    </div>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={handleCheckForUpdates}
                                        disabled={updateStatus === 'checking'}
                                        title={t('updates.checkTitle')}
                                    >
                                        {updateStatus === 'checking' ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <RefreshCw className="w-4 h-4" />
                                        )}
                                        {updateStatus === 'checking'
                                            ? t('updates.checking')
                                            : t('updates.check')}
                                    </Button>
                                </div>

                                <SettingsSwitchRow
                                    id={updateStartupSwitchId}
                                    title={t('updates.startup')}
                                    description={t('updates.startupDescription')}
                                    checked={checkOnStartup}
                                    onCheckedChange={setStartupUpdateChecks}
                                    ariaLabel={t('updates.startupLabel')}
                                />

                                <div aria-live="polite" className="space-y-2">
                                    {updateStatus === 'available' && availableUpdate && (
                                        <div className="rounded-md border border-primary/40 bg-primary/10 p-3">
                                            <div className="flex items-start gap-3">
                                                <Download className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-sm font-medium text-foreground">
                                                        {t('updates.available', {
                                                            version: availableUpdate.version,
                                                        })}
                                                    </div>
                                                    {releaseNotes && (
                                                        <div
                                                            lang={releaseNotes.language}
                                                            className="mt-1 line-clamp-2 text-xs text-muted-foreground"
                                                        >
                                                            {releaseNotes.text}
                                                        </div>
                                                    )}
                                                </div>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    onClick={handleDownloadUpdate}
                                                    className="h-8 flex-shrink-0"
                                                >
                                                    <Download className="w-4 h-4" />
                                                    {t('updates.download')}
                                                </Button>
                                            </div>
                                        </div>
                                    )}

                                    {updateStatus === 'current' && (
                                        <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-foreground">
                                            <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-500" />
                                            {t('updates.current')}
                                        </div>
                                    )}

                                    {updateStatus === 'error' && (
                                        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-foreground">
                                            <AlertCircle className="h-4 w-4 flex-shrink-0 text-destructive" />
                                            {t(updateError)}
                                        </div>
                                    )}
                                </div>
                            </section>
                        )}

                        <section
                            data-section="advanced"
                            className={cn(
                                'mt-5 space-y-3 border-t border-border pt-5',
                                !isDesktopApp && SECTION_START
                            )}
                        >
                            <div className="text-sm font-medium text-foreground">
                                {t('settings.experimental')}
                            </div>
                            <SettingsSwitchRow
                                id={wasmSwitchId}
                                title={t('settings.wasm')}
                                description={t('settings.wasmDescription')}
                                checked={wasmEnabled}
                                onCheckedChange={setWasm}
                                ariaLabel={t('settings.wasmEnable')}
                                testId="settings-wasm-switch"
                            />
                        </section>

                        <section
                            data-section="about"
                            className={cn(
                                'mt-5 space-y-3 border-t border-border pt-5',
                                SECTION_START
                            )}
                        >
                            <div className="text-sm font-medium text-foreground">
                                {t('settings.resources')}
                            </div>
                            <div className="space-y-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSettingsOpen(false);
                                        onOpenDocs();
                                    }}
                                    className="group flex w-full items-center gap-3 rounded-lg bg-muted/50 px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <span className="flex size-7 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                                        <BookOpen className="h-4 w-4" />
                                    </span>
                                    <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">
                                        {t('settings.docs')}
                                    </span>
                                    <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                                </button>

                                <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/30 p-1 min-[520px]:grid-cols-4">
                                    {[
                                        {
                                            href: 'https://discord.gg/nU63sFMcnX',
                                            label: 'Discord',
                                            icon: (
                                                <MessageCircle
                                                    aria-hidden="true"
                                                    className="h-4 w-4 flex-shrink-0 text-indigo-500"
                                                />
                                            ),
                                        },
                                        {
                                            href: 'https://www.reddit.com/r/kromacut/',
                                            label: 'Reddit',
                                            ariaLabel: t('settings.reddit'),
                                            icon: (
                                                <img
                                                    src={redditIcon}
                                                    alt=""
                                                    className="h-4 w-4 flex-shrink-0 dark:invert"
                                                />
                                            ),
                                        },
                                        {
                                            href: 'https://github.com/vycdev/Kromacut',
                                            label: 'GitHub',
                                            icon: (
                                                <Github
                                                    aria-hidden="true"
                                                    className="h-4 w-4 flex-shrink-0 text-foreground"
                                                />
                                            ),
                                        },
                                        {
                                            href: 'https://www.patreon.com/cw/vycdev',
                                            label: 'Patreon',
                                            ariaLabel: t('settings.patreon'),
                                            icon: (
                                                <Heart className="h-4 w-4 flex-shrink-0 text-rose-400" />
                                            ),
                                        },
                                    ].map((item) => (
                                        <a
                                            key={item.label}
                                            href={item.href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={() => setSettingsOpen(false)}
                                            aria-label={item.ariaLabel}
                                            className="flex items-center justify-center gap-2 rounded-md px-2 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-background hover:text-foreground hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            {item.icon}
                                            {item.label}
                                        </a>
                                    ))}
                                </div>
                                <div className="grid gap-1 min-[520px]:grid-cols-2">
                                    {legalLinks.map((link) => {
                                        const path = publicPath(link.path);
                                        return (
                                            <a
                                                key={link.path}
                                                href={
                                                    isDesktopApp
                                                        ? `https://kromacut.com${path}`
                                                        : path
                                                }
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                onClick={(event) =>
                                                    handleLegalLinkClick(event, path)
                                                }
                                                onAuxClick={(event) => {
                                                    if (event.button === 1) {
                                                        void handleLegalLinkClick(event, path);
                                                    }
                                                }}
                                                className="flex items-center justify-between gap-2 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            >
                                                <span>{t(link.labelKey)}</span>
                                                <ExternalLink
                                                    aria-hidden="true"
                                                    className="h-4 w-4 flex-shrink-0"
                                                />
                                            </a>
                                        );
                                    })}
                                </div>
                                {legalLinkFailed && (
                                    <p role="alert" className="text-sm text-destructive">
                                        {t('settings.openLinkFailed')}
                                    </p>
                                )}
                            </div>
                        </section>

                        <div
                            data-section="about"
                            className="mt-5 flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground"
                        >
                            <span>Kromacut</span>
                            <span className="font-mono">v{appVersion}</span>
                        </div>
                    </SettingsDialog>
                </div>
            )}
            {deletingData && (
                <DeleteDataDialog
                    saveProject={saveProject}
                    onClose={() => setDeletingData(false)}
                />
            )}
        </header>
    );
};
