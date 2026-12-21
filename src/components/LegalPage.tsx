import { useTranslation } from 'react-i18next';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import logo from '@/assets/logo.png';
import { applyPrivacySeo, applyTermsSeo } from '@/lib/seo';
import { useSyncTheme } from '@/hooks/useThemeMode';
import PublicContactEmail from './PublicContactEmail';
import LanguageSetting from './LanguageSetting';
import { publicPath } from '@/lib/routes';
import './privacy-page.css';

export function PublicDocumentLayout({
    testId,
    headingId,
    footerLinks,
    children,
}: {
    testId: string;
    headingId: string;
    footerLinks: ReactNode;
    children: ReactNode;
}) {
    const { t } = useTranslation('public');
    useSyncTheme();

    return (
        <main className="privacy-page" data-testid={testId} aria-labelledby={headingId}>
            <div className="privacy-shell">
                <header className="privacy-header">
                    <a
                        className="privacy-brand"
                        href={`${publicPath('/')}?landing=1`}
                        aria-label={t('navigation.homeLabel')}
                    >
                        <img src={logo} width="36" height="36" alt="" />
                        <span>Kromacut</span>
                    </a>
                    <a className="privacy-app-link" href="/app">
                        {t('navigation.openApp')}
                        <ArrowRight aria-hidden="true" />
                    </a>
                </header>
                <article className="privacy-article">{children}</article>
                <footer className="privacy-footer">
                    <a href={`${publicPath('/')}?landing=1`}>{t('navigation.home')}</a>
                    <a href={publicPath('/docs/overview')}>{t('navigation.docs')}</a>
                    {footerLinks}
                </footer>
                <LanguageSetting compact />
            </div>
        </main>
    );
}

interface LegalNotice {
    title: string;
    seoTitle: string;
    description: string;
    updated: string;
    intro: string;
    sections: {
        id: string;
        title: string;
        paragraphs: string[];
        links: { href: string; label: string }[];
    }[];
    contactTitle: string;
    contactDescription: string;
}

export default function LegalPage({
    kind,
    notice: englishNotice,
}: {
    kind: 'privacy' | 'terms';
    notice: LegalNotice;
}) {
    const { t, i18n } = useTranslation('public');
    const notice: LegalNotice =
        i18n.getResourceBundle(i18n.resolvedLanguage ?? 'en', kind) ?? englishNotice;
    const headingId = `${kind}-heading`;
    const contactHeadingId = `${kind}-contact-heading`;
    // On phones the contents list starts closed so the first section shows on the first screen.
    const [contentsOpen, setContentsOpen] = useState(false);
    const contentsListId = useId();

    useEffect(() => {
        const applyPageSeo = kind === 'privacy' ? applyPrivacySeo : applyTermsSeo;
        applyPageSeo(notice.seoTitle, notice.description);
    }, [kind, notice.seoTitle, notice.description]);

    return (
        <PublicDocumentLayout
            testId={`${kind}-page`}
            headingId={headingId}
            footerLinks={
                kind === 'privacy' ? (
                    <a href={publicPath('/terms')}>{t('navigation.terms')}</a>
                ) : (
                    <a href={publicPath('/privacy')}>{t('navigation.privacy')}</a>
                )
            }
        >
            <p className="privacy-eyebrow">
                {t(kind === 'privacy' ? 'legal.privacyEyebrow' : 'legal.termsEyebrow')}
            </p>
            <h1 id={headingId}>{notice.title}</h1>
            <p className="privacy-updated">{t('legal.updated', { date: notice.updated })}</p>
            <p className="privacy-intro">{notice.intro}</p>
            <nav
                className="privacy-contents"
                aria-label={t('legal.contents')}
                data-open={contentsOpen ? '' : undefined}
            >
                <p className="privacy-contents-title">{t('legal.contents')}</p>
                <button
                    type="button"
                    className="privacy-contents-toggle"
                    aria-expanded={contentsOpen}
                    aria-controls={contentsListId}
                    onClick={() => setContentsOpen((open) => !open)}
                >
                    {t('legal.contents')}
                    <ChevronDown aria-hidden="true" />
                </button>
                <ul id={contentsListId}>
                    {notice.sections.map((section) => (
                        <li key={section.id}>
                            <a href={`#${section.id}`} onClick={() => setContentsOpen(false)}>
                                {section.title}
                            </a>
                        </li>
                    ))}
                    <li>
                        <a href={`#${contactHeadingId}`} onClick={() => setContentsOpen(false)}>
                            {notice.contactTitle}
                        </a>
                    </li>
                </ul>
            </nav>
            {notice.sections.map((section) => (
                <section key={section.id} aria-labelledby={section.id}>
                    <h2 id={section.id}>{section.title}</h2>
                    {section.paragraphs.map((paragraph) => (
                        <p key={paragraph}>{paragraph}</p>
                    ))}
                    {section.links.length > 0 && (
                        <ul className="privacy-sources">
                            {section.links.map((link) => (
                                <li key={link.href}>
                                    <a href={link.href} rel="noreferrer">
                                        {link.label}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            ))}
            <section aria-labelledby={contactHeadingId}>
                <h2 id={contactHeadingId}>{notice.contactTitle}</h2>
                <p>{notice.contactDescription}</p>
                <PublicContactEmail />
            </section>
        </PublicDocumentLayout>
    );
}
