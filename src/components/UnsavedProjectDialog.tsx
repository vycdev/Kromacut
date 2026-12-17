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
import { CornerClose } from '@/components/ui/corner-close';

interface Props {
    busy: boolean;
    /** False while the project can't be saved, such as during Crop or another import. */
    canSave: boolean;
    /** The image is past the size a project holds, so it can never be saved as it is. */
    imageTooLarge?: boolean;
    onSave: () => void;
    onDiscard: () => void;
    onCancel: () => void;
}

/** Asks before a new image or the sample replaces a project with unsaved changes. */
export function UnsavedProjectDialog({
    busy,
    canSave,
    imageTooLarge = false,
    onSave,
    onDiscard,
    onCancel,
}: Props) {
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
                    {!canSave && !busy && (
                        <p className="text-sm text-muted-foreground">
                            {t(
                                imageTooLarge
                                    ? 'project.imageTooLarge'
                                    : 'project.unsavedCannotSave'
                            )}
                        </p>
                    )}
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy} onClick={onCancel}>
                        {t('project.cancel')}
                    </AlertDialogCancel>
                    <Button variant="outline" disabled={busy} onClick={onDiscard}>
                        {t('project.unsavedDiscard')}
                    </Button>
                    <AlertDialogAction
                        disabled={busy || !canSave}
                        onClick={(event) => {
                            event.preventDefault();
                            onSave();
                        }}
                    >
                        {t('project.unsavedSave')}
                    </AlertDialogAction>
                </AlertDialogFooter>
                <CornerClose onClick={onCancel} disabled={busy} />
            </AlertDialogContent>
        </AlertDialog>
    );
}
