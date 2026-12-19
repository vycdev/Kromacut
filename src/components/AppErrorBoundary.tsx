import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { i18n } from '@/lib/i18n';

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
                    <Button onClick={() => window.location.reload()}>
                        {i18n.t('common:app.reload')}
                    </Button>
                </div>
            </main>
        );
    }
}
