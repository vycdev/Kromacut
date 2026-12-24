import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** Shown while the last settings change could not be stored, until it is closed or one can. */
export function SettingsNotSavedNote({ failed }: { failed: boolean }) {
    const { t } = useTranslation('common');
    const [closed, setClosed] = useState(false);
    // The next failure after a working save is news again.
    if (closed && !failed) setClosed(false);
    return (
        // Always mounted, so screen readers announce the note when it appears.
        <div role="status" className="empty:sr-only max-sm:w-full">
            {failed && !closed && (
                <Card
                    data-testid="settings-not-saved-note"
                    className="pointer-events-auto flex max-w-md items-center gap-2 bg-popover py-2 pl-4 pr-2 text-sm shadow-2xl shadow-black/30 motion-safe:animate-in motion-safe:slide-in-from-bottom-5"
                >
                    <span className="min-w-0 flex-1 font-medium">{t('app.settingsNotSaved')}</span>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 shrink-0 bg-transparent text-muted-foreground"
                        aria-label={t('printing:printableFeaturePreview.close')}
                        onClick={() => setClosed(true)}
                    >
                        <X aria-hidden />
                    </Button>
                </Card>
            )}
        </div>
    );
}
