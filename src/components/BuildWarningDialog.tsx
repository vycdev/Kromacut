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
} from '@/components/ui/alert-dialog';
import { CornerClose } from '@/components/ui/corner-close';
import { translateMessage } from '../lib/runtimeMessages';
import type { MessageCode } from '../types';

/** Asks before a 3D build that can take long; open while there are `warnings`. */
export function BuildWarningDialog({
    warnings,
    onBuild,
    onCancel,
}: {
    warnings: MessageCode[] | undefined;
    onBuild: () => void;
    onCancel: () => void;
}) {
    const { t } = useTranslation('common');
    return (
        <AlertDialog open={!!warnings} onOpenChange={(open) => !open && onCancel()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('app.performanceWarning')}</AlertDialogTitle>
                    <AlertDialogDescription asChild>
                        <div className="space-y-2">
                            <p>{t('app.slowBuild')}</p>
                            <ul className="list-disc pl-5 space-y-1">
                                {warnings?.map((warning, i) => (
                                    <li key={i}>{translateMessage(warning)}</li>
                                ))}
                            </ul>
                            <p>{t('app.continue')}</p>
                        </div>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t('app.cancel')}</AlertDialogCancel>
                    <AlertDialogAction onClick={onBuild}>{t('app.buildAnyway')}</AlertDialogAction>
                </AlertDialogFooter>
                <CornerClose onClick={onCancel} />
            </AlertDialogContent>
        </AlertDialog>
    );
}
