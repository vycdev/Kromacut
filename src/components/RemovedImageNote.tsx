import { useTranslation } from 'react-i18next';
import { Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** Shown after Remove image, until it is closed or another image takes its place. */
export function RemovedImageNote({
    shown,
    onUndo,
    onClose,
}: {
    shown: boolean;
    onUndo: () => void;
    onClose: () => void;
}) {
    const { t } = useTranslation('workspace');
    return (
        // Always mounted, so screen readers announce the note when it appears.
        <div role="status" className="empty:sr-only max-sm:w-full">
            {shown && (
                <Card
                    data-testid="removed-image-note"
                    className="pointer-events-auto flex items-center gap-2 bg-popover py-2 pl-4 pr-2 text-sm shadow-2xl shadow-black/30 motion-safe:animate-in motion-safe:slide-in-from-bottom-5"
                >
                    <span className="mr-4 min-w-0 flex-1 font-medium">
                        {t('previewActions.imageRemoved')}
                    </span>
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-8"
                        // The toolbar has its own Undo, for the last edit.
                        aria-label={t('history.undoStep', {
                            step: t('previewActions.removeImage'),
                        })}
                        onClick={onUndo}
                    >
                        <Undo2 aria-hidden />
                        {t('previewActions.undo')}
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 shrink-0 bg-transparent text-muted-foreground"
                        aria-label={t('printing:printableFeaturePreview.close')}
                        onClick={onClose}
                    >
                        <X aria-hidden />
                    </Button>
                </Card>
            )}
        </div>
    );
}
