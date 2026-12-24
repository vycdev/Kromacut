import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ImageImportError } from '../hooks/useImageImport';
import type { HistoryNotice as HistoryNoticeState } from '../hooks/useProjectHistory';

function importErrorMessage(error: ImageImportError, t: TFunction<'common'>): string {
    if (error.kind === 'notImage') return t('app.uploadImage');
    if (error.kind === 'unsupportedFormat') {
        return t('app.unsupportedFormat', { name: error.name, format: error.format });
    }
    if (error.kind === 'dataFile') {
        if (error.fileKind === 'project') return t('app.dataFileProject', { name: error.name });
        if (error.fileKind === 'profile') return t('app.dataFileProfile', { name: error.name });
        return t('app.dataFilePalette', { name: error.name });
    }
    if (error.kind === 'tooLarge') {
        const values = {
            name: error.name,
            width: error.width,
            height: error.height,
            maxSize: `${error.maxSquareSide}×${error.maxSquareSide}`,
        };
        return error.keptImage
            ? t('app.imageTooLarge', values)
            : t('app.imageTooLargeNoImage', values);
    }
    return error.keptImage
        ? t('app.imageDecodeFailed', { name: error.name })
        : t('app.imageDecodeFailedNoImage', { name: error.name });
}

const DISMISS_BUTTON = 'h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground';

/** Why an image could not be opened, over the canvas or the start screen. */
export function ImageImportErrorNotice({
    error,
    startScreen,
    onDismiss,
}: {
    error: ImageImportError;
    startScreen: boolean;
    onDismiss: () => void;
}) {
    const { t } = useTranslation('common');
    return (
        <div
            role="alert"
            data-testid="image-import-error"
            className={cn(
                'absolute left-4 right-4 z-30 flex items-start gap-3 rounded-md border border-destructive/50 bg-background/95 p-4 text-sm break-words',
                // On the start screen the buttons sit at the bottom, so the error goes on top.
                startScreen ? 'top-4' : 'bottom-4'
            )}
        >
            <div className="min-w-0 flex-1">
                <p className="font-semibold text-destructive">{t('app.imageImportFailed')}</p>
                <p className="mt-1 text-muted-foreground">{importErrorMessage(error, t)}</p>
            </div>
            <Button
                variant="ghost"
                size="icon"
                onClick={onDismiss}
                aria-label={t('app.dismissImageImportError')}
                className={DISMISS_BUTTON}
            >
                <X className="h-4 w-4" />
            </Button>
        </div>
    );
}

/** What went wrong rebuilding a project's undo steps. */
export function HistoryNotice({
    notice,
    onDismiss,
}: {
    notice: HistoryNoticeState;
    onDismiss: () => void;
}) {
    const { t } = useTranslation('common');
    const message = () => {
        if (notice.kind === 'unreadable')
            return t('workspace:history.unreadable', { steps: notice.count });
        if (notice.kind === 'failed') return t('workspace:history.failed', { steps: notice.count });
        return notice.version
            ? t('workspace:history.mismatch', { version: notice.version })
            : t('workspace:history.mismatchUnknown');
    };
    return (
        <div
            role="status"
            data-testid="history-notice"
            className="absolute bottom-4 left-4 right-4 z-30 flex items-start gap-3 rounded-md border border-amber-500/50 bg-background/95 p-4 text-sm break-words"
        >
            <p className="min-w-0 flex-1">{message()}</p>
            <Button
                variant="ghost"
                size="icon"
                onClick={onDismiss}
                aria-label={t('workspace:history.dismiss')}
                className={DISMISS_BUTTON}
            >
                <X className="h-4 w-4" />
            </Button>
        </div>
    );
}
