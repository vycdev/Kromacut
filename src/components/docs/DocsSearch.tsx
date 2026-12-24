import { useRef, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { buildDocsPath } from '@/lib/docs/navigation';
import { highlightTerms, searchTerms, type DocSearchResult } from '@/lib/docs/search';
import type { DocLinkTarget } from '@/types/docs';

interface Props {
    query: string;
    onQueryChange: (query: string) => void;
    /** null while the guides load. */
    results: DocSearchResult[] | null;
    failed: boolean;
    onNavigate: (target: DocLinkTarget) => void;
}

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
    return highlightTerms(text, terms).map((piece, index) =>
        piece.match ? (
            <mark key={index} className="bg-transparent font-bold text-foreground">
                {piece.text}
            </mark>
        ) : (
            <span key={index}>{piece.text}</span>
        )
    );
}

/** The guides' search box, and its results in place of the contents list. */
export default function DocsSearch({ query, onQueryChange, results, failed, onNavigate }: Props) {
    const { t } = useTranslation('public');
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLUListElement>(null);
    const searching = query.trim() !== '';
    const terms = searchTerms(query);
    const links = () => Array.from(list.current?.querySelectorAll<HTMLElement>('a') ?? []);

    // Arrow keys move between the box and the results; Enter in the box opens the first one.
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape' && query) {
            event.preventDefault();
            onQueryChange('');
            input.current?.focus();
            return;
        }
        const items = links();
        const at = items.indexOf(document.activeElement as HTMLElement);
        if (event.key === 'Enter' && event.target === input.current) {
            items[0]?.click();
        } else if (event.key === 'ArrowDown' && at < items.length - 1) {
            event.preventDefault();
            items[at + 1].focus();
        } else if (event.key === 'ArrowUp' && at >= 0) {
            event.preventDefault();
            (at === 0 ? input.current : items[at - 1])?.focus();
        }
    };

    return (
        <div role="search" onKeyDown={onKeyDown}>
            <div className="relative">
                <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                />
                <Input
                    ref={input}
                    type="text"
                    enterKeyHint="search"
                    autoComplete="off"
                    spellCheck={false}
                    value={query}
                    onChange={(event) => onQueryChange(event.target.value)}
                    placeholder={t('docs.search')}
                    aria-label={t('docs.search')}
                    aria-keyshortcuts="/"
                    data-testid="docs-search"
                    className="peer h-9 px-8.5"
                />
                {!query && (
                    <kbd
                        aria-hidden
                        className="pointer-events-none absolute right-2 top-1/2 inline-flex h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded border border-border bg-muted/50 px-1 font-sans text-xs font-semibold text-muted-foreground peer-focus:hidden [@media(hover:none)]:hidden"
                    >
                        /
                    </kbd>
                )}
                {query && (
                    <button
                        type="button"
                        onClick={() => {
                            onQueryChange('');
                            input.current?.focus();
                        }}
                        aria-label={t('docs.clearSearch')}
                        title={t('docs.clearSearch')}
                        className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <X className="h-4 w-4" aria-hidden />
                    </button>
                )}
            </div>
            {searching && (
                <p
                    role={failed ? 'alert' : 'status'}
                    className={
                        results?.length ? 'sr-only' : 'px-2.5 py-3 text-sm text-muted-foreground'
                    }
                >
                    {failed
                        ? t('docs.searchFailed')
                        : results === null
                          ? t('docs.loading')
                          : results.length === 0
                            ? t('docs.noResults')
                            : t('docs.resultCount', { count: results.length })}
                </p>
            )}
            {searching && !!results?.length && (
                <ul ref={list} className="mt-2 space-y-0.5" data-testid="docs-search-results">
                    {results.map(({ section, excerpt }) => {
                        const target = {
                            docSlug: section.docSlug,
                            headingSlug: section.headingSlug,
                        };
                        return (
                            <li key={`${section.docSlug}#${section.headingSlug ?? ''}`}>
                                <a
                                    href={buildDocsPath(target.docSlug, target.headingSlug)}
                                    onClick={(event) => {
                                        event.preventDefault();
                                        onNavigate(target);
                                    }}
                                    className="block rounded-md px-2.5 py-2 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <span className="block text-sm font-medium text-foreground">
                                        <Highlighted text={section.title} terms={terms} />
                                    </span>
                                    {section.docTitle !== section.title && (
                                        <span className="block text-xs text-primary">
                                            {section.docTitle}
                                        </span>
                                    )}
                                    {excerpt && (
                                        <span className="mt-0.5 line-clamp-2 text-xs leading-4.5 text-muted-foreground">
                                            <Highlighted text={excerpt} terms={terms} />
                                        </span>
                                    )}
                                </a>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
