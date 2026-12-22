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
import { applyAppSeo, applyHomeSeo } from './lib/seo';
import { hasLaunched, selectRoute, shouldRedirectHomeToApp } from './lib/routes';

// A deletion asked for in Settings ends here, before anything reads what is stored.
const deletion = finishRequestedDeletion();

// Apply the saved theme preference before React paints.
applyThemeMode(getStoredThemeMode());

const desktopRuntime = isTauri();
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
    createRoot(document.getElementById('root')!).render(
        <StrictMode>
            <I18nextProvider i18n={i18n}>
                <QuickTips />
                <AppErrorBoundary>
                    {route === 'landing' ? (
                        <LandingPage />
                    ) : route === 'not-found' ? (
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
                            {route === 'privacy' ? (
                                <PrivacyPage />
                            ) : route === 'terms' ? (
                                <TermsPage />
                            ) : route === 'awards' ? (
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
});
