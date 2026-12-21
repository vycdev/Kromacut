import { useTranslation } from 'react-i18next';
import { useEffect } from 'react';
import innovationFundMedal from '../../assets/brand/badges/innovation-fund-medal.png';
import { applyAwardsSeo } from '@/lib/seo';
import { publicPath } from '@/lib/routes';
import { PublicDocumentLayout } from './LegalPage';

// Each award shows its approved artwork unaltered and only the wording its organizer allows.
const awards = [
    {
        id: 'snapmaker-innovation-fund',
        image: innovationFundMedal,
        nameKey: 'landing.snapmakerInnovationFundWinner',
        href: 'https://www.snapmaker.com/innovation-fund',
        linkKey: 'landing.aboutTheSnapmakerInnovationFund',
    },
] as const;

export default function AwardsPage() {
    const { t, i18n } = useTranslation('public');

    useEffect(() => {
        applyAwardsSeo();
    }, [i18n.resolvedLanguage]);

    return (
        <PublicDocumentLayout
            testId="awards-page"
            headingId="awards-heading"
            footerLinks={
                <>
                    <a href={publicPath('/privacy')}>{t('navigation.privacy')}</a>
                    <a href={publicPath('/terms')}>{t('navigation.terms')}</a>
                </>
            }
        >
            <p className="privacy-eyebrow">{t('awards.eyebrow')}</p>
            <h1 id="awards-heading">{t('awards.title')}</h1>
            <p className="privacy-intro">{t('awards.intro')}</p>
            {awards.map((award) => (
                <section
                    key={award.id}
                    className="awards-entry"
                    aria-labelledby={`award-${award.id}`}
                >
                    <img
                        className="awards-medal"
                        src={award.image}
                        width="480"
                        height="480"
                        alt=""
                    />
                    <div>
                        <h2 id={`award-${award.id}`}>{t(award.nameKey)}</h2>
                        <p>
                            <a href={award.href} target="_blank" rel="noopener noreferrer">
                                {t(award.linkKey)}
                            </a>
                        </p>
                    </div>
                </section>
            ))}
        </PublicDocumentLayout>
    );
}
