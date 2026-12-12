import { Bell, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAppNotifications } from '@/hooks/useAppNotifications';
import { matchLanguage } from '@/lib/languagePreferences';

export function AppNotificationCard() {
    const { t, i18n } = useTranslation('common');
    const { current, dismiss } = useAppNotifications();
    const language = matchLanguage(i18n.resolvedLanguage) ?? 'en';
    const translation = current?.translations[language];
    const copy = translation ?? current;

    return (
        <div role="status" aria-live="polite" className="empty:hidden">
            {copy && (
                <section
                    key={current?.id}
                    aria-labelledby="announcement-title"
                    data-testid="app-notification"
                    className="pointer-events-auto w-[min(24rem,calc(100vw-2rem))] motion-safe:animate-in motion-safe:slide-in-from-bottom-5"
                >
                    <Card className="flex items-start gap-3 border-primary/60 bg-card p-4 shadow-2xl shadow-black/30">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                            <Bell aria-hidden="true" className="size-4" />
                        </span>
                        <div
                            lang={translation ? language : 'en'}
                            className="max-h-[40dvh] min-w-0 flex-1 space-y-1.5 overflow-auto [overflow-wrap:anywhere]"
                        >
                            <h4
                                id="announcement-title"
                                dir="auto"
                                className="text-sm font-semibold"
                            >
                                {copy.title}
                            </h4>
                            <p
                                dir="auto"
                                className="whitespace-pre-line text-xs leading-5 text-muted-foreground"
                            >
                                {copy.message}
                            </p>
                        </div>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="-mr-2 -mt-2 size-8 shrink-0 text-muted-foreground"
                            aria-label={t('settings.dismissAnnouncement')}
                            onClick={dismiss}
                        >
                            <X aria-hidden="true" className="size-4" />
                        </Button>
                    </Card>
                </section>
            )}
        </div>
    );
}
