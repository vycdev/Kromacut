import { createElement, useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { ArrowRight, Check, Link } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { i18n, translate } from '@/lib/i18n';
import type {
    DocLinkTarget,
    MarkdownBlock,
    MarkdownInlineNode,
    MarkdownListItem,
    MarkdownRendererProps,
} from '@/types/docs';
import { SITE_URL } from '@/lib/seo';
import { resolveDocAsset, translatedDiagramFile } from '@/docs/assets';
import { cn } from '@/lib/utils';
import { plainText } from '@/lib/docs/markdown';
import TranslatedDiagram from './TranslatedDiagram';
import { buildDocsPath, isSafeExternalHref, resolveDocHref } from '@/lib/docs/navigation';

type RenderProps = MarkdownRendererProps & {
    /** One "Try again" loads every diagram of the guide that failed. */
    diagramAttempt: number;
    onRetryDiagrams: () => void;
};

function linkClassName() {
    return 'font-semibold text-primary underline underline-offset-4 hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm';
}

function renderInlineNodes(nodes: MarkdownInlineNode[], props: RenderProps, keyPrefix: string) {
    return nodes.map((node, index) => {
        const key = `${keyPrefix}-${index}`;
        if (node.type === 'text') return node.value;
        if (node.type === 'code') {
            return (
                <code
                    key={key}
                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.92em] text-foreground"
                >
                    {node.value}
                </code>
            );
        }
        if (node.type === 'strong') {
            return (
                <strong key={key} className="font-semibold text-foreground">
                    {renderInlineNodes(node.children, props, key)}
                </strong>
            );
        }
        if (node.type === 'emphasis') {
            return <em key={key}>{renderInlineNodes(node.children, props, key)}</em>;
        }
        if (node.type === 'strikethrough') {
            return <del key={key}>{renderInlineNodes(node.children, props, key)}</del>;
        }
        if (node.type === 'image') {
            const language = i18n.resolvedLanguage ?? 'en';
            const diagram = translatedDiagramFile(node.src, language);
            if (diagram) {
                return (
                    <TranslatedDiagram
                        key={`${key}-${language}/${diagram}`}
                        file={diagram}
                        language={language}
                        alt={node.alt}
                        title={node.title}
                        attempt={props.diagramAttempt}
                        onRetry={props.onRetryDiagrams}
                    />
                );
            }
            const src = resolveDocAsset(node.src);
            if (!src) {
                return (
                    <span key={key} className="text-sm text-muted-foreground">
                        {node.alt || node.src}
                    </span>
                );
            }
            return (
                <a
                    key={key}
                    href={src}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={translate('public:docs.openIllustration', {
                        title: node.alt || translate('public:docs.image'),
                    })}
                    className="my-5 block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <img
                        src={src}
                        alt={node.alt}
                        title={node.title || translate('public:docs.fullSize')}
                        loading="lazy"
                        className="h-auto w-full rounded-lg border border-border object-contain"
                    />
                </a>
            );
        }

        const target = resolveDocHref(node.href, props.doc.meta.slug, props.docs);
        if (target) {
            return (
                <a
                    key={key}
                    href={buildDocsPath(target.docSlug, target.headingSlug)}
                    onClick={(event) => {
                        event.preventDefault();
                        props.onNavigate(target);
                    }}
                    className={linkClassName()}
                >
                    {renderInlineNodes(node.children, props, key)}
                </a>
            );
        }

        if (isSafeExternalHref(node.href)) {
            return (
                <a
                    key={key}
                    href={node.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={linkClassName()}
                >
                    {renderInlineNodes(node.children, props, key)}
                </a>
            );
        }

        return <span key={key}>{renderInlineNodes(node.children, props, key)}</span>;
    });
}

function renderListItem(item: MarkdownListItem, props: RenderProps, key: string) {
    return (
        <li key={key} className="pl-1">
            <span>{renderInlineNodes(item.children, props, `${key}-inline`)}</span>
            {item.nested.map((block, index) => renderBlock(block, props, `${key}-nested-${index}`))}
        </li>
    );
}

/** A numbered list of `![picture](file) [Title](guide)` items: picture steps that open guides. */
function pictureSteps(block: Extract<MarkdownBlock, { type: 'list' }>, props: RenderProps) {
    if (!block.ordered) return null;
    const steps = [];
    for (const { children, nested } of block.items) {
        const [image, gap, link] = children;
        if (
            nested.length > 0 ||
            children.length !== 3 ||
            image.type !== 'image' ||
            gap.type !== 'text' ||
            gap.value.trim() ||
            link.type !== 'link'
        )
            return null;
        const src = resolveDocAsset(image.src);
        const target = resolveDocHref(link.href, props.doc.meta.slug, props.docs);
        if (!src || !target) return null;
        steps.push({ src, alt: image.alt, title: plainText(link.children), target });
    }
    return steps;
}

function headingClassName(depth: number) {
    const base =
        'group relative scroll-mt-6 pr-8 font-semibold tracking-normal text-foreground transition-colors';

    if (depth === 1) return `${base} text-3xl sm:text-4xl mb-4`;
    if (depth === 2) return `${base} text-2xl mt-10 mb-3 border-b border-border pb-2`;
    if (depth === 3) return `${base} text-xl mt-8 mb-2`;
    return `${base} text-base mt-6 mb-2`;
}

/** Copies the section's address and opens it, so the address bar shows it too. */
function HeadingLink({
    target,
    title,
    onNavigate,
}: {
    target: DocLinkTarget;
    title: string;
    onNavigate: MarkdownRendererProps['onNavigate'];
}) {
    const { t } = useTranslation('public');
    const [copied, setCopied] = useState(false);
    const href = buildDocsPath(target.docSlug, target.headingSlug);
    const Icon = copied ? Check : Link;

    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 2000);
        return () => window.clearTimeout(timer);
    }, [copied]);

    return (
        // Out of the text flow, in the heading's right padding, so it never wraps alone.
        <span className="absolute whitespace-nowrap">
            <a
                href={href}
                onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onNavigate(target);
                    // The desktop app has an address of its own; share the website's.
                    const url = new URL(href, isTauri() ? SITE_URL : window.location.origin);
                    navigator.clipboard?.writeText(url.href).then(
                        () => setCopied(true),
                        () => {}
                    );
                }}
                title={t('docs.copyLink')}
                className={cn(
                    'inline-grid h-[1lh] w-8 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-60',
                    copied && 'opacity-100'
                )}
                aria-label={t('docs.headingLink', { title })}
            >
                <Icon aria-hidden="true" className="size-4" />
            </a>
            <span role="status" className="absolute right-0 top-full z-10 text-xs font-medium">
                {copied && (
                    <span className="block rounded-md bg-foreground px-2.5 py-1.5 leading-4 text-background">
                        {t('docs.linkCopied')}
                    </span>
                )}
            </span>
        </span>
    );
}

function renderHeading(block: Extract<MarkdownBlock, { type: 'heading' }>, props: RenderProps) {
    const target: DocLinkTarget = { docSlug: props.doc.meta.slug, headingSlug: block.id };
    const level = Math.min(6, Math.max(1, block.depth));

    return createElement(
        `h${level}`,
        {
            id: block.id,
            className: headingClassName(level),
        },
        <>
            <span>{renderInlineNodes(block.children, props, `heading-${block.id}`)}</span>
            <HeadingLink target={target} title={block.text} onNavigate={props.onNavigate} />
        </>
    );
}

function renderBlock(block: MarkdownBlock, props: RenderProps, key: string) {
    if (block.type === 'heading') {
        return <div key={key}>{renderHeading(block, props)}</div>;
    }
    if (block.type === 'paragraph') {
        return (
            <p key={key} className="my-4 leading-7 text-foreground/90">
                {renderInlineNodes(block.children, props, key)}
            </p>
        );
    }
    if (block.type === 'blockquote') {
        return (
            <blockquote
                key={key}
                className="my-6 border-l-4 border-primary/60 bg-primary/5 py-2 pl-4 text-foreground/90"
            >
                {block.blocks.map((child, index) => renderBlock(child, props, `${key}-${index}`))}
            </blockquote>
        );
    }
    if (block.type === 'list') {
        const steps = pictureSteps(block, props);
        if (steps) {
            return (
                <ol key={key} className="docs-steps my-5 grid gap-3 @xl:grid-cols-5">
                    {steps.map(({ src, alt, title, target }, index) => (
                        <li key={title}>
                            <a
                                href={buildDocsPath(target.docSlug, target.headingSlug)}
                                onClick={(event) => {
                                    if (
                                        event.metaKey ||
                                        event.ctrlKey ||
                                        event.shiftKey ||
                                        event.altKey
                                    )
                                        return;
                                    event.preventDefault();
                                    props.onNavigate(target);
                                }}
                                className="flex h-full items-center overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/60 @xl:flex-col @xl:items-stretch focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <img
                                    src={src}
                                    alt={alt}
                                    loading="lazy"
                                    className="aspect-[4/3] w-28 shrink-0 bg-muted object-cover @xl:w-full"
                                />
                                <span className="flex gap-2 px-3 py-2.5 text-sm font-semibold leading-5">
                                    <span className="text-accent-foreground">{index + 1}</span>
                                    <span className="min-w-0 wrap-anywhere">{title}</span>
                                </span>
                            </a>
                        </li>
                    ))}
                </ol>
            );
        }
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
            <ListTag
                key={key}
                className={`my-4 space-y-2 pl-6 leading-7 text-foreground/90 ${
                    block.ordered ? 'list-decimal' : 'list-disc'
                }`}
            >
                {block.items.map((item, index) => renderListItem(item, props, `${key}-${index}`))}
            </ListTag>
        );
    }
    if (block.type === 'code') {
        return (
            <pre
                key={key}
                className="my-5 overflow-x-auto rounded-md border border-border bg-muted p-4 text-sm"
            >
                <code className="font-mono text-foreground">{block.value}</code>
            </pre>
        );
    }
    if (block.type === 'table') {
        const wide = block.headers.length > 2;
        const labels = wide ? block.headers.map(plainText) : [];
        return (
            <div key={key} className="my-6 overflow-x-auto rounded-md border border-border">
                {/* Contain the visually hidden header so it can't extend the page past the guide. */}
                <table className="relative w-full border-collapse text-left text-sm" role="table">
                    <thead className={`bg-muted text-foreground ${wide ? 'max-sm:sr-only' : ''}`}>
                        <tr>
                            {block.headers.map((header, index) => (
                                <th
                                    scope="col"
                                    key={`${key}-head-${index}`}
                                    className="border-b border-border px-3 py-2 font-semibold"
                                >
                                    {renderInlineNodes(header, props, `${key}-head-${index}`)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {block.rows.map((row, rowIndex) => (
                            <tr
                                key={`${key}-row-${rowIndex}`}
                                role="row"
                                className={`odd:bg-muted/30 ${
                                    wide
                                        ? 'max-sm:grid max-sm:grid-cols-1 max-sm:gap-2 max-sm:border-b max-sm:border-border max-sm:p-3 max-sm:last:border-b-0'
                                        : ''
                                }`}
                            >
                                {row.map((cell, cellIndex) => (
                                    <td
                                        key={`${key}-row-${rowIndex}-${cellIndex}`}
                                        role="cell"
                                        className={`border-b border-border/60 px-3 py-2 align-top text-foreground/90 last:border-b-0 ${
                                            wide
                                                ? 'max-sm:border-0 max-sm:p-0 max-sm:wrap-anywhere max-sm:first:text-base max-sm:first:font-semibold'
                                                : ''
                                        }`}
                                    >
                                        {cellIndex > 0 && labels[cellIndex] && (
                                            <span
                                                aria-hidden
                                                className="block text-xs font-semibold text-muted-foreground sm:hidden"
                                            >
                                                {labels[cellIndex]}
                                            </span>
                                        )}
                                        {renderInlineNodes(
                                            cell,
                                            props,
                                            `${key}-row-${rowIndex}-${cellIndex}`
                                        )}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    }
    return <hr key={key} className="my-8 border-border" />;
}

// The last paragraph can point to one guide or offer several translated choices.
function nextGuideLinks(props: RenderProps) {
    const last = props.doc.blocks.at(-1);
    if (last?.type !== 'paragraph' || last.children.length < 3 || last.children.length % 2 === 0)
        return null;
    const label = last.children[0];
    const end = last.children.at(-1);
    if (
        label.type !== 'text' ||
        !/[:：]\s*$/.test(label.value) ||
        end?.type !== 'text' ||
        !/^[.。।]$/.test(end.value)
    )
        return null;

    const title = label.value.trimEnd().slice(0, -1).trimEnd();
    const multiple = last.children.length > 3;
    const links = [];
    for (let i = 1; i < last.children.length - 1; i += 2) {
        const link = last.children[i];
        if (link.type !== 'link' || last.children[i + 1].type !== 'text') return null;
        const target = resolveDocHref(link.href, props.doc.meta.slug, props.docs);
        if (!target || target.docSlug === props.doc.meta.slug) return null;
        const href = buildDocsPath(target.docSlug, target.headingSlug);
        links.push(
            <a
                key={href}
                href={href}
                onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    props.onNavigate(target);
                }}
                className={cn(
                    'flex items-center gap-2 px-4 text-primary hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    multiple ? 'py-3 focus-visible:ring-inset' : 'mt-8 rounded-lg border py-3.5'
                )}
            >
                {!multiple && (
                    <span className="shrink-0 text-sm text-muted-foreground">{title}</span>
                )}
                <span className="font-semibold wrap-anywhere">
                    {renderInlineNodes(link.children, props, href)}
                </span>
                <ArrowRight className="ml-auto h-4 w-4 shrink-0" aria-hidden />
            </a>
        );
    }
    if (!multiple) return links[0];
    return (
        <nav className="mt-8" aria-label={title}>
            <div className="mb-1.5 text-sm text-muted-foreground">{title}</div>
            <div className="divide-y overflow-hidden rounded-lg border">{links}</div>
        </nav>
    );
}

export default function MarkdownRenderer(rendererProps: MarkdownRendererProps) {
    useTranslation('public');
    const [diagramAttempt, setDiagramAttempt] = useState(0);
    const props: RenderProps = {
        ...rendererProps,
        diagramAttempt,
        onRetryDiagrams: () => setDiagramAttempt((value) => value + 1),
    };
    const { blocks } = props.doc;
    const next = nextGuideLinks(props);
    const body = next ? blocks.slice(0, blocks.at(-2)?.type === 'hr' ? -2 : -1) : blocks;
    return (
        <article
            aria-label={props.doc.meta.title}
            className="docs-markdown @container min-w-0 text-base text-foreground"
        >
            {body.map((block, index) => renderBlock(block, props, `block-${index}`))}
            {next}
        </article>
    );
}
