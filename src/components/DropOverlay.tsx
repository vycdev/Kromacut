import { FileImage } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Shown over the whole window while a file that can be opened is dragged across it. */
export default function DropOverlay() {
    const { t } = useTranslation('workspace');
    return (
        <div
            role="status"
            data-testid="drop-overlay"
            // The window handles the drop; the overlay must not become a drag target itself.
            className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm"
        >
            <div className="flex w-full max-w-xl flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary bg-background px-6 py-16 text-center">
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-foreground">
                    <FileImage className="h-7 w-7" aria-hidden />
                </span>
                <p className="mt-2 text-xl font-bold">{t('dropOverlay.title')}</p>
                <p className="text-sm text-muted-foreground">{t('dropOverlay.description')}</p>
            </div>
        </div>
    );
}
