import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { i18n } from '@/lib/i18n';

const RETRY_TIMEOUT_MS = 5000;

/**
 * Safari keeps a chunk that failed to load for as long as the tab is open: a reload does not ask
 * for it again. Asking for it past the cache first does, so ask for every chunk that never arrived.
 */
async function reloadWithMissingChunks() {
    try {
        // A chunk that was refused is listed too, with no body.
        const arrived = new Set(
            performance
                .getEntriesByType('resource')
                .filter((entry) => (entry as PerformanceResourceTiming).decodedBodySize > 0)
                .map(({ name }) => name)
        );
        const missing = [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')]
            .map(({ href }) => href)
            .filter((href) => !arrived.has(href));
        const signal = AbortSignal.timeout(RETRY_TIMEOUT_MS);
        await Promise.allSettled(missing.map((href) => fetch(href, { cache: 'reload', signal })));
    } finally {
        window.location.reload();
    }
}

interface State {
    failed: boolean;
}

/**
 * Catches an error that escapes rendering, including a page chunk that fails to load, and shows
 * a short notice with Reload instead of a blank page. Reloading restores the last image from
 * crash recovery, and loads the current build's chunks after a deploy.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
    state: State = { failed: false };

    static getDerivedStateFromError(): State {
        return { failed: true };
    }

    componentDidCatch(error: unknown, info: ErrorInfo) {
        console.error('Kromacut stopped after an error', error, info.componentStack);
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <main
                role="alert"
                data-testid="app-error"
                className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground"
            >
                <div className="flex max-w-sm flex-col items-center gap-3 text-center">
                    <AlertTriangle aria-hidden="true" className="size-8 text-destructive" />
                    <h1 className="text-lg font-semibold">{i18n.t('common:app.crashTitle')}</h1>
                    <p className="text-sm text-muted-foreground">
                        {i18n.t('common:app.crashBody')}
                    </p>
                    <Button onClick={() => void reloadWithMissingChunks()}>
                        {i18n.t('common:app.reload')}
                    </Button>
                </div>
            </main>
        );
    }
}
