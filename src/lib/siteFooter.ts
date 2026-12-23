export const siteLinks = {
    releases: 'https://github.com/vycdev/Kromacut/releases',
    github: 'https://github.com/vycdev/Kromacut',
    discord: 'https://discord.gg/nU63sFMcnX',
    reddit: 'https://www.reddit.com/r/kromacut/',
    patreon: 'https://www.patreon.com/cw/vycdev',
};

interface FooterLink {
    /** A `public` catalog key, or a name that is the same in every language. */
    label: { key: string } | { name: string };
    /** `path` is one of our pages, `href` another site. */
    path?: string;
    href?: string;
    testId?: string;
}

/** The footer of every public page: SiteFooter and the static pages both build it from this. */
export const FOOTER_GROUPS: { id: string; title: string; links: FooterLink[] }[] = [
    {
        id: 'product',
        title: 'landing.footerProduct',
        links: [
            { label: { key: 'landing.docs' }, path: '/docs/overview' },
            { label: { key: 'landing.releases' }, href: siteLinks.releases },
            {
                label: { key: 'navigation.awards' },
                path: '/awards',
                testId: 'landing-awards-link',
            },
        ],
    },
    {
        id: 'community',
        title: 'landing.footerCommunity',
        links: [
            { label: { name: 'GitHub' }, href: siteLinks.github },
            { label: { name: 'Discord' }, href: siteLinks.discord },
            { label: { name: 'Reddit' }, href: siteLinks.reddit },
            { label: { key: 'landing.supportKromacut' }, href: siteLinks.patreon },
        ],
    },
    {
        id: 'legal',
        title: 'landing.footerLegal',
        links: [
            {
                label: { key: 'landing.privacy' },
                path: '/privacy',
                testId: 'landing-privacy-link',
            },
            { label: { key: 'landing.terms' }, path: '/terms', testId: 'landing-terms-link' },
        ],
    },
];
