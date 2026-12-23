import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Languages } from 'lucide-react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { changeAppLanguage } from '../i18n';
import { languageFromPath } from '../lib/routes';
import {
    getLanguagePreference,
    LANGUAGE_STORAGE_KEY,
    SUPPORTED_LANGUAGES,
    resolveLanguage,
    type LanguagePreference,
} from '../lib/languagePreferences';

/** Keeps two switches on one page alike; storage events only reach other tabs. */
const PREFERENCE_EVENT = 'kromacut:language-preference';

interface LanguageSettingProps {
    compact?: boolean;
    /** Only the icon, for a row of icon buttons. The name shows as a tip. */
    iconOnly?: boolean;
}

export default function LanguageSetting({
    compact: compactRow = false,
    iconOnly = false,
}: LanguageSettingProps) {
    const compact = compactRow || iconOnly;
    const { t } = useTranslation('common');
    const languageId = useId();
    const fromLocation = (): LanguagePreference => {
        const saved = getLanguagePreference();
        const explicit = languageFromPath(window.location.pathname);
        return explicit && explicit !== resolveLanguage(saved) ? explicit : saved;
    };
    const [preference, setPreference] = useState<LanguagePreference>(fromLocation);
    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            if (event.key === LANGUAGE_STORAGE_KEY || event.key === null) {
                setPreference(getLanguagePreference());
            }
        };
        const onLocation = () => setPreference(fromLocation());
        const onPreference = (event: Event) =>
            setPreference((event as CustomEvent<LanguagePreference>).detail);
        window.addEventListener(PREFERENCE_EVENT, onPreference);
        window.addEventListener('storage', onStorage);
        window.addEventListener('popstate', onLocation);
        return () => {
            window.removeEventListener('storage', onStorage);
            window.removeEventListener('popstate', onLocation);
            window.removeEventListener(PREFERENCE_EVENT, onPreference);
        };
    }, []);

    const selectLanguage = async (next: LanguagePreference) => {
        if (pending) return;
        setPending(true);
        setFailed(false);
        try {
            await changeAppLanguage(next);
            window.dispatchEvent(new CustomEvent(PREFERENCE_EVENT, { detail: next }));
        } catch {
            setFailed(true);
        } finally {
            setPending(false);
        }
    };

    return (
        <section
            className={
                compact
                    ? 'relative min-w-0 max-w-full'
                    : 'mt-5 space-y-3 border-t border-border pt-5'
            }
        >
            <label
                htmlFor={languageId}
                className={compact ? 'sr-only' : 'flex items-center gap-2 text-sm font-medium'}
            >
                <Languages aria-hidden="true" className="h-4 w-4" />
                {t('language.title')}
            </label>
            <Select
                value={preference}
                open={open}
                onOpenChange={(next) => {
                    if (!pending || !next) setOpen(next);
                }}
                onValueChange={(value) => void selectLanguage(value as LanguagePreference)}
            >
                {/* Keep the trigger focusable so closing the menu can restore keyboard focus. */}
                <SelectTrigger
                    id={languageId}
                    data-testid={iconOnly ? 'header-language' : 'app-language'}
                    title={iconOnly ? t('language.title') : undefined}
                    aria-disabled={pending}
                    aria-busy={pending}
                    className={
                        iconOnly
                            ? 'h-11 w-10 justify-center rounded-md border-0 p-0 text-muted-foreground shadow-none transition-colors hover:bg-muted/70 hover:text-foreground focus:ring-0 focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-wait aria-disabled:opacity-50 [&>svg:last-child]:hidden'
                            : compact
                              ? 'inline-flex h-11 min-h-11 w-auto max-w-full gap-2 border-0 px-1 text-sm font-normal text-muted-foreground shadow-none transition-colors hover:text-foreground focus:ring-2 motion-reduce:transition-none aria-disabled:cursor-wait aria-disabled:opacity-50'
                              : 'aria-disabled:cursor-wait aria-disabled:opacity-50'
                    }
                >
                    {compact && <Languages aria-hidden="true" className="h-4 w-4 shrink-0" />}
                    {iconOnly ? (
                        <span className="sr-only">
                            <SelectValue />
                        </span>
                    ) : (
                        <SelectValue />
                    )}
                </SelectTrigger>
                <SelectContent
                    align={compact ? 'end' : 'start'}
                    className={
                        compact
                            ? 'z-[110] max-h-72 min-w-56 max-w-[calc(100vw-2.5rem)]'
                            : 'z-[110] max-h-72 w-[var(--radix-select-trigger-width)]'
                    }
                >
                    <SelectItem value="system">{t('language.system')}</SelectItem>
                    {SUPPORTED_LANGUAGES.map(({ code, name }) => (
                        <SelectItem key={code} value={code}>
                            <span lang={code}>{name}</span>
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {pending && (
                <p role="status" className={compact ? 'sr-only' : 'text-xs text-muted-foreground'}>
                    {t('language.loading')}
                </p>
            )}
            {failed && (
                <p
                    role="alert"
                    className={
                        iconOnly
                            ? 'absolute right-0 top-full z-10 w-56 rounded-md border border-border bg-popover p-2 text-xs text-destructive shadow-md'
                            : 'text-xs text-destructive'
                    }
                >
                    {t('language.failed')}
                </p>
            )}
        </section>
    );
}
