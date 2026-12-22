import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { docs, defaultDocSlug } from '@/docs';
import type { DocLinkTarget, DocRecord, TocEntry } from '@/types/docs';
import { applyDocSeo } from '@/lib/seo';
import { buildDocsPath, parseDocsLocation } from '@/lib/docs/navigation';
import NotFoundPage from '@/components/NotFoundPage';
import DocsSearch from './DocsSearch';
import MarkdownRenderer from './MarkdownRenderer';
import { useDocSearch } from '@/hooks/useDocSearch';
import { useLocalizedDoc } from '@/hooks/useLocalizedDoc';
import { isOverlayOpen, isTyping } from '@/hooks/shortcutContext';
import { matchLanguage } from '@/lib/languagePreferences';

function getInitialTarget(): DocLinkTarget | null {
    if (typeof window === 'undefined') return { docSlug: defaultDocSlug };
    return parseDocsLocation(window.location);
}

function findDoc(slug: string | undefined): DocRecord | undefined {
    return docs.find((entry) => entry.meta.slug === slug);
}

function tocIndent(entry: TocEntry) {
    return Math.max(0, entry.depth - 1) * 12;
}

const DOC_NAV_GROUPS = [
    {
        id: 'start-here',
        label: 'docs.startHere',
        nested: false,
        slugs: ['overview', 'quick-start'],
    },
    {
        id: '3d-workflow',
        label: 'docs.printing',
        nested: true,
        slugs: [
            '3d-mode',
            'auto-paint',
            'flat-paint',
            'calibration-workflows',
            'calibration-theory',
            'community-profiles',
            'multi-head-printing',
            'generating-exporting-output',
        ],
    },
    {
        id: '2d-workflow',
        label: 'docs.preparation',
        nested: true,
        slugs: ['loading-images', 'image-adjustments', 'reducing-colors', 'dedithering-cleanup'],
    },
    {
        id: 'reference',
        label: 'docs.reference',
        nested: false,
        slugs: ['settings-and-controls', 'troubleshooting', 'faq'],
    },
] as const;

function MobileCollapsibleHeading({
    title,
    panelId,
    open,
    onToggle,
}: {
    title: string;
    panelId: string;
    open: boolean;
    onToggle: () => void;
}) {
    return (
        <h2 className="min-w-0 flex-1 text-sm font-semibold text-foreground">
            <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={onToggle}
                className="flex min-h-11 w-full items-center justify-between gap-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                {title}
                <ChevronDown
                    aria-hidden="true"
                    className={`h-4 w-4 shrink-0 ${open ? 'rotate-180' : ''}`}
                />
            </button>
        </h2>
    );
}

export default function DocsPage() {
    const { t, i18n } = useTranslation('public');
    const initialTarget = useMemo(getInitialTarget, []);
    const [activeDocSlug, setActiveDocSlug] = useState(initialTarget?.docSlug);
    const [pendingHeading, setPendingHeading] = useState(initialTarget?.headingSlug);
    const [activeHeading, setActiveHeading] = useState(initialTarget?.headingSlug);
    const [openMenu, setOpenMenu] = useState<'contents' | 'headings' | null>(null);
    const [query, setQuery] = useState('');
    const scrollRef = useRef<HTMLElement | null>(null);
    const language = matchLanguage(i18n.resolvedLanguage) ?? 'en';
    const search = useDocSearch(query, language);

    const openSearch = useCallback(() => {
        setOpenMenu('contents');
        // The phone panel is shown by the next frame, and only then takes focus.
        requestAnimationFrame(() => {
            const panel = document.getElementById('docs-contents-panel');
            panel?.scrollTo(0, 0);
            const input = panel?.querySelector('input');
            input?.focus();
            input?.select();
        });
    }, []);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== '/' || event.defaultPrevented || event.isComposing) return;
            if (event.ctrlKey || event.metaKey || isTyping(event) || isOverlayOpen()) return;
            event.preventDefault();
            openSearch();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [openSearch]);

    // Position the short phone menu once on opening, leaving it free to scroll afterwards.
    useLayoutEffect(() => {
        if (!openMenu) return;
        const panel = document.getElementById(`docs-${openMenu}-panel`);
        panel?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
    }, [openMenu]);

    const canonical = findDoc(activeDocSlug);
    const { doc: activeDoc, failed, retry } = useLocalizedDoc(canonical, language);
    const localizedDocs = useMemo<DocRecord[]>(
        () =>
            docs.map((doc) => ({
                ...doc,
                meta: {
                    ...doc.meta,
                    title: t(`docsMeta:${doc.meta.slug}.title`),
                    description: t(`docsMeta:${doc.meta.slug}.description`),
                },
            })),
        [t]
    );

    const navigate = useCallback((target: DocLinkTarget) => {
        setActiveDocSlug(target.docSlug);
        setPendingHeading(target.headingSlug);
        setActiveHeading(target.headingSlug);
        setOpenMenu(null);
        window.history.pushState(null, '', buildDocsPath(target.docSlug, target.headingSlug));
    }, []);

    useEffect(() => {
        const onLocationChange = () => {
            const target = parseDocsLocation(window.location);
            setActiveDocSlug(target?.docSlug);
            setPendingHeading(target?.headingSlug);
            setActiveHeading(target?.headingSlug);
            setOpenMenu(null);
        };
        window.addEventListener('hashchange', onLocationChange);
        window.addEventListener('popstate', onLocationChange);
        return () => {
            window.removeEventListener('hashchange', onLocationChange);
            window.removeEventListener('popstate', onLocationChange);
        };
    }, []);

    useEffect(() => {
        if (activeDoc) applyDocSeo(activeDoc);
    }, [activeDoc]);

    useEffect(() => {
        const scrollElement = scrollRef.current;
        if (!scrollElement) return;

        const timeout = window.setTimeout(() => {
            if (pendingHeading) {
                const heading = document.getElementById(pendingHeading);
                if (heading) {
                    heading.scrollIntoView({ block: 'start' });
                    return;
                }
            }
            scrollElement.scrollTo({ top: 0 });
        }, 0);
        return () => window.clearTimeout(timeout);
    }, [activeDoc?.meta.slug, pendingHeading]);

    useEffect(() => {
        const root = scrollRef.current;
        if (!root || !activeDoc || activeDoc.toc.length === 0) return;

        const headings = activeDoc.toc
            .map((entry) => document.getElementById(entry.id))
            .filter((element): element is HTMLElement => element !== null);
        if (headings.length === 0) return;

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                if (visible[0]?.target.id) {
                    setActiveHeading(visible[0].target.id);
                }
            },
            {
                root,
                rootMargin: '0px 0px -65% 0px',
                threshold: [0, 1],
            }
        );

        headings.forEach((heading) => observer.observe(heading));
        return () => observer.disconnect();
    }, [activeDoc]);

    if (!canonical) return <NotFoundPage embedded />;
    if (!activeDoc)
        return (
            <main className="flex h-full flex-col items-center justify-center gap-4 p-6">
                <p role={failed ? 'alert' : 'status'}>
                    {t(failed ? 'docs.loadFailed' : 'docs.loading')}
                </p>
                {failed && (
                    <button className="rounded-md border border-border px-4 py-2" onClick={retry}>
                        {t('docs.retry')}
                    </button>
                )}
            </main>
        );

    const toggleHeadings = () => {
        const root = scrollRef.current;
        if (openMenu !== 'headings' && root) {
            // A fast scroll can skip the observer's entire heading band. Read the article
            // before the menu reduces its height, allowing for the headings' scroll margin.
            const top = root.getBoundingClientRect().top + 25;
            const atEnd =
                root.scrollTop > 0 && root.scrollHeight - root.clientHeight - root.scrollTop <= 1;
            const current = atEnd
                ? activeDoc.toc.at(-1)
                : [...activeDoc.toc].reverse().find(({ id }) => {
                      const heading = document.getElementById(id);
                      return heading && heading.getBoundingClientRect().top <= top;
                  });
            setActiveHeading(current?.id ?? activeDoc.toc[0]?.id);
        }
        setOpenMenu(openMenu === 'headings' ? null : 'headings');
    };

    return (
        <div className="flex h-full min-h-0 w-full flex-col bg-background text-foreground lg:flex-row">
            <div className="flex shrink-0 items-center gap-4 border-b border-border bg-card/70 px-4 py-0.5 lg:hidden">
                <MobileCollapsibleHeading
                    title={t('docs.contents')}
                    panelId="docs-contents-panel"
                    open={openMenu === 'contents'}
                    onToggle={() => setOpenMenu(openMenu === 'contents' ? null : 'contents')}
                />
                <span aria-hidden className="h-5 w-px bg-border" />
                <MobileCollapsibleHeading
                    title={t('docs.onThisPage')}
                    panelId="docs-headings-panel"
                    open={openMenu === 'headings'}
                    onToggle={toggleHeadings}
                />
                <button
                    type="button"
                    aria-label={t('docs.search')}
                    title={t('docs.search')}
                    aria-keyshortcuts="/"
                    data-testid="docs-search-open"
                    onClick={openSearch}
                    className="-mr-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <Search className="h-4 w-4" aria-hidden />
                </button>
            </div>
            <nav
                id="docs-contents-panel"
                aria-label={t('docs.label')}
                className={`${openMenu === 'contents' ? 'block' : 'hidden'} ${search.searching ? 'max-h-[60dvh]' : 'max-h-60'} shrink-0 overflow-y-auto border-b border-border bg-card/70 px-4 py-2 lg:block lg:max-h-none lg:w-72 lg:border-b-0 lg:border-r lg:py-4`}
            >
                <DocsSearch
                    query={query}
                    onQueryChange={setQuery}
                    results={search.results}
                    failed={search.failed}
                    onNavigate={navigate}
                />
                <h2
                    className={
                        search.searching ? 'hidden' : 'mt-4 hidden text-sm font-semibold lg:block'
                    }
                >
                    {t('docs.contents')}
                </h2>
                <div className={search.searching ? 'hidden' : 'mt-4 space-y-5 lg:mt-3'}>
                    {DOC_NAV_GROUPS.map((group) => {
                        const groupDocs = group.slugs
                            .map((slug) => localizedDocs.find((doc) => doc.meta.slug === slug))
                            .filter((doc): doc is DocRecord => doc !== undefined);
                        if (groupDocs.length === 0) return null;

                        return (
                            <section key={group.id} aria-labelledby={`docs-nav-${group.id}`}>
                                <h3
                                    id={`docs-nav-${group.id}`}
                                    className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                                >
                                    {t(group.label)}
                                </h3>
                                <ul
                                    className={
                                        group.nested
                                            ? 'ml-2 space-y-1 border-l border-border pl-3'
                                            : 'space-y-1'
                                    }
                                >
                                    {groupDocs.map((doc) => {
                                        const selected = doc.meta.slug === activeDoc.meta.slug;
                                        return (
                                            <li key={doc.meta.slug}>
                                                <a
                                                    href={buildDocsPath(doc.meta.slug)}
                                                    onClick={(event) => {
                                                        event.preventDefault();
                                                        navigate({ docSlug: doc.meta.slug });
                                                    }}
                                                    // The description is a tooltip, so every guide fits on one screen.
                                                    title={doc.meta.description || undefined}
                                                    className={`group block border-l-2 px-3 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                                                        selected
                                                            ? 'border-primary bg-muted text-foreground'
                                                            : 'border-transparent text-foreground hover:border-border hover:bg-muted/60'
                                                    }`}
                                                    aria-current={selected ? 'page' : undefined}
                                                >
                                                    {/* Only the current page is bold, so the list stays light. */}
                                                    <span
                                                        className={`block text-sm ${
                                                            selected
                                                                ? 'font-semibold text-primary'
                                                                : 'text-muted-foreground group-hover:text-foreground'
                                                        }`}
                                                    >
                                                        {doc.meta.title}
                                                    </span>
                                                </a>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        );
                    })}
                </div>
            </nav>

            <aside
                id="docs-headings-panel"
                className={`${openMenu === 'headings' ? 'block' : 'hidden'} max-h-48 shrink-0 overflow-y-auto border-b border-border bg-card/70 px-4 py-2 lg:order-last lg:block lg:max-h-none lg:w-64 lg:border-b-0 lg:border-l lg:py-4`}
            >
                <nav aria-label={t('docs.currentHeadings')}>
                    <h2 className="hidden text-sm font-semibold lg:block">
                        {t('docs.onThisPage')}
                    </h2>
                    <div className="space-y-1 lg:mt-3">
                        {activeDoc.toc.map((entry) => {
                            const selected = entry.id === activeHeading;
                            return (
                                <a
                                    key={entry.id}
                                    href={buildDocsPath(activeDoc.meta.slug, entry.id)}
                                    onClick={(event) => {
                                        event.preventDefault();
                                        navigate({
                                            docSlug: activeDoc.meta.slug,
                                            headingSlug: entry.id,
                                        });
                                    }}
                                    className={`block border-l-2 px-2 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                                        selected
                                            ? 'border-primary bg-muted font-semibold text-primary'
                                            : 'border-transparent text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground'
                                    }`}
                                    style={{ paddingLeft: `${8 + tocIndent(entry)}px` }}
                                    aria-current={selected ? 'location' : undefined}
                                >
                                    {entry.title}
                                </a>
                            );
                        })}
                    </div>
                </nav>
            </aside>

            <main ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto" tabIndex={-1}>
                <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:px-8">
                    <MarkdownRenderer
                        doc={activeDoc}
                        docs={docs}
                        activeHeading={activeHeading}
                        onNavigate={navigate}
                    />
                </div>
            </main>
        </div>
    );
}
