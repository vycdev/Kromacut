import { useTranslation } from 'react-i18next';
import logo from '@/assets/logo.png';
import { publicPath } from '@/lib/routes';
import { FOOTER_GROUPS } from '@/lib/siteFooter';
import LanguageSetting from './LanguageSetting';
import './site-footer.css';

/** Its static twin is `siteFooter` in scripts/generate-docs-seo-pages.mjs. */
export default function SiteFooter() {
    const { t } = useTranslation('public');

    return (
        <footer className="site-footer">
            <div className="site-footer-about">
                <a className="site-footer-brand" href={`${publicPath('/')}?landing=1`}>
                    <img src={logo} width="32" height="32" alt="" /> Kromacut
                </a>
                <p>{t('landing.openSourceToolsForTurningImagesIntoColorLayered3D')}</p>
                <LanguageSetting compact />
            </div>
            <nav className="site-footer-links" aria-label={t('landing.footerNavigation')}>
                {FOOTER_GROUPS.map((group) => (
                    <div key={group.id}>
                        <p id={`footer-${group.id}`}>{t(group.title)}</p>
                        <ul aria-labelledby={`footer-${group.id}`}>
                            {group.links.map(({ label, path, href, testId }) => (
                                <li key={path ?? href}>
                                    <a
                                        href={path ? publicPath(path) : href}
                                        data-testid={testId}
                                        target={path ? undefined : '_blank'}
                                        rel={path ? undefined : 'noopener noreferrer'}
                                    >
                                        {'key' in label ? t(label.key) : label.name}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </nav>
        </footer>
    );
}
