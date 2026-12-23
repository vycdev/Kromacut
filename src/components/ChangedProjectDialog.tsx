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
import type { ChangedFileChoice } from '../hooks/useProjectWorkspace';

/** Asks before Save replaces a project file that something else changed. */
export function ChangedProjectDialog({
    onChoose,
}: {
    onChoose: (choice: ChangedFileChoice) => void;
}) {
    const { t } = useTranslation('workspace');
    return (
        <AlertDialog open onOpenChange={(open) => !open && onChoose(null)}>
            <AlertDialogContent data-testid="changed-project-dialog">
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('project.changedTitle')}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t('project.changedDescription')}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel onClick={() => onChoose(null)}>
                        {t('project.cancel')}
                    </AlertDialogCancel>
                    <Button variant="outline" onClick={() => onChoose('replace')}>
                        {t('project.changedReplace')}
                    </Button>
                    <AlertDialogAction
                        onClick={(event) => {
                            event.preventDefault();
                            onChoose('copy');
                        }}
                    >
                        {t('project.changedCopy')}
                    </AlertDialogAction>
                </AlertDialogFooter>
                <CornerClose onClick={() => onChoose(null)} />
            </AlertDialogContent>
        </AlertDialog>
    );
}
