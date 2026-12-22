import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { AppAction } from '../lib/appActions';
import { openDocsAt } from '../lib/docs/navigation';
import { runAppAction } from '../lib/runAppAction';
import { ariaCommandKey } from '../lib/shortcutKeys';
import { isApplePlatform } from '../lib/utils';
import type { DocLinkTarget } from '../types/docs';

// Its guide search brings every guide along.
const ActionSearchDialog = lazy(() => import('./ActionSearchDialog'));

interface Props {
    hasImage: boolean;
    /** Leaves the guides and shows this workspace, or the one last used. */
    onShowWorkspace: (mode?: '2d' | '3d') => void;
}

/** The search button and Ctrl/Cmd+K: finds any tool, view, card, setting or guide by name. */
export function ActionSearch({ hasImage, onShowWorkspace }: Props) {
    const { t } = useTranslation('workspace');
    const [open, setOpen] = useState(false);
    const run = useRef(0);

    useEffect(() => {
        const apple = isApplePlatform();
        const onKey = (event: KeyboardEvent) => {
            // Any other key press or click takes over from an action still on its way.
            run.current++;
            const command = apple
                ? event.metaKey && !event.ctrlKey
                : event.ctrlKey && !event.metaKey;
            // Non-Latin layouts report their own letter in `key`; fall back to the physical key.
            const key = /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code;
            if (!command || key !== 'KeyK' || event.shiftKey || event.altKey) return;
            if (event.defaultPrevented) return;
            // Never the browser's own search, even while a dialog holds the workspace.
            event.preventDefault();
            if (event.repeat) return;
            const search = document.querySelector('[data-action-search]');
            if (search) setOpen(false);
            else if (
                !document.querySelector(
                    'dialog[open], [role="dialog"], [role="alertdialog"], [role="listbox"]'
                )
            )
                setOpen(true);
        };
        const onPointer = () => void run.current++;
        window.addEventListener('keydown', onKey);
        window.addEventListener('pointerdown', onPointer);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('pointerdown', onPointer);
        };
    }, []);

    const start = (chosen: AppAction | DocLinkTarget) => {
        if ('docSlug' in chosen) return openDocsAt(chosen.docSlug, chosen.headingSlug);
        // Settings are in the header, which the guides keep.
        if (chosen.group !== 'help' || chosen.hidden) onShowWorkspace(chosen.mode);
        const id = ++run.current;
        void runAppAction(
            chosen,
            (key) => t(key),
            () => run.current === id
        );
    };

    return (
        <>
            <Button
                size="icon"
                variant="ghost"
                onClick={() => setOpen(true)}
                title={t('actionSearch.title')}
                aria-label={t('actionSearch.title')}
                aria-keyshortcuts={`${ariaCommandKey()}+K`}
                aria-haspopup="dialog"
                data-testid="action-search-open"
                className="h-8 w-8 bg-transparent max-sm:hidden"
            >
                <Search className="h-4 w-4" />
            </Button>
            <Suspense fallback={null}>
                {open && (
                    <ActionSearchDialog
                        hasImage={hasImage}
                        onClose={() => setOpen(false)}
                        onRun={start}
                    />
                )}
            </Suspense>
        </>
    );
}
