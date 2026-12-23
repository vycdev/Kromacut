import * as React from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useTranslation } from 'react-i18next';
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
import { CornerClose } from '@/components/ui/corner-close';
import { saveBlobToFile } from '@/hooks/saveBlobToFile';
import { messageCode } from '@/lib/messageCode';
import { loadCustomPalettes } from '@/lib/paletteManager';
import { PRINT_PROFILE_EXTENSION, printProfileFile } from '@/lib/printProfile';
import { loadPrintProfiles } from '@/lib/printProfileStorage';
import {
    createProfile,
    exportProfileBlob,
    loadFilamentLibrary,
    loadProfiles,
    storedProfileRecord,
} from '@/lib/profileManager';
import { forgetProjectFolder } from '@/lib/projectFolder';
import { countProjectCopies, deleteStoredData, measureStoredData } from '@/lib/storedData';

/** Below a megabyte in kB, so a few settings don't read as 0 MB. */
function formatSize(bytes: number, locale?: string) {
    const megabytes = bytes >= 1e6;
    return new Intl.NumberFormat(locale, {
        style: 'unit',
        unit: megabytes ? 'megabyte' : 'kilobyte',
        maximumFractionDigits: megabytes && bytes < 1e8 ? 1 : 0,
    }).format(megabytes ? bytes / 1e6 : Math.ceil(bytes / 1000));
}

const jsonFile = (value: unknown) =>
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });

/** The Settings row with the stored size and Delete…. */
export function YourDataSetting({ onDelete }: { onDelete: () => void }) {
    const { t, i18n } = useTranslation('common');
    const [bytes, setBytes] = React.useState<number | null>(null);
    React.useEffect(() => {
        let current = true;
        measureStoredData().then(
            (size) => {
                if (current) setBytes(size);
            },
            (error) => console.warn('Could not measure the stored data', error)
        );
        return () => {
            current = false;
        };
    }, []);
    return (
        <section className="mt-5 flex items-center justify-between gap-4 border-t border-border pt-5">
            <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">{t('yourData.title')}</div>
                <p className="mt-1 text-xs text-muted-foreground" data-testid="stored-data-size">
                    {t('yourData.size', {
                        size: bytes === null ? '…' : formatSize(bytes, i18n.resolvedLanguage),
                    })}
                </p>
            </div>
            <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onDelete}
                data-testid="delete-stored-data"
            >
                {t('yourData.delete')}
            </Button>
        </section>
    );
}

type Problem = 'messages:files.writeFailed' | 'yourData.deleteFailed';

interface DeleteDataDialogProps {
    /** Saves the open project to a file; undefined while there is none or it can't be saved. */
    saveProject?: () => Promise<unknown>;
    onClose: () => void;
}

/** Lists everything Kromacut would delete, with a way to save what can be saved first. */
export function DeleteDataDialog({ saveProject, onClose }: DeleteDataDialogProps) {
    const { t } = useTranslation('common');
    const [profiles] = React.useState(loadProfiles);
    const [library] = React.useState(loadFilamentLibrary);
    const [palettes] = React.useState(() => loadCustomPalettes());
    const [printProfiles] = React.useState(loadPrintProfiles);
    const [projectCopies, setProjectCopies] = React.useState(0);
    const [busy, setBusy] = React.useState(false);
    const [problem, setProblem] = React.useState<Problem | null>(null);

    React.useEffect(() => {
        if (busy) return;
        let current = true;
        countProjectCopies().then(
            (count) => {
                if (current) setProjectCopies(count);
            },
            (error) => console.warn('Could not count the project copies', error)
        );
        return () => {
            current = false;
        };
        // Saving the project first adds a copy.
    }, [busy]);

    const deleteAll = async () => {
        // The desktop app keeps its choice of folder outside the web storage.
        if (isTauri()) await forgetProjectFolder();
        await deleteStoredData(() => window.location.reload());
    };

    const run = async (work: () => Promise<unknown>, failure: Problem) => {
        setBusy(true);
        setProblem(null);
        try {
            await work();
        } catch (error) {
            console.error('Your data:', error);
            setProblem(failure);
        } finally {
            setBusy(false);
        }
    };

    const rows: Array<{ id: string; name: string; save?: () => Promise<unknown> }> = [
        { id: 'project', name: t('yourData.image'), save: saveProject },
        {
            id: 'profiles',
            name: t('yourData.profiles', { number: profiles.length }),
            save: profiles.length
                ? () =>
                      saveBlobToFile(jsonFile(profiles.map(storedProfileRecord)), {
                          defaultFileName: 'kromacut-profiles.kfil',
                          extension: 'kfil',
                          filterName: messageCode('messages:files.profile'),
                      })
                : undefined,
        },
        {
            id: 'library',
            name: t('yourData.library', { number: library.length }),
            save: library.length
                ? () =>
                      saveBlobToFile(exportProfileBlob(createProfile('Filament library', library)), {
                          defaultFileName: 'kromacut-filament-library.kfil',
                          extension: 'kfil',
                          filterName: messageCode('messages:files.profile'),
                      })
                : undefined,
        },
        {
            id: 'print-profiles',
            name: t('yourData.printProfiles', { number: printProfiles.length }),
            save: printProfiles.length
                ? () =>
                      saveBlobToFile(
                          new Blob([printProfileFile(printProfiles)], { type: 'application/json' }),
                          {
                              defaultFileName: `kromacut-print-profiles.${PRINT_PROFILE_EXTENSION}`,
                              extension: PRINT_PROFILE_EXTENSION,
                              filterName: messageCode('messages:files.printProfile'),
                          }
                      )
                : undefined,
        },
        {
            id: 'palettes',
            name: t('yourData.palettes', { number: palettes.length }),
            save: palettes.length
                ? () =>
                      saveBlobToFile(jsonFile(palettes), {
                          defaultFileName: 'kromacut-palettes.kpal',
                          extension: 'kpal',
                          filterName: messageCode('messages:files.palette'),
                      })
                : undefined,
        },
    ];

    return (
        <AlertDialog
            open
            onOpenChange={(open) => {
                if (!open && !busy) onClose();
            }}
        >
            <AlertDialogContent
                className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
                data-testid="delete-data-dialog"
            >
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('yourData.confirmTitle')}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t('yourData.confirmDescription')}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <ul className="divide-y divide-border rounded-md border border-border text-sm">
                    {rows.map(({ id, name, save }) => (
                        <li
                            key={id}
                            className="flex min-h-12 items-center justify-between gap-3 py-2 pl-3 pr-2"
                        >
                            <span id={`your-data-${id}`} className="min-w-0">
                                {name}
                            </span>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="shrink-0"
                                disabled={busy || !save}
                                aria-describedby={`your-data-${id}`}
                                data-testid={`save-${id}-first`}
                                onClick={() => save && void run(save, 'messages:files.writeFailed')}
                            >
                                {t('yourData.save')}
                            </Button>
                        </li>
                    ))}
                    {projectCopies > 0 && (
                        <li className="flex min-h-12 items-center px-3 py-2">
                            {t('yourData.projectCopies', { number: projectCopies })}
                        </li>
                    )}
                    <li className="flex min-h-12 items-center px-3 py-2">
                        {t('yourData.settings')}
                    </li>
                </ul>
                <p className="text-sm text-muted-foreground">{t('yourData.filesStay')}</p>
                {problem && (
                    <p role="alert" className="text-sm text-destructive">
                        {t(problem)}
                    </p>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>
                        {t('workspace:project.cancel')}
                    </AlertDialogCancel>
                    <Button
                        type="button"
                        variant="destructive"
                        disabled={busy}
                        data-testid="confirm-delete-data"
                        onClick={() => void run(deleteAll, 'yourData.deleteFailed')}
                    >
                        {t('yourData.confirm')}
                    </Button>
                </AlertDialogFooter>
                <CornerClose onClick={onClose} disabled={busy} />
            </AlertDialogContent>
        </AlertDialog>
    );
}
