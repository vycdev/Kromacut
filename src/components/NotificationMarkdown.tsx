import { useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { parseMarkdown } from '@/lib/docs/markdown';
import { announcementImage, announcementLink } from '@/lib/notifications';
import type { MarkdownBlock, MarkdownInlineNode } from '@/types/docs';

function NotificationImage({ src, alt, title }: Extract<MarkdownInlineNode, { type: 'image' }>) {
    const [failed, setFailed] = useState(false);
    const url = announcementImage(src);
    if (!url || failed) return alt;
    return (
        <img
            src={url}
            alt={alt}
            title={title}
            referrerPolicy="no-referrer"
            className="my-1.5 inline-block max-h-40 max-w-full rounded-md object-contain align-middle"
            onError={() => setFailed(true)}
        />
    );
}

function NotificationLink({ href, children }: { href: string; children: ReactNode }) {
    const { t } = useTranslation('common');
    const [failed, setFailed] = useState(false);
    const url = announcementLink(href);
    if (!url) return children;

    function open(event: MouseEvent<HTMLAnchorElement>) {
        if (!isTauri() || event.button > 1) return;
        event.preventDefault();
        setFailed(false);
        void invoke('open_announcement_link', { url }).catch(() => setFailed(true));
    }

    return (
        <>
            <a
                href={url}
                title={url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={open}
                onAuxClick={open}
                className="font-semibold text-primary underline underline-offset-2 focus-visible:outline-ring"
            >
                {children}
            </a>
            {failed && (
                <span className="block text-destructive">{t('settings.openLinkFailed')}</span>
            )}
        </>
    );
}

// Render the parser's nodes directly. Remote messages never become HTML or doc navigation.
function inline(nodes: MarkdownInlineNode[]): ReactNode {
    return nodes.map((node, i) => {
        switch (node.type) {
            case 'text':
                return node.value;
            case 'strong':
                return (
                    <strong key={i} className="font-bold text-foreground">
                        {inline(node.children)}
                    </strong>
                );
            case 'emphasis':
                return <em key={i}>{inline(node.children)}</em>;
            case 'strikethrough':
                return <del key={i}>{inline(node.children)}</del>;
            case 'code':
                return (
                    <code key={i} className="rounded bg-muted px-1 text-foreground">
                        {node.value}
                    </code>
                );
            case 'image':
                return <NotificationImage key={i + node.src} {...node} />;
            case 'link':
                return (
                    <NotificationLink key={i + node.href} href={node.href}>
                        {inline(node.children)}
                    </NotificationLink>
                );
        }
    });
}

function block(node: MarkdownBlock, i: number): ReactNode {
    switch (node.type) {
        case 'paragraph':
            return <p key={i}>{inline(node.children)}</p>;
        case 'heading':
            return (
                <h5 key={i} className="font-semibold text-foreground">
                    {inline(node.children)}
                </h5>
            );
        case 'list': {
            const List = node.ordered ? 'ol' : 'ul';
            return (
                <List key={i} className={node.ordered ? 'list-decimal ps-5' : 'list-disc ps-4'}>
                    {node.items.map((item, j) => (
                        <li key={j}>
                            {inline(item.children)}
                            {item.nested.map(block)}
                        </li>
                    ))}
                </List>
            );
        }
        case 'blockquote':
            return (
                <blockquote key={i} className="border-s-2 border-primary/60 ps-2">
                    {node.blocks.map(block)}
                </blockquote>
            );
        case 'code':
            return (
                <pre key={i} className="overflow-x-auto rounded bg-muted p-2">
                    <code>{node.value}</code>
                </pre>
            );
        case 'table':
            return (
                <div key={i} className="overflow-x-auto">
                    <table className="w-full text-start">
                        <thead>
                            <tr>
                                {node.headers.map((cell, j) => (
                                    <th key={j}>{inline(cell)}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {node.rows.map((row, j) => (
                                <tr key={j}>
                                    {row.map((cell, k) => (
                                        <td key={k}>{inline(cell)}</td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            );
        case 'hr':
            return <hr key={i} />;
    }
}

export function NotificationMarkdown({ message }: { message: string }) {
    const { blocks } = parseMarkdown(message, { preserveLineBreaks: true });
    return (
        <div
            dir="auto"
            className="space-y-1.5 whitespace-pre-line text-xs leading-5 text-muted-foreground"
        >
            {blocks.map(block)}
        </div>
    );
}
