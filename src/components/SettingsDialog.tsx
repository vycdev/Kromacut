import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Info, SlidersHorizontal, Wrench, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const SECTIONS = [
    { id: 'general', icon: SlidersHorizontal, label: 'settings.general' },
    { id: 'updates', icon: Download, label: 'updates.title' },
    { id: 'advanced', icon: Wrench, label: 'settings.advanced' },
    { id: 'about', icon: Info, label: 'settings.about' },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

/** The settings with another section than General, shown only while that section is picked. */
const ONLY: Record<SectionId, string> = {
    general: 'sm:[&>[data-section]]:hidden',
    updates: 'sm:[&>:not([data-section=updates])]:hidden',
    advanced: 'sm:[&>:not([data-section=advanced])]:hidden',
    about: 'sm:[&>:not([data-section=about])]:hidden',
};

/** For the first setting of a section, which has nothing above it to be divided from. */
export const SECTION_START = 'sm:mt-0 sm:border-t-0 sm:pt-0';

interface Props {
    titleId: string;
    /** Whether there are update settings, which only the desktop app has. */
    updates: boolean;
    onClose: () => void;
    /** The settings. `data-section` puts one in a section; without it, it is in General. */
    children: React.ReactNode;
    ref?: React.Ref<HTMLDivElement>;
}

/** Settings with its sections on the left. Phones show all of them on one page. */
export default function SettingsDialog({ titleId, updates, onClose, children, ref }: Props) {
    const { t } = useTranslation('common');
    const [section, setSection] = React.useState<SectionId>('general');
    const contentRef = React.useRef<HTMLDivElement>(null);
    return (
        <div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="phone-sheet max-h-[min(90vh,42rem)] w-[min(92vw,46rem)] overflow-y-auto scroll-pt-16 rounded-lg border border-border bg-popover text-popover-foreground shadow-2xl sm:flex sm:h-[min(90vh,39rem)] sm:flex-col sm:overflow-hidden"
        >
            <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-4 border-b bg-popover px-5 py-3">
                <h2 id={titleId} className="text-lg font-semibold text-foreground">
                    {t('settings.title')}
                </h2>
                <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={onClose}
                    aria-label={t('settings.close')}
                    title={t('settings.close')}
                    className="h-8 w-8 bg-transparent"
                >
                    <X className="w-4 h-4" />
                </Button>
            </div>
            <div className="sm:flex sm:min-h-0 sm:flex-1">
                <nav
                    aria-labelledby={titleId}
                    className="w-44 shrink-0 space-y-1 overflow-y-auto border-r border-border p-3 max-sm:hidden"
                >
                    {SECTIONS.filter(({ id }) => updates || id !== 'updates').map(
                        ({ id, icon: Icon, label }) => (
                            <button
                                key={id}
                                type="button"
                                aria-current={section === id ? 'true' : undefined}
                                data-testid={`settings-section-${id}`}
                                onClick={() => {
                                    setSection(id);
                                    contentRef.current?.scrollTo({ top: 0 });
                                }}
                                className={cn(
                                    'flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-3 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                    section === id
                                        ? 'bg-muted font-medium text-foreground'
                                        : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                                )}
                            >
                                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                                <span className="min-w-0 [overflow-wrap:anywhere]">{t(label)}</span>
                            </button>
                        )
                    )}
                </nav>
                <div
                    ref={contentRef}
                    className={cn(
                        'p-5 max-sm:pb-0 sm:min-w-0 sm:flex-1 sm:overflow-y-auto',
                        ONLY[section]
                    )}
                >
                    {children}
                </div>
            </div>
        </div>
    );
}
