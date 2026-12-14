import { useTranslation } from 'react-i18next';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from './ui/alert-dialog';
import { Button } from './ui/button';

interface Props {
    busy: boolean;
    onSave: () => void;
    onDiscard: () => void;
    onCancel: () => void;
}

/** Asks before a new image or the sample replaces a project with unsaved changes. */
export function UnsavedProjectDialog({ busy, onSave, onDiscard, onCancel }: Props) {
    const { t } = useTranslation('workspace');
    return (
        <AlertDialog
            open
            onOpenChange={(open) => {
                if (!open && !busy) onCancel();
            }}
        >
            <AlertDialogContent data-testid="unsaved-project-dialog">
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('project.unsavedTitle')}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t('project.unsavedDescription')}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy} onClick={onCancel}>
                        {t('project.cancel')}
                    </AlertDialogCancel>
                    <Button variant="outline" disabled={busy} onClick={onDiscard}>
                        {t('project.unsavedDiscard')}
                    </Button>
                    <AlertDialogAction
                        disabled={busy}
                        onClick={(event) => {
                            event.preventDefault();
                            onSave();
                        }}
                    >
                        {t('project.unsavedSave')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
