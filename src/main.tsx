import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { i18n } from './lib/i18n';
import { initializeAppLanguage, subscribeToLanguagePreference } from './i18n';
import { isTauri } from '@tauri-apps/api/core';
import './index.css';
import './styles/language-layout.css';
import LandingPage from './components/LandingPage.tsx';
import { QuickTips } from './components/QuickTips.tsx';
import NotFoundPage from './components/NotFoundPage.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { finishRequestedDeletion } from './lib/storedData';
import { applyThemeMode, getStoredThemeMode } from './lib/theme';
import { openWebsiteLinksInBrowser } from './lib/desktopLinks';
import { applyAppSeo, applyHomeSeo } from './lib/seo';
import { handOverFile } from './lib/landingFile';
import {
    APP_PATH,
    hasLaunched,
    landingPath,
    selectRoute,
    shouldRedirectHomeToApp,
} from './lib/routes';

// A deletion asked for in Settings ends here, before anything reads what is stored.
const deletion = finishRequestedDeletion();

// Apply the saved theme preference before React paints.
applyThemeMode(getStoredThemeMode());

const desktopRuntime = isTauri();
if (desktopRuntime) openWebsiteLinksInBrowser();
if (
    shouldRedirectHomeToApp(
        window.location,
        desktopRuntime,
        window.navigator.userAgent,
        hasLaunched()
    )
) {
    window.history.replaceState(null, '', '/app');
}

const route = selectRoute(window.location.pathname, desktopRuntime);
const PrivacyPage = lazy(() => import('./components/PrivacyPage.tsx'));
const TermsPage = lazy(() => import('./components/TermsPage.tsx'));
const AwardsPage = lazy(() => import('./components/AwardsPage.tsx'));
// The workspace reads stored profiles and the recovered image on its first render.
const App = lazy(() =>
    Promise.all([
        import('./App.tsx'),
        import('./lib/appStorage').then(({ prepareAppStorage }) => prepareAppStorage()),
    ]).then(([module]) => module)
);
function syncEntrySeo() {
    const currentRoute = selectRoute(window.location.pathname, desktopRuntime);
    if (currentRoute === 'landing') applyHomeSeo();
    else if (currentRoute === 'app') applyAppSeo();
}

void Promise.all([initializeAppLanguage(), deletion]).then(() => {
    syncEntrySeo();
    subscribeToLanguagePreference();
    i18n.on('languageChanged', syncEntrySeo);
    const root = createRoot(document.getElementById('root')!);
    // The app takes the landing page's place, so the file it opens never leaves memory.
    const openInApp = (file: File) => {
        handOverFile(file);
        window.history.replaceState(null, '', landingPath(false));
        window.history.pushState(null, '', APP_PATH);
        render('app');
    };
    // Back and Forward then move between the two pages, which only a reload can swap.
    let shown = route;
    window.addEventListener('popstate', () => {
        const next = selectRoute(window.location.pathname, desktopRuntime);
        const inApp = (page: typeof route) => page === 'app' || page === 'docs';
        if (next !== shown && !(inApp(next) && inApp(shown))) window.location.reload();
    });
    const render = (page: typeof route) => {
        shown = page;
        root.render(
            <StrictMode>
                <I18nextProvider i18n={i18n}>
                    <QuickTips />
                    <AppErrorBoundary>
                        {page === 'landing' ? (
                            <LandingPage onOpenFile={openInApp} />
                        ) : page === 'not-found' ? (
                            <NotFoundPage />
                        ) : (
                            <Suspense
                                fallback={
                                    <div
                                        className="min-h-screen bg-background"
                                        aria-label={i18n.t('navigation.loading')}
                                    />
                                }
                            >
                                {page === 'privacy' ? (
                                    <PrivacyPage />
                                ) : page === 'terms' ? (
                                    <TermsPage />
                                ) : page === 'awards' ? (
                                    <AwardsPage />
                                ) : (
                                    <App />
                                )}
                            </Suspense>
                        )}
                    </AppErrorBoundary>
                </I18nextProvider>
            </StrictMode>
        );
    };
    render(route);
});
