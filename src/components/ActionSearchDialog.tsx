import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useDocSearch } from '../hooks/useDocSearch';
import {
    APP_ACTIONS,
    searchActions,
    type ActionGroup,
    type ActionNeed,
    type AppAction,
} from '../lib/appActions';
import { searchTerms } from '../lib/docs/search';
import { matchLanguage } from '../lib/languagePreferences';
import { isApplePlatform } from '../lib/utils';
import type { DocLinkTarget } from '../types/docs';

const GROUP_LABELS: Record<ActionGroup, string> = {
    project: 'project.title',
    view: 'actionSearch.view',
    tools: 'toolsCard.title',
    goTo: 'actionSearch.goTo',
    autoPaint: 'printing:autoPaintTab.autoPaint',
    help: 'common:settings.title',
};
const NEED_LABELS: Record<ActionNeed, string> = {
    image: 'actionSearch.needsImage',
    model: 'actionSearch.needsModel',
    view: 'actionSearch.needsModel',
    edit: 'actionSearch.needsEdit',
    autoPaintModel: 'actionSearch.needsAutoPaint',
    results: 'actionSearch.needsAutoPaint',
};
const GUIDE_LIMIT = 6;

interface Item {
    id: string;
    name: string;
    detail?: string;
    keys?: string;
    /** What it still needs, as a `workspace` key; it cannot be chosen before. */
    missing?: string;
    chosen: AppAction | DocLinkTarget;
}

interface Props {
    /** What the workspace has now. */
    has: Record<ActionNeed, boolean>;
    onClose: () => void;
    /** Called once the dialog is gone, so the action can move the focus. */
    onRun: (chosen: AppAction | DocLinkTarget) => void;
}

export default function ActionSearchDialog({ has, onClose, onRun }: Props) {
    const { t, i18n } = useTranslation('workspace');
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const [opener] = useState(() => document.activeElement);
    const chosen = useRef<Item['chosen'] | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const listId = useId();
    const command = isApplePlatform() ? '⌘' : 'Ctrl+';
    const guides = useDocSearch(query, matchLanguage(i18n.resolvedLanguage) ?? 'en');

    const actions = useMemo(
        () =>
            APP_ACTIONS.map((action) => ({
                action,
                name: action.of ? `${t(action.of)}: ${t(action.label)}` : t(action.label),
                also: [GROUP_LABELS[action.group], ...(action.keywords ?? [])]
                    .map((key) => t(key))
                    .join(' '),
            })),
        [t]
    );
    const groups = useMemo(() => {
        const terms = searchTerms(query);
        const byGroup = new Map<ActionGroup, Item[]>();
        for (const { action, name } of searchActions(actions, terms)) {
            const items = byGroup.get(action.group) ?? [];
            byGroup.set(action.group, items);
            const need = has.image ? action.needs : action.needs && 'image';
            items.push({
                id: action.label,
                name,
                keys: action.keys && `${action.command ? command : ''}${action.keys}`,
                missing: need && !has[need] ? NEED_LABELS[need] : undefined,
                chosen: action,
            });
        }
        const found = [...byGroup].map(([group, items]) => ({
            id: group as string,
            title: t(GROUP_LABELS[group]),
            items,
        }));
        const sections = (guides.results ?? []).slice(0, GUIDE_LIMIT).map(({ section }) => ({
            id: `${section.docSlug}#${section.headingSlug ?? ''}`,
            name: section.title,
            detail: section.docTitle === section.title ? undefined : section.docTitle,
            chosen: { docSlug: section.docSlug, headingSlug: section.headingSlug },
        }));
        if (sections.length > 0)
            found.push({ id: 'guides', title: t('common:navigation.guides'), items: sections });
        return found;
    }, [actions, command, guides.results, has, query, t]);
    const items = groups.flatMap((group) => group.items);
    const current = items[Math.min(active, items.length - 1)];
    const optionId = (item: Item) => `${listId}-${item.id}`;

    const run = (item: Item | undefined) => {
        if (!item || item.missing) return;
        chosen.current = item.chosen;
        onClose();
    };
    const move = (to: number) => {
        const next = (to + items.length) % items.length;
        setActive(next);
        document.getElementById(optionId(items[next]))?.scrollIntoView({ block: 'nearest' });
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.nativeEvent.isComposing || items.length === 0) return;
        const at = items.indexOf(current);
        if (event.key === 'ArrowDown') move(at + 1);
        else if (event.key === 'ArrowUp') move(at - 1);
        else if (event.key === 'Enter') run(current);
        else return;
        event.preventDefault();
    };

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                data-action-search=""
                aria-describedby={undefined}
                className="flex max-h-[min(32rem,76dvh)] max-w-xl flex-col gap-0 overflow-hidden p-0 sm:top-[12dvh] sm:translate-y-0"
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    if (chosen.current) onRun(chosen.current);
                    else if (opener instanceof HTMLElement) opener.focus();
                }}
            >
                <DialogTitle className="sr-only">{t('actionSearch.title')}</DialogTitle>
                <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4 max-sm:mt-3">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <input
                        type="text"
                        role="combobox"
                        aria-expanded
                        aria-autocomplete="list"
                        aria-controls={listId}
                        aria-activedescendant={current && optionId(current)}
                        aria-label={t('actionSearch.title')}
                        placeholder={t('actionSearch.title')}
                        autoComplete="off"
                        spellCheck={false}
                        enterKeyHint="go"
                        value={query}
                        onChange={(event) => {
                            setQuery(event.target.value);
                            setActive(0);
                            listRef.current?.scrollTo({ top: 0 });
                        }}
                        onKeyDown={onKeyDown}
                        data-testid="action-search"
                        className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
                    />
                </div>
                <div
                    ref={listRef}
                    id={listId}
                    role="listbox"
                    aria-label={t('actionSearch.title')}
                    className="min-h-0 flex-1 scroll-py-2 overflow-y-auto overscroll-contain p-2"
                >
                    {groups.map((group) => (
                        <div
                            key={group.id}
                            role="group"
                            aria-labelledby={`${listId}-group-${group.id}`}
                            className="pb-2 last:pb-0"
                        >
                            <div
                                id={`${listId}-group-${group.id}`}
                                className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground"
                            >
                                {group.title}
                            </div>
                            {group.items.map((item) => (
                                <div
                                    key={item.id}
                                    id={optionId(item)}
                                    role="option"
                                    aria-selected={item === current}
                                    aria-disabled={!!item.missing || undefined}
                                    onPointerMove={() => {
                                        if (item !== current) setActive(items.indexOf(item));
                                    }}
                                    // Keeps the focus, and the phone keyboard, in the field.
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => run(item)}
                                    className={cn(
                                        'flex min-h-9 items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-sm',
                                        item === current && 'bg-accent text-accent-foreground',
                                        item.missing
                                            ? 'cursor-default text-muted-foreground'
                                            : 'cursor-pointer'
                                    )}
                                >
                                    <span className="min-w-0">{item.name}</span>
                                    <span className="flex max-w-[50%] shrink-0 items-center text-right text-xs text-muted-foreground">
                                        {item.missing ? (
                                            t(item.missing)
                                        ) : item.keys ? (
                                            <kbd className="font-sans" aria-hidden>
                                                {item.keys}
                                            </kbd>
                                        ) : (
                                            item.detail
                                        )}
                                    </span>
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
                {items.length === 0 && (
                    <p role="status" className="px-4 pb-6 pt-2 text-sm text-muted-foreground">
                        {guides.searching && !guides.results && !guides.failed
                            ? t('public:docs.loading')
                            : t('actionSearch.empty')}
                    </p>
                )}
            </DialogContent>
        </Dialog>
    );
}
