import { Trans, useTranslation } from 'react-i18next';
import {
    ArrowRight,
    ArrowUpRight,
    Award,
    BookOpen,
    Check,
    ChevronDown,
    Download,
    FileText,
    Github,
    Heart,
    ImagePlus,
    Layers,
    Maximize2,
    Menu,
    MessageCircle,
    Minus,
    Monitor,
    Moon,
    Plus,
    Ruler,
    ShieldCheck,
    Spool,
    Sun,
} from 'lucide-react';
import React from 'react';
import logo from '../assets/logo.png';
import photo from '../assets/workflow/fuji-photo.webp';
import reduced from '../assets/workflow/fuji-reduced.webp';
import layers from '../assets/workflow/fuji-layers.webp';
import printed from '../assets/workflow/fuji-printed.webp';
import hobbitsAndDragonsOne from '../../assets/community/hobbits-and-dragons-1.jpg';
import hobbitsAndDragonsTwo from '../../assets/community/hobbits-and-dragons-2.jpg';
import kingOfHearts from '../../assets/community/king-of-hearts.jpg';
import kingOfHeartsSlicer from '../../assets/community/king-of-hearts-slicer.jpg';
import hopeKromacutPreview from '../../assets/community/hope-kromacut-preview.jpg';
import hopeSlicerPreview from '../../assets/community/hope-slicer-preview.jpg';
import hopeFinished from '../../assets/community/hope-finished.jpg';
import titanKromacutPreview from '../../assets/community/titan-kromacut-preview.png';
import titanSlicerPreview from '../../assets/community/titan-slicer-preview.png';
import titanFinished from '../../assets/community/titan-finished.jpg';
import batmangaKromacutPreview from '../../assets/community/batmanga-kromacut-preview.png';
import batmangaSlicerPreview from '../../assets/community/batmanga-slicer-preview.png';
import batmangaFinished from '../../assets/community/batmanga-finished.jpg';
import narutoKromacutPreview from '../../assets/community/naruto-kromacut-preview.png';
import narutoSlicerPreview from '../../assets/community/naruto-slicer-preview.png';
import narutoFinished from '../../assets/community/naruto-finished.jpg';
import skellyPreview from '../../assets/community/skelly-kromacut-preview.jpg';
import skellyOnPlate from '../../assets/community/skelly-on-plate.jpg';
import skellyFinished from '../../assets/community/skelly-finished.jpg';
import pizzaCat2d from '../../assets/community/pizza-cat-2d.jpg';
import pizzaCatPreview from '../../assets/community/pizza-cat-kromacut-preview.jpg';
import pizzaCatFinished from '../../assets/community/pizza-cat-finished.jpg';
import redPortrait2d from '../../assets/community/red-portrait-2d.png';
import redPortraitFinished from '../../assets/community/red-portrait-finished.jpg';
import narutoU1Preview from '../../assets/community/naruto-u1-kromacut-preview.jpg';
import narutoU1Finished from '../../assets/community/naruto-u1-finished.jpg';
import innovationFundMedal from '../../assets/brand/badges/innovation-fund-medal.png';
import redditIcon from '../assets/reddit.svg';
import { desktopDownloads, detectDesktopSystem } from '@/lib/desktopDownloads';
import { APP_PATH, docsPath, publicPath } from '@/lib/routes';
import DropOverlay from './DropOverlay';
import HeroPreview from './HeroPreview';
import LanguageSetting from './LanguageSetting';
import PhotoViewer from './PhotoViewer';
import PrintComparison from './PrintComparison';
import { usePreventFileNavigation, useWindowFileDrop } from '@/hooks/useDropzone';
import { useStickyMobileCta } from '@/hooks/useStickyMobileCta';
import './landing-mobile-cta.css';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useThemeMode } from '@/hooks/useThemeMode';
import type { ThemeMode } from '@/lib/theme';

const links = {
    releases: 'https://github.com/vycdev/Kromacut/releases',
    github: 'https://github.com/vycdev/Kromacut',
    discord: 'https://discord.gg/nU63sFMcnX',
    reddit: 'https://www.reddit.com/r/kromacut/',
    patreon: 'https://www.patreon.com/cw/vycdev',
    snapmakerInnovationFund: 'https://www.snapmaker.com/innovation-fund',
};

const workflow = [
    {
        number: '01',
        title: 'landing.importAnImage',
        description: 'landing.dropInArtworkAPhotoOrAPixelDesignAnd',
        image: photo,
        alt: 'landing.aColorful2DImageReadyToBeImportedIntoKromacut',
    },
    {
        number: '02',
        title: 'landing.reducePaintColors',
        description: 'landing.tuneACompactPaletteManuallyOrLetAutoPaintMatch',
        image: reduced,
        alt: 'landing.reducedImageAlt',
    },
    {
        number: '03',
        title: 'landing.previewEveryLayer',
        description: 'landing.inspectTheStackIn3DCheckTransitionsAndSeeExactly',
        image: layers,
        alt: 'landing.kromacut3DPreviewOfAStackedColorLayerPrint',
    },
    {
        number: '04',
        title: 'landing.exportAndPrint',
        description: 'landing.downloadASlicerReadySTLOr3MFWithThePrint',
        image: printed,
        alt: 'landing.aFinishedColorfulLayeredPrintMadeFromAKromacutWorkflow',
    },
];

/** A filament printer; Lucide's printer is one for paper. */
function FilamentPrinter(props: React.SVGProps<SVGSVGElement>) {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            {...props}
        >
            <path d="M4 21V4a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v17M2 21h20M4 7h5m6 0h5M9 5h6v5l-3 3-3-3zM8 17h8" />
        </svg>
    );
}

const needs = [
    { icon: FilamentPrinter, title: 'landing.needPrinter', text: 'landing.needPrinterText' },
    { icon: Spool, title: 'landing.needFilaments', text: 'landing.needFilamentsText' },
    { icon: Layers, title: 'landing.needSlicer', text: 'landing.needSlicerText' },
];

/** What Multi-head mode plans for the Mount Fuji model in the hero, from its exported 3MF. */
const headPlan = [
    { head: 1, name: 'landing.filamentGreen', color: '#8ba53f', from: 1, to: 4 },
    { head: 2, name: 'landing.filamentNavy', color: '#142836', from: 5, to: 6 },
    { head: 3, name: 'landing.filamentBlue', color: '#0278b5', from: 5, to: 9 },
    { head: 4, name: 'landing.filamentWhite', color: '#dce5ed', from: 5, to: 14 },
];

// Kept in step with the guides, Terms and the Privacy page.
const questions = [
    ['landing.faqFree', 'landing.faqFreeAnswer'],
    ['landing.faqPrivacy', 'landing.faqPrivacyAnswer'],
    ['landing.faqPrinters', 'landing.faqPrintersAnswer'],
    ['landing.faqCalibrate', 'landing.faqCalibrateAnswer'],
    ['landing.faqFormat', 'landing.faqFormatAnswer'],
] as const;

interface ShowcasePhoto {
    image: string;
    alt: string;
    kind: string;
    note?: string;
    // Only the thumbnail is framed. The viewer shows the whole photo or screenshot.
    crop?: Pick<React.CSSProperties, 'objectPosition' | 'scale' | 'transformOrigin'>;
}

interface ShowcaseProject {
    title: string;
    creator: string;
    dimensions?: string;
    thumbnail?: 'square' | 'portrait';
    post?: { label: string; href: string };
    artwork?: { label: string; href: string };
    photos: ShowcasePhoto[];
}

const snapmakerTopic =
    'https://forum.snapmaker.com/t/kromacut-turn-images-into-multicolor-layered-3d-prints-phase-2-update/43848';

/** Prints shown before Show all, so the award and the final actions stay close. */
const SHOWCASE_PREVIEW_COUNT = 4;

const showcaseProjects: ShowcaseProject[] = [
    {
        title: 'Skelly',
        thumbnail: 'square',
        creator: 'vycdev',
        post: { label: 'landing.u1PrintNotes', href: `${snapmakerTopic}/6` },
        artwork: { label: 'Skelly', href: 'https://ro.pinterest.com/pin/1073545629950431111/' },
        photos: [
            {
                image: skellyPreview,
                kind: 'landing.kromacutPrediction',
                alt: 'landing.skellyPreview',
                crop: {
                    objectPosition: '85% center',
                    scale: '1.35',
                    transformOrigin: 'center 70%',
                },
            },
            {
                image: skellyOnPlate,
                kind: 'landing.onBuildPlate',
                alt: 'landing.skellyOnPlate',
                crop: { objectPosition: 'center' },
            },
            {
                image: skellyFinished,
                kind: 'landing.finishedPrint',
                alt: 'landing.skellyFinished',
                crop: { objectPosition: 'center 42%', scale: '1.25' },
            },
        ],
    },
    {
        title: 'Pizza Cat',
        thumbnail: 'square',
        creator: 'vycdev',
        post: { label: 'landing.u1PrintNotes', href: `${snapmakerTopic}/6` },
        artwork: { label: 'Pizza Cat', href: 'https://ro.pinterest.com/pin/1147010598872941439/' },
        photos: [
            {
                image: pizzaCat2d,
                kind: 'landing.preparedImage',
                alt: 'landing.pizzaCat2d',
                crop: { objectPosition: '67% center', scale: '1.3' },
            },
            {
                image: pizzaCatPreview,
                kind: 'landing.kromacutPrediction',
                alt: 'landing.pizzaCatPreview',
                crop: { objectPosition: '78% center', scale: '1.2', transformOrigin: 'center 76%' },
            },
            {
                image: pizzaCatFinished,
                kind: 'landing.finishedPrint',
                alt: 'landing.pizzaCatFinished',
                crop: { objectPosition: 'center 39%' },
            },
        ],
    },
    {
        title: 'Red Portrait',
        thumbnail: 'portrait',
        creator: 'vycdev',
        post: { label: 'landing.u1PrintNotes', href: `${snapmakerTopic}/5` },
        artwork: {
            label: 'Red Portrait',
            href: 'https://ro.pinterest.com/pin/809873945524820337/',
        },
        photos: [
            {
                image: redPortrait2d,
                kind: 'landing.preparedImage',
                alt: 'landing.redPortrait2d',
            },
            {
                image: redPortraitFinished,
                kind: 'landing.finishedPrint',
                alt: 'landing.redPortraitFinished',
                crop: { objectPosition: 'center 56%' },
            },
        ],
    },
    {
        title: 'Naruto · U1',
        thumbnail: 'portrait',
        creator: 'vycdev',
        post: { label: 'landing.u1PrintNotes', href: `${snapmakerTopic}/4` },
        artwork: { label: 'Naruto', href: 'https://ro.pinterest.com/pin/1073545629950429056/' },
        photos: [
            {
                image: narutoU1Preview,
                kind: 'landing.kromacutPrediction',
                alt: 'landing.narutoU1Preview',
                crop: { objectPosition: '81% center', scale: '1.17' },
            },
            {
                image: narutoU1Finished,
                kind: 'landing.finishedPrint',
                alt: 'landing.narutoU1Finished',
                crop: { objectPosition: 'center 62%', scale: '1.55' },
            },
        ],
    },
    {
        title: 'Hobbits and Dragons',
        creator: 'u/ominaex25',
        post: {
            label: 'landing.viewRedditPost',
            href: 'https://www.reddit.com/r/kromacut/comments/1vum7om/hobbits_and_dragons/',
        },
        photos: [
            {
                image: hobbitsAndDragonsOne,
                kind: 'landing.finishedPrint',
                alt: 'landing.aColorfulHobbitsAndDragonsLayered3DPrint',
            },
            {
                image: hobbitsAndDragonsTwo,
                kind: 'landing.finishedPrint',
                alt: 'landing.aSecondViewOfTheHobbitsAndDragonsLayered3D',
            },
        ],
    },
    {
        title: 'King of Hearts',
        creator: 'vycdev',
        dimensions: '47.72 \u00d7 66.53 \u00d7 3.2 mm',
        photos: [
            {
                image: kingOfHeartsSlicer,
                kind: 'landing.slicerPreview',
                alt: 'landing.slicerPreviewOfTheMulticolorKingOfHeartsPlayingCard',
            },
            {
                image: kingOfHearts,
                kind: 'landing.finishedPrint',
                alt: 'landing.aMulticolorLayeredKingOfHeartsPlayingCardPrint',
            },
        ],
    },
    {
        title: 'Titan poster',
        creator: 'vycdev',
        dimensions: 'landing.text10241527MmFootprint',
        artwork: {
            label: 'NASA/JPL — Titan, Visions of the Future',
            href: 'https://www.jpl.nasa.gov/images/titan-jpl-travel-poster/',
        },
        photos: [
            {
                image: titanKromacutPreview,
                kind: 'landing.kromacutPrediction',
                alt: 'landing.kromacutAutoPaintPredictionForTheGoldenWavesOfThe',
                note: 'landing.autoPaintWithTheEightColorCalibratedFilamentProfile',
            },
            {
                image: titanSlicerPreview,
                kind: 'landing.slicerPreview',
                alt: 'landing.crealityPrintSlicerPreviewOfTheTitanPosterWithIts',
                note: 'landing.crealityHi04MmNozzleAnd008Mm',
            },
            {
                image: titanFinished,
                kind: 'landing.finishedPrint',
                alt: 'landing.finishedTitanLayeredPrintWithGoldenYellowAndOrangeWave',
                note: 'landing.theCompletedPrintPhotographedByItsMakerLightingAndCamera',
            },
        ],
    },
    {
        title: 'Hope poster',
        creator: 'vycdev',
        dimensions: '72 \u00d7 108.4 \u00d7 3.04 mm',
        photos: [
            {
                image: hopeKromacutPreview,
                kind: 'landing.kromacutPrediction',
                alt: 'landing.kromacutAutoPaintPredictionForALayeredHopePosterPrint',
                note: 'landing.autoPaintPredictionUsingTheAvailableCalibratedFilamentProfile',
            },
            {
                image: hopeSlicerPreview,
                kind: 'landing.slicerPreview',
                alt: 'landing.slicerPreviewOfTheLayeredHopePosterPrint',
                note: 'landing.thePhysicalLayerPlanPreparedForPrintingWithoutARed',
            },
            {
                image: hopeFinished,
                kind: 'landing.finishedPrint',
                alt: 'landing.finishedLayeredHopePosterPrintShowingOrangeAndPurpleBlue',
                note: 'landing.paleYellowMatchedMostCloselyRedPrintedOrangeCyanLeaned',
            },
        ],
    },
    {
        title: 'Batman: The Jiro Kuwata Batmanga',
        creator: 'vycdev',
        dimensions: 'landing.text6581000MmFootprint',
        artwork: {
            label: 'Jiro Kuwata / DC — Batman: The Jiro Kuwata Batmanga, Book 1',
            href: 'https://m.media-amazon.com/images/I/81rOZq5ZgqL._AC_UF1000,1000_QL80_.jpg',
        },
        photos: [
            {
                image: batmangaKromacutPreview,
                kind: 'landing.kromacutPrediction',
                alt: 'landing.kromacutAutoPaintPredictionOfTheBatmanJiroKuwataBatmanga',
                note: 'landing.autoPaintWithDeepOptimizationEnhancedMatchingAndPreserveColor',
            },
            {
                image: batmangaSlicerPreview,
                kind: 'landing.slicerPreview',
                alt: 'landing.crealityPrintSlicerPreviewOfTheBatmangaCoverAndFilament',
                note: 'landing.crealityHi04MmNozzleAnd008Mm2',
            },
            {
                image: batmangaFinished,
                kind: 'landing.finishedPrint',
                alt: 'landing.finishedBatmangaLayeredPrintWithAYellowJapaneseTitleTan',
                note: 'landing.theCompletedPrintPhotographedByItsMakerTheLargeTitle',
            },
        ],
    },
    {
        title: 'Naruto',
        creator: 'vycdev',
        dimensions: 'landing.text11041902MmFootprint',
        artwork: { label: 'Naruto', href: 'https://in.pinterest.com/pin/169870217190172931/' },
        photos: [
            {
                image: narutoKromacutPreview,
                kind: 'landing.kromacutPrediction',
                alt: 'landing.kromacutAutoPaintPredictionOfNarutoLookingUpAtA',
                note: 'landing.autoPaintWithTheEightColorCalibratedFilamentProfile0',
            },
            {
                image: narutoSlicerPreview,
                kind: 'landing.slicerPreview',
                alt: 'landing.crealityPrintSlicerPreviewOfTheNarutoPrintWithSeven',
                note: 'landing.crealityHi04MmNozzleAnd008Mm3',
            },
            {
                image: narutoFinished,
                kind: 'landing.finishedPrint',
                alt: 'landing.finishedNarutoLayeredPrintWithYellowHairOrangeClothingAnd',
                note: 'landing.theCompletedOvernightPrintPhotographedByItsMakerLightingAnd',
            },
        ],
    },
];

function ExternalArrow() {
    return <ArrowRight aria-hidden="true" className="h-4 w-4" />;
}

function ShowcaseCard({
    project,
    hidden = false,
    headingRef,
}: {
    project: ShowcaseProject;
    hidden?: boolean;
    headingRef?: React.Ref<HTMLHeadingElement>;
}) {
    const { t } = useTranslation('public');
    const { artwork, photos, post, thumbnail } = project;
    const [openPhoto, setOpenPhoto] = React.useState<number | null>(null);
    const photoOpener = React.useRef<HTMLElement>(null);
    const frame =
        thumbnail === 'square'
            ? 'aspect-square'
            : thumbnail === 'portrait'
              ? 'aspect-[4/5]'
              : 'h-72 sm:h-80';
    const columns = thumbnail
        ? 'grid-cols-2 gap-3 sm:gap-6' + (photos.length === 3 ? ' sm:grid-cols-3' : '')
        : 'gap-6 sm:grid-cols-2' + (photos.length === 3 ? ' lg:grid-cols-3' : '');
    const sourceLinkClassName =
        'inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-blue-700 underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300';
    return (
        <article
            hidden={hidden}
            className={`flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white/90 shadow-md shadow-slate-200/60 dark:border-border dark:bg-background/70 dark:shadow-sm dark:shadow-black/20 ${thumbnail === 'portrait' ? '' : 'col-span-full'}`}
        >
            <header className="flex flex-col gap-4 border-b border-border/70 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h3
                            ref={headingRef}
                            tabIndex={headingRef ? -1 : undefined}
                            className="text-xl font-bold tracking-tight focus-visible:outline-none"
                        >
                            {project.title}
                        </h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                            <Trans
                                t={t}
                                i18nKey="landing.creator"
                                values={{ creator: project.creator }}
                                components={{
                                    name: <span className="font-semibold text-foreground" />,
                                }}
                            />
                        </p>
                    </div>
                </div>
                {project.dimensions && (
                    <p className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                        <Ruler
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-300"
                        />
                        {project.dimensions.startsWith('landing.')
                            ? t(project.dimensions)
                            : project.dimensions}
                    </p>
                )}
            </header>
            <div className={`grid flex-1 p-5 sm:p-6 ${columns}`}>
                {photos.map((item, index) => (
                    <a
                        key={item.image}
                        href={item.image}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-haspopup="dialog"
                        onClick={(event) => {
                            // Ctrl- or Cmd-click still opens the photo in a new tab.
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                                return;
                            event.preventDefault();
                            photoOpener.current = event.currentTarget;
                            setOpenPhoto(index);
                        }}
                        aria-label={t('landing.openPhoto', {
                            title: project.title,
                            kind: t(item.kind),
                            index: index + 1,
                        })}
                        className={`group min-w-0 self-start rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${thumbnail && index === 2 ? 'max-sm:col-span-2' : ''}`}
                    >
                        <figure>
                            <div
                                className={`relative overflow-hidden rounded-lg bg-muted ${frame}`}
                            >
                                <img
                                    src={item.image}
                                    alt={t(item.alt)}
                                    loading="lazy"
                                    className={`h-full w-full ${item.crop ? 'object-cover' : 'object-contain'}`}
                                    style={item.crop}
                                />
                                <Maximize2
                                    aria-hidden
                                    className="absolute right-2 top-2 size-6 rounded-md bg-black/70 p-1 text-white ring-1 ring-white/25"
                                />
                            </div>
                            <figcaption className="mt-3 space-y-3 break-words">
                                <p className="text-sm font-bold text-blue-700 underline-offset-4 group-hover:underline dark:text-blue-300">
                                    {t(item.kind)}
                                </p>
                                {item.note && (
                                    <p className="text-sm leading-6 text-muted-foreground">
                                        {t(item.note)}
                                    </p>
                                )}
                            </figcaption>
                        </figure>
                    </a>
                ))}
            </div>
            {(post || artwork) && (
                <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border/70 px-5 py-3 text-sm text-muted-foreground sm:px-6">
                    {post && (
                        <a
                            href={post.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={sourceLinkClassName}
                        >
                            {t(post.label)}
                            <ExternalArrow />
                        </a>
                    )}
                    {artwork && (
                        <p>
                            <Trans
                                t={t}
                                i18nKey="landing.originalArtwork"
                                values={{ title: artwork.label }}
                                components={{
                                    credit: (
                                        <a
                                            href={artwork.href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className={sourceLinkClassName}
                                        />
                                    ),
                                }}
                            />
                        </p>
                    )}
                </footer>
            )}
            {openPhoto !== null && (
                <PhotoViewer
                    title={project.title}
                    photos={photos.map((item) => ({
                        src: item.image,
                        alt: t(item.alt),
                        caption: t(item.kind),
                        note: item.note && t(item.note),
                    }))}
                    index={openPhoto}
                    opener={photoOpener}
                    onIndexChange={setOpenPhoto}
                    onClose={() => setOpenPhoto(null)}
                />
            )}
        </article>
    );
}

interface CommunityLinksProps {
    children?: React.ReactNode;
    className: string;
    testId?: string;
}

function CommunityLinks({ children, className, testId }: CommunityLinksProps) {
    const { t } = useTranslation('public');
    const linkClassName =
        'inline-flex min-h-11 items-center justify-center rounded-md px-3 text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
    const items = [
        {
            href: links.github,
            ariaLabel: t('landing.kromacutOnGitHub'),
            title: 'GitHub',
            icon: <Github aria-hidden="true" className="h-4 w-4" />,
        },
        {
            href: links.discord,
            ariaLabel: t('landing.joinKromacutOnDiscord'),
            title: 'Discord',
            icon: <MessageCircle aria-hidden="true" className="h-4 w-4 text-indigo-400" />,
        },
        {
            href: links.reddit,
            ariaLabel: t('landing.rKromacutOnReddit'),
            title: 'Reddit',
            icon: <img src={redditIcon} alt="" className="h-4 w-4 dark:invert" />,
        },
        {
            href: links.patreon,
            ariaLabel: t('landing.supportKromacutOnPatreon'),
            title: t('landing.support'),
            icon: <Heart aria-hidden="true" className="h-4 w-4 text-rose-400" />,
        },
    ];

    return (
        <nav data-testid={testId} aria-label={t('landing.communityLinks')} className={className}>
            {items.map((item) => (
                <a
                    key={item.title}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={item.ariaLabel}
                    title={item.title}
                    className={linkClassName}
                >
                    {item.icon}
                </a>
            ))}
            {children}
        </nav>
    );
}

interface ThemePickerProps {
    onChange: (themeMode: ThemeMode) => void;
    themeMode: ThemeMode;
}

function ThemePicker({ onChange, themeMode }: ThemePickerProps) {
    const { t } = useTranslation('public');
    const [open, setOpen] = React.useState(false);
    const ThemeIcon = themeMode === 'system' ? Monitor : themeMode === 'dark' ? Moon : Sun;
    const options: Array<{ icon: typeof Monitor; label: string; value: ThemeMode }> = [
        { icon: Monitor, label: t('landing.system'), value: 'system' },
        { icon: Moon, label: t('landing.dark'), value: 'dark' },
        { icon: Sun, label: t('landing.light'), value: 'light' },
    ];

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={t('landing.themeLabel', { theme: t(`landing.${themeMode}`) })}
                    title={t('landing.changeTheme')}
                    className="inline-flex min-h-11 items-center justify-center rounded-md px-3 text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <ThemeIcon aria-hidden="true" className="h-4 w-4" />
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-44 p-1.5">
                <div className="px-2 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {t('landing.theme')}
                </div>
                {options.map(({ icon: Icon, label, value }) => (
                    <button
                        key={value}
                        type="button"
                        aria-pressed={themeMode === value}
                        onClick={() => {
                            onChange(value);
                            setOpen(false);
                        }}
                        className={`flex min-h-10 w-full items-center gap-2 rounded-md px-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${themeMode === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
                    >
                        <Icon aria-hidden="true" className="h-4 w-4" />
                        {label}
                    </button>
                ))}
            </PopoverContent>
        </Popover>
    );
}

const systemNames = { mac: 'Mac', windows: 'Windows', linux: 'Linux' };

/** The desktop app for the visitor's system. Phones and unknown systems get the releases page. */
function DesktopDownloadLinks() {
    const { t } = useTranslation('public');
    const system = detectDesktopSystem(navigator);
    const [main, ...others] = system ? desktopDownloads(system, __APP_VERSION__) : [];
    const fileNames: Record<string, string> = {
        intelMac: t('landing.intelMac'),
        offlineInstaller: t('landing.offlineInstaller'),
        deb: '.deb',
        rpm: '.rpm',
    };
    const linkClass =
        'inline-flex min-h-11 items-center underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-6';

    return (
        <>
            <a
                href={main?.href ?? links.releases}
                target={main ? undefined : '_blank'}
                rel={main ? undefined : 'noopener noreferrer'}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background px-5 py-2.5 font-bold transition-colors motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <Download aria-hidden="true" className="h-4 w-4" />
                {system
                    ? t('landing.downloadFor', { system: systemNames[system] })
                    : t('landing.desktopReleases')}
            </a>
            {main && (
                <p
                    data-testid="landing-other-downloads"
                    className="col-span-full flex flex-wrap justify-center gap-x-5 text-sm text-muted-foreground"
                >
                    {others.map(({ id, href }) => (
                        <a key={id} href={href} className={linkClass}>
                            {fileNames[id]}
                        </a>
                    ))}
                    <a
                        href={links.releases}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={linkClass}
                    >
                        {t('landing.allReleases')}
                    </a>
                </p>
            )}
        </>
    );
}

export default function LandingPage({ onOpenFile }: { onOpenFile: (file: File) => void }) {
    const { t } = useTranslation('public');
    const imageInputRef = React.useRef<HTMLInputElement>(null);
    const fileDragOver = useWindowFileDrop({ enabled: true, onFile: onOpenFile });
    usePreventFileNavigation();
    const [themeMode, setTheme] = useThemeMode();
    const [menuOpen, setMenuOpen] = React.useState(false);
    React.useEffect(() => {
        if (!menuOpen) return;
        const desktop = window.matchMedia('(min-width: 64rem)');
        const close = () => setMenuOpen(false);
        desktop.addEventListener('change', close);
        return () => desktop.removeEventListener('change', close);
    }, [menuOpen]);
    const scrollRootRef = React.useRef<HTMLElement>(null);
    const [showcaseExpanded, setShowcaseExpanded] = React.useState(false);
    const firstMoreRef = React.useRef<HTMLHeadingElement>(null);
    const headerActionRef = React.useRef<HTMLAnchorElement>(null);
    const heroActionRef = React.useRef<HTMLAnchorElement>(null);
    const finalActionRef = React.useRef<HTMLAnchorElement>(null);
    const showStickyCta = useStickyMobileCta(
        scrollRootRef,
        headerActionRef,
        heroActionRef,
        finalActionRef
    );
    const primaryNavItems = [
        { href: '#workflow', label: t('landing.howItWorks') },
        { href: docsPath('overview'), label: t('landing.docs') },
        { href: links.releases, label: t('landing.releases'), external: true },
    ];
    const footerLinkClassName =
        'inline-flex min-h-11 items-center gap-2 rounded-md px-1 transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:wrap-anywhere [&>svg]:shrink-0';
    const footerGroupClassName =
        'grid grid-cols-2 items-center gap-x-3 gap-y-0 sm:flex sm:flex-wrap sm:gap-x-6 sm:gap-y-3 lg:justify-end';
    const footerCommunityLinks = [
        {
            href: docsPath('overview'),
            label: t('landing.docs'),
            icon: <BookOpen aria-hidden="true" className="h-4 w-4" />,
        },
        {
            href: links.releases,
            label: t('landing.releases'),
            external: true,
            icon: <Download aria-hidden="true" className="h-4 w-4" />,
        },
        {
            href: links.github,
            label: 'GitHub',
            external: true,
            icon: <Github aria-hidden="true" className="h-4 w-4" />,
        },
        {
            href: links.discord,
            label: 'Discord',
            external: true,
            icon: <MessageCircle aria-hidden="true" className="h-4 w-4" />,
        },
        {
            href: links.patreon,
            label: t('landing.supportKromacut'),
            external: true,
            icon: <Heart aria-hidden="true" className="h-4 w-4" />,
        },
    ];
    const footerUtilityLinks = [
        {
            href: publicPath('/awards'),
            testId: 'landing-awards-link',
            label: t('navigation.awards'),
            icon: <Award aria-hidden="true" className="h-4 w-4" />,
        },
        {
            href: publicPath('/privacy'),
            testId: 'landing-privacy-link',
            label: t('landing.privacy'),
            icon: <ShieldCheck aria-hidden="true" className="h-4 w-4" />,
        },
        {
            href: publicPath('/terms'),
            testId: 'landing-terms-link',
            label: t('landing.terms'),
            icon: <FileText aria-hidden="true" className="h-4 w-4" />,
        },
    ];

    return (
        <main
            ref={scrollRootRef}
            data-testid="landing-page"
            className="landing-page h-full overflow-x-hidden overflow-y-auto bg-[#f6f8fc] text-foreground dark:bg-background"
        >
            <a
                href="#workflow"
                className="sr-only z-50 rounded-md bg-blue-700 px-4 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-blue-700"
            >
                {t('landing.skipToWorkflow')}
            </a>

            <div data-testid="landing-hero" className="relative isolate flex min-h-screen flex-col">
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-full overflow-hidden"
                >
                    <div className="absolute left-[8%] top-[-13rem] h-[34rem] w-[34rem] rounded-full bg-primary/20 blur-[100px]" />
                    <div className="absolute right-[-8rem] top-[8rem] h-[28rem] w-[28rem] rounded-full bg-fuchsia-500/10 blur-[100px]" />
                    <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(71,85,105,0.12)_1px,transparent_1px),linear-gradient(to_bottom,rgba(71,85,105,0.12)_1px,transparent_1px)] bg-[size:3rem_3rem] [mask-image:linear-gradient(to_bottom,black,transparent_88%)] dark:bg-[linear-gradient(to_right,rgba(148,163,184,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.06)_1px,transparent_1px)]" />
                </div>

                <header className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 border-b border-slate-200/80 bg-white/55 px-4 py-3 backdrop-blur-xl md:gap-6 md:px-8 md:py-5 lg:gap-3 lg:px-10 xl:gap-6 dark:border-transparent dark:bg-transparent">
                    <a
                        href={APP_PATH}
                        aria-label="Kromacut"
                        className="flex items-center gap-1.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background max-md:@container max-md:min-w-9 max-lg:flex-1 md:gap-3"
                    >
                        <img src={logo} alt="" className="h-9 w-auto sm:h-10" />
                        <span className="hidden font-sans text-sm font-extrabold tracking-[1px] @min-[8.5rem]:inline md:inline md:text-lg md:tracking-[0.12em]">
                            KROMACUT
                        </span>
                    </a>
                    <nav
                        aria-label={t('landing.mainNavigation')}
                        className="hidden items-center text-sm font-semibold whitespace-nowrap text-muted-foreground lg:flex xl:gap-7"
                    >
                        {primaryNavItems.map((item) => (
                            <a
                                key={item.href}
                                href={item.href}
                                target={item.external ? '_blank' : undefined}
                                rel={item.external ? 'noopener noreferrer' : undefined}
                                className="inline-flex min-h-11 items-center rounded-md px-2 transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                {item.label}
                            </a>
                        ))}
                    </nav>
                    <CommunityLinks
                        testId="landing-community-links"
                        className="ml-auto hidden shrink-0 items-center lg:flex xl:gap-1"
                    >
                        <LanguageSetting iconOnly />
                        <ThemePicker themeMode={themeMode} onChange={setTheme} />
                    </CommunityLinks>
                    <a
                        href={APP_PATH}
                        data-testid="landing-open-app"
                        ref={headerActionRef}
                        className="group inline-flex min-h-11 items-center gap-2 rounded-lg bg-foreground px-3 lg:shrink-0 lg:whitespace-nowrap py-2 text-sm font-bold text-background shadow-lg shadow-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background motion-safe:transition-transform motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 sm:px-4"
                    >
                        {t('landing.openKromacut')}
                        <ExternalArrow />
                    </a>
                    <Popover open={menuOpen} onOpenChange={setMenuOpen}>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                aria-label={t('landing.mobileNavigation')}
                                className="grid h-11 w-10 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
                            >
                                <Menu className="h-5 w-5" aria-hidden />
                            </button>
                        </PopoverTrigger>
                        <PopoverContent
                            align="end"
                            aria-label={t('landing.mobileNavigation')}
                            className="max-h-[var(--radix-popover-content-available-height)] w-72 overflow-y-auto p-2"
                            onCloseAutoFocus={(event) => {
                                // Keep focus at the in-page link's destination.
                                if (document.activeElement?.id === 'workflow')
                                    event.preventDefault();
                            }}
                        >
                            <nav
                                aria-label={t('landing.mobileNavigation')}
                                className="flex flex-col text-sm font-semibold text-muted-foreground"
                            >
                                {primaryNavItems.map((item) => (
                                    <a
                                        key={item.href}
                                        href={item.href}
                                        onClick={() => setMenuOpen(false)}
                                        target={item.external ? '_blank' : undefined}
                                        rel={item.external ? 'noopener noreferrer' : undefined}
                                        className="inline-flex min-h-11 items-center rounded-md px-3 transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        {item.label}
                                    </a>
                                ))}
                            </nav>
                            <CommunityLinks
                                testId="landing-mobile-community-links"
                                className="mt-1 flex items-center justify-center gap-1 border-t border-border/50 pt-1"
                            >
                                <LanguageSetting iconOnly />
                                <ThemePicker themeMode={themeMode} onChange={setTheme} />
                            </CommunityLinks>
                        </PopoverContent>
                    </Popover>
                </header>

                <section className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-8 px-5 pb-12 pt-7 sm:gap-14 sm:px-8 sm:pb-20 sm:pt-12 md:pb-28 md:pt-20 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12 lg:px-10 lg:pt-24">
                    <div className="max-w-2xl">
                        <div className="mb-4 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.18em] text-primary sm:mb-6">
                            <span aria-hidden="true" className="h-px w-8 bg-primary/70" />
                            {t('landing.openSourceBrowserFirst')}
                        </div>
                        <h1 className="max-w-2xl text-balance font-sans text-[2.625rem] font-extrabold leading-none tracking-[-0.045em] sm:text-6xl sm:leading-[0.95] lg:text-7xl">
                            <Trans
                                t={t}
                                i18nKey="landing.heroTitle"
                                components={{
                                    accent: (
                                        <span className="bg-gradient-to-r from-blue-700 via-violet-600 to-fuchsia-600 bg-clip-text text-transparent dark:from-primary dark:via-violet-400 dark:to-fuchsia-400" />
                                    ),
                                }}
                            />
                        </h1>
                        <p className="mt-4.5 max-w-xl text-base leading-relaxed text-muted-foreground sm:mt-7 sm:text-xl sm:leading-8">
                            {t('landing.kromacutTransforms2DImagesIntoStackedColorLayered3DPrints')}
                        </p>
                        <div className="mt-6 flex flex-col gap-3 sm:mt-9 sm:flex-row sm:items-center">
                            <a
                                ref={heroActionRef}
                                href={APP_PATH}
                                className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-3 font-bold text-white shadow-xl shadow-blue-700/20 hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background motion-safe:transition motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 motion-reduce:transition-none"
                            >
                                {t('landing.startCreating')}
                                <ExternalArrow />
                            </a>
                            <a
                                href={docsPath('quick-start')}
                                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-border bg-card/60 px-5 py-3 font-bold text-foreground transition-colors motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
                            >
                                <BookOpen aria-hidden="true" className="h-4 w-4" />
                                {t('landing.readTheQuickStart')}
                            </a>
                        </div>
                        <button
                            type="button"
                            data-testid="landing-choose-image"
                            onClick={() => imageInputRef.current?.click()}
                            className="mt-3 flex w-full max-w-xl cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed border-blue-700/35 bg-card/60 p-4 text-left transition-colors hover:border-blue-700 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none dark:border-blue-300/35 dark:hover:border-blue-300"
                        >
                            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
                                <ImagePlus aria-hidden="true" className="size-5" />
                            </span>
                            <span className="min-w-0">
                                <span className="block font-bold pointer-coarse:hidden">
                                    {t('landing.dropImage')}
                                </span>
                                <span className="hidden font-bold pointer-coarse:block">
                                    {t('landing.chooseImage')}
                                </span>
                                <span className="block text-sm text-muted-foreground">
                                    {t('landing.dropImageHint')}
                                </span>
                            </span>
                        </button>
                        <input
                            ref={imageInputRef}
                            type="file"
                            accept="image/*"
                            hidden
                            data-testid="landing-image-input"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                if (file) onOpenFile(file);
                            }}
                        />
                        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground sm:gap-y-3">
                            {[
                                t('landing.freeToUse'),
                                t('landing.browserDesktop'),
                                t('landing.sTL3MFExport'),
                            ].map((item) => (
                                <span key={item} className="inline-flex items-center gap-2">
                                    <Check
                                        aria-hidden="true"
                                        className="h-4 w-4 text-emerald-700 sm:text-emerald-400 dark:text-emerald-400"
                                    />
                                    {item}
                                </span>
                            ))}
                        </div>
                    </div>

                    <div className="relative mx-auto w-full max-w-2xl lg:ml-auto">
                        <div
                            aria-hidden="true"
                            className="absolute inset-0 rounded-[2rem] bg-primary/10 blur-3xl sm:-inset-8"
                        />
                        <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white/90 p-2 shadow-2xl shadow-slate-300/60 backdrop-blur dark:border-white/10 dark:bg-card/80 dark:shadow-black/30">
                            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border px-3 py-2.5 text-[11px] font-bold uppercase tracking-[0.09em] text-muted-foreground">
                                <span>{t('landing.text3DLayerPreview')}</span>
                                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                                    <span className="size-1.5 shrink-0 rounded-full bg-current" />
                                    {t('landing.readyToPrint')}
                                </span>
                            </div>
                            <div className="relative aspect-[1.22] overflow-hidden rounded-xl bg-black/20">
                                <HeroPreview alt={t('landing.colorLayered3DPrintPreview')} />
                            </div>
                        </div>
                        <div className="absolute -bottom-12 -left-4 hidden items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xl shadow-slate-300/50 sm:flex dark:border-border dark:bg-card dark:shadow-black/30">
                            <div className="flex -space-x-1.5">
                                {['#142836', '#0278b5', '#8ba53f', '#dce5ed'].map((color) => (
                                    <span
                                        key={color}
                                        className="h-7 w-7 rounded-full border-2 border-card"
                                        style={{ backgroundColor: color }}
                                    />
                                ))}
                            </div>
                            <div>
                                <div className="text-xs font-bold">
                                    {t('landing.paletteMapped')}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                    {t('landing.text4PrintableColors')}
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            </div>

            <section
                data-testid="landing-needs"
                aria-labelledby="landing-needs-title"
                className="border-t border-slate-200/90 dark:border-border/70"
            >
                <div className="mx-auto grid max-w-7xl gap-x-5 gap-y-6 px-5 py-8 sm:grid-cols-3 sm:px-8 sm:py-10 lg:grid-cols-4 lg:items-center lg:px-10">
                    <h2
                        id="landing-needs-title"
                        className="text-2xl font-extrabold tracking-tight sm:col-span-full lg:col-span-1"
                    >
                        {t('landing.needTitle')}
                    </h2>
                    {needs.map(({ icon: Icon, title, text }) => (
                        <div key={title} className="flex items-start gap-3">
                            <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-border bg-card text-blue-700 dark:text-blue-300">
                                <Icon aria-hidden="true" className="size-5" />
                            </span>
                            <div>
                                <p className="font-bold">{t(title)}</p>
                                <p className="text-sm text-muted-foreground">{t(text)}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            <section
                id="workflow"
                tabIndex={-1}
                className="scroll-mt-8 border-y border-slate-200/90 bg-white/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:border-border/70 dark:bg-card/30"
            >
                <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-20 lg:px-10 lg:py-28">
                    <div className="max-w-2xl">
                        <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-300">
                            {t('landing.fromImageToObject')}
                        </p>
                        <h2 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
                            {t('landing.aSimpleWorkflowWithSeriousControl')}
                        </h2>
                        <p className="mt-5 text-lg leading-8 text-muted-foreground">
                            {t('landing.goFromAFlatImageToALayeredPrintWithout')}
                        </p>
                    </div>
                    <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                        {workflow.map((step) => (
                            <article
                                key={step.number}
                                className="group overflow-hidden rounded-xl border border-slate-200/90 bg-white/90 shadow-md shadow-slate-200/60 transition-transform motion-safe:hover:-translate-y-1 motion-reduce:transition-none dark:border-border dark:bg-background/70 dark:shadow-sm dark:shadow-black/20"
                            >
                                <img
                                    src={step.image}
                                    alt={t(step.alt)}
                                    loading="lazy"
                                    className="aspect-[4/3] w-full border-b border-border bg-muted object-cover"
                                />
                                <div className="p-4 max-sm:grid max-sm:grid-cols-[auto_1fr] max-sm:items-center max-sm:gap-x-2.5 sm:p-5">
                                    <div className="font-mono text-xs font-bold text-blue-700 max-sm:rounded-md max-sm:bg-accent max-sm:px-1.5 max-sm:py-1 dark:text-blue-300">
                                        {step.number}
                                    </div>
                                    <h3 className="text-lg font-bold sm:mt-3">{t(step.title)}</h3>
                                    <p className="col-span-2 mt-1.5 text-sm leading-6 text-muted-foreground sm:mt-2">
                                        {t(step.description)}
                                    </p>
                                </div>
                            </article>
                        ))}
                    </div>
                </div>
            </section>

            <section className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-12 sm:px-8 sm:py-20 md:py-28 lg:grid-cols-[1.05fr_0.95fr] lg:px-10">
                <PrintComparison />
                <div className="max-w-xl">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-300">
                        {t('landing.builtForRealPrints')}
                    </p>
                    <h2 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
                        {t('landing.yourFilamentYourPaletteYourModel')}
                    </h2>
                    <p className="mt-5 text-lg leading-8 text-muted-foreground">
                        {t('landing.useManualSlicingWhenYouWantPixelLevelControlOr')}
                    </p>
                    <ul className="mt-7 space-y-3 text-sm text-foreground">
                        {[
                            t('landing.nonDestructiveImageAdjustments'),
                            t('landing.threeJsLayerByLayer3DPreview'),
                            t('landing.calibratedAutoPaintWithDeterministicSearch'),
                            t('landing.slicerFriendlySTLAndMultiMaterial3MF'),
                        ].map((item) => (
                            <li key={item} className="flex items-start gap-3">
                                <Check
                                    aria-hidden="true"
                                    className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-400"
                                />
                                {item}
                            </li>
                        ))}
                    </ul>
                    <a
                        href={APP_PATH}
                        className="mt-9 inline-flex items-center gap-2 font-bold text-blue-700 underline decoration-blue-700/30 underline-offset-4 transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300 dark:decoration-blue-300/30"
                    >
                        {t('landing.openTheTool')}
                        <ExternalArrow />
                    </a>
                </div>
            </section>

            <section
                data-testid="landing-multi-head"
                aria-labelledby="landing-multi-head-heading"
                className="border-t border-slate-200/90 dark:border-border/70"
            >
                <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-12 sm:px-8 sm:py-20 lg:grid-cols-2 lg:gap-16 lg:px-10">
                    <div className="max-w-xl">
                        <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-300">
                            {t('landing.multiHeadEyebrow')}
                        </p>
                        <h2
                            id="landing-multi-head-heading"
                            className="mt-4 text-3xl font-extrabold tracking-tight text-balance sm:text-5xl"
                        >
                            {t('landing.multiHeadTitle')}
                        </h2>
                        <p className="mt-5 text-lg leading-8 text-muted-foreground">
                            {t('landing.multiHeadText')}
                        </p>
                        <ul className="mt-7 space-y-3 text-sm text-foreground">
                            {[
                                t('landing.multiHeadCount'),
                                t('landing.multiHeadSchedule'),
                                t('landing.multiHeadFilaments'),
                            ].map((item) => (
                                <li key={item} className="flex items-start gap-3">
                                    <Check
                                        aria-hidden="true"
                                        className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-700 dark:text-emerald-400"
                                    />
                                    {item}
                                </li>
                            ))}
                        </ul>
                        <a
                            href={docsPath('multi-head-printing')}
                            className="mt-9 inline-flex items-center gap-2 font-bold text-blue-700 underline decoration-blue-700/30 underline-offset-4 transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300 dark:decoration-blue-300/30"
                        >
                            {t('landing.multiHeadGuide')}
                            <ExternalArrow />
                        </a>
                    </div>
                    <figure className="rounded-xl border border-slate-200/90 bg-white/90 px-5 pb-4 pt-2 shadow-md shadow-slate-200/60 sm:px-7 dark:border-border dark:bg-card dark:shadow-none">
                        <ul>
                            {headPlan.map(({ head, name, color, from, to }) => (
                                <li
                                    key={head}
                                    className="flex items-center gap-3 border-b border-border py-4 text-sm sm:gap-4 sm:text-base"
                                >
                                    <span className="w-24 shrink-0 font-bold">
                                        {t('landing.multiHeadHead', { head })}
                                    </span>
                                    <span
                                        aria-hidden="true"
                                        className="h-6 w-6 shrink-0 rounded-full border border-black/15 dark:border-white/25"
                                        style={{ backgroundColor: color }}
                                    />
                                    <span className="min-w-0 flex-1">{t(name)}</span>
                                    <span className="text-right text-muted-foreground">
                                        {t('landing.multiHeadLayers', { from, to })}
                                    </span>
                                </li>
                            ))}
                        </ul>
                        <figcaption className="pt-4 text-sm text-muted-foreground">
                            {t('landing.multiHeadExample')}
                        </figcaption>
                    </figure>
                </div>
            </section>

            <section
                data-testid="community-showcase"
                className="border-y border-slate-200/90 bg-white/65 dark:border-border/70 dark:bg-card/30"
            >
                <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-20 lg:px-10 lg:py-24">
                    <div className="max-w-4xl">
                        <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-300">
                            {t('landing.communityShowcase')}
                        </p>
                        <h2 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
                            {t('landing.madeByTheKromacutCommunity')}
                        </h2>
                        <p className="mt-5 text-lg leading-8 text-muted-foreground">
                            {t(
                                'landing.finishedPrintsAndBehindTheScenesPreviewsFromPeopleCreating'
                            )}
                        </p>
                    </div>
                    <div
                        data-testid="community-gallery"
                        className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-2"
                    >
                        {showcaseProjects.map((project, index) => (
                            <ShowcaseCard
                                key={project.title}
                                project={project}
                                hidden={!showcaseExpanded && index >= SHOWCASE_PREVIEW_COUNT}
                                headingRef={
                                    index === SHOWCASE_PREVIEW_COUNT ? firstMoreRef : undefined
                                }
                            />
                        ))}
                    </div>
                    {!showcaseExpanded && showcaseProjects.length > SHOWCASE_PREVIEW_COUNT && (
                        <div className="mt-8 flex justify-center">
                            <button
                                type="button"
                                data-testid="community-showcase-show-all"
                                onClick={() => {
                                    setShowcaseExpanded(true);
                                    // The button goes away, so keyboard focus continues at the first new print.
                                    requestAnimationFrame(() => firstMoreRef.current?.focus());
                                }}
                                className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-background px-5 py-2.5 text-sm font-bold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                {t('landing.showAllPrints', { count: showcaseProjects.length })}
                                <ChevronDown aria-hidden="true" className="h-4 w-4" />
                            </button>
                        </div>
                    )}
                    <div className="mt-8 flex flex-col gap-4 rounded-xl border border-blue-500/20 bg-blue-500/5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                        <div>
                            <p className="font-bold">{t('landing.shareTitle')}</p>
                            <p className="mt-1 text-sm leading-6 text-muted-foreground">
                                {t('landing.shareText')}
                            </p>
                        </div>
                        <div
                            data-testid="landing-share-links"
                            className="grid shrink-0 grid-cols-3 gap-2.5"
                        >
                            {[
                                {
                                    href: links.discord,
                                    label: 'Discord',
                                    icon: <MessageCircle aria-hidden="true" className="h-4 w-4" />,
                                },
                                {
                                    href: links.reddit,
                                    label: 'Reddit',
                                    icon: (
                                        <img
                                            src={redditIcon}
                                            alt=""
                                            className="h-4 w-4 dark:invert"
                                        />
                                    ),
                                },
                                {
                                    href: `${links.github}/pulls`,
                                    label: 'GitHub',
                                    icon: <Github aria-hidden="true" className="h-4 w-4" />,
                                },
                            ].map((item, index) => (
                                <a
                                    key={item.label}
                                    href={item.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-2 py-2.5 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4 ${
                                        index === 0
                                            ? 'border-blue-700 bg-blue-700 text-white hover:border-blue-800 hover:bg-blue-800'
                                            : 'border-border bg-background hover:bg-muted'
                                    }`}
                                >
                                    {item.icon}
                                    {item.label}
                                </a>
                            ))}
                        </div>
                    </div>
                </div>
            </section>

            <section
                data-testid="landing-awards"
                aria-labelledby="landing-awards-heading"
                className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-20 md:py-24 lg:px-10"
            >
                <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:gap-12 sm:text-left">
                    <img
                        src={innovationFundMedal}
                        alt=""
                        width={480}
                        height={480}
                        loading="lazy"
                        decoding="async"
                        className="h-36 w-36 flex-shrink-0 drop-shadow-xl sm:h-44 sm:w-44"
                    />
                    <div className="max-w-2xl">
                        <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-300">
                            {t('navigation.awards')}
                        </p>
                        <h2
                            id="landing-awards-heading"
                            className="mt-3 text-3xl font-extrabold tracking-tight max-sm:text-balance sm:mt-4 sm:text-4xl"
                        >
                            {t('landing.snapmakerInnovationFundWinner')}
                        </h2>
                        <a
                            href={links.snapmakerInnovationFund}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-4.5 inline-flex items-center gap-2 font-bold text-blue-700 underline decoration-blue-700/30 underline-offset-4 transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:mt-6 dark:text-blue-300 dark:decoration-blue-300/30"
                        >
                            {t('landing.aboutTheSnapmakerInnovationFund')}
                            <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                        </a>
                    </div>
                </div>
            </section>

            <section
                data-testid="landing-questions"
                aria-labelledby="landing-questions-heading"
                className="border-t border-slate-200/90 dark:border-border/70"
            >
                <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-20 lg:px-10">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700 dark:text-blue-300">
                        {t('landing.faqEyebrow')}
                    </p>
                    <h2
                        id="landing-questions-heading"
                        className="mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl"
                    >
                        {t('landing.faqTitle')}
                    </h2>
                    <div className="mt-8 sm:mt-10">
                        {questions.map(([question, answer], index) => (
                            <details
                                key={question}
                                open={index === 0}
                                className="group border-b border-border"
                            >
                                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-md py-4 text-lg font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                                    {t(question)}
                                    <Plus
                                        aria-hidden="true"
                                        className="h-5 w-5 shrink-0 text-muted-foreground group-open:hidden"
                                    />
                                    <Minus
                                        aria-hidden="true"
                                        className="hidden h-5 w-5 shrink-0 text-muted-foreground group-open:block"
                                    />
                                </summary>
                                <p className="max-w-3xl pb-5 leading-7 text-muted-foreground">
                                    {t(answer)}
                                </p>
                            </details>
                        ))}
                    </div>
                </div>
            </section>

            <section className="border-t border-slate-200/90 bg-slate-100/80 dark:border-border/70 dark:bg-muted/20">
                <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-5 py-14 max-sm:pt-12 sm:px-8 md:flex-row md:items-center lg:px-10">
                    <div>
                        <p className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                            {t('landing.readyToMakeAFlatImagePhysical')}
                        </p>
                        <p className="mt-2 text-muted-foreground">
                            {t('landing.startWithAnImageFinishWithAPrint')}
                        </p>
                    </div>
                    <div className="grid shrink-0 gap-3 max-sm:w-full sm:grid-cols-2 [&>a]:justify-center">
                        <a
                            ref={finalActionRef}
                            data-testid="landing-final-cta"
                            href={APP_PATH}
                            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 font-bold text-white shadow-lg shadow-blue-700/20 hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition motion-safe:hover:-translate-y-0.5 motion-reduce:transition-none"
                        >
                            {t('landing.openKromacut')}
                            <ExternalArrow />
                        </a>
                        <DesktopDownloadLinks />
                    </div>
                </div>
            </section>

            <footer className="mx-auto grid max-w-7xl gap-8 px-5 py-10 sm:px-8 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-x-12 lg:px-10">
                <div>
                    <a
                        href={APP_PATH}
                        className="inline-flex min-h-11 items-center gap-3 font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <img src={logo} alt="" className="h-8 w-auto" /> Kromacut
                    </a>
                    <p className="mt-3 max-w-sm text-sm leading-6 text-muted-foreground">
                        {t('landing.openSourceToolsForTurningImagesIntoColorLayered3D')}
                    </p>
                </div>
                <nav
                    aria-label={t('landing.footerNavigation')}
                    className="flex min-w-0 flex-col gap-2 text-sm text-muted-foreground sm:gap-3"
                >
                    <div
                        data-testid="landing-footer-community"
                        className={`${footerGroupClassName} max-sm:[&>a:last-child]:col-span-2`}
                    >
                        {footerCommunityLinks.map((item) => (
                            <a
                                key={item.href}
                                href={item.href}
                                target={item.external ? '_blank' : undefined}
                                rel={item.external ? 'noopener noreferrer' : undefined}
                                className={footerLinkClassName}
                            >
                                {item.icon}
                                {item.label}
                            </a>
                        ))}
                    </div>
                    <div
                        data-testid="landing-footer-utility"
                        className={`${footerGroupClassName} max-sm:border-t max-sm:pt-2 max-sm:[&_button]:h-auto max-sm:[&_button]:py-0.5 max-sm:[&_button>span]:whitespace-normal max-sm:[&_button>span]:wrap-anywhere max-sm:[&_button>span]:text-left`}
                    >
                        {footerUtilityLinks.map((item) => (
                            <a
                                key={item.href}
                                href={item.href}
                                data-testid={item.testId}
                                className={footerLinkClassName}
                            >
                                {item.icon}
                                {item.label}
                            </a>
                        ))}
                        <LanguageSetting compact />
                    </div>
                </nav>
            </footer>
            {fileDragOver && <DropOverlay />}
            {showStickyCta && (
                <div
                    data-testid="landing-sticky-cta"
                    className="landing-mobile-cta fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 pt-3 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur-md md:hidden"
                >
                    <a
                        href={APP_PATH}
                        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-3 font-bold text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                        {t('landing.openKromacut')}
                        <ExternalArrow />
                    </a>
                </div>
            )}
        </main>
    );
}
