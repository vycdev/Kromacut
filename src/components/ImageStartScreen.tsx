import { useEffect, useRef } from 'react';
import { FolderOpen, ImagePlus, Sparkles, Upload } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { isApplePlatform } from '@/lib/utils';
import { SAMPLE_IMAGES } from '@/lib/sampleImages';

interface ImageStartScreenProps {
    /** Importing or processing; the image actions wait until it finishes. */
    disabled: boolean;
    openProjectDisabled: boolean;
    onChooseImage: () => void;
    onTrySample: (src: string) => void;
    onOpenProject: () => void;
    /** Moves focus to Choose image on mount, e.g. after Remove image took focus away. */
    focusOnMount?: boolean;
    /** Called once focus has moved, so the request is not repeated on a later mount. */
    onFocused?: () => void;
}

const STEPS = ['reduce', 'filaments', 'download'] as const;
const PASTE_KEYS = isApplePlatform() ? '⌘V' : 'Ctrl+V';

/** Empty 2D preview: ways to open an image or a project, and the steps that follow. */
export default function ImageStartScreen({
    disabled,
    openProjectDisabled,
    onChooseImage,
    onTrySample,
    onOpenProject,
    focusOnMount = false,
    onFocused,
}: ImageStartScreenProps) {
    const { t } = useTranslation('workspace');
    const chooseRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!focusOnMount) return;
        chooseRef.current?.focus();
        onFocused?.();
        // Only on mount: later prop changes must not move focus again.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
        <div
            className="absolute inset-0 z-20 flex overflow-y-auto bg-canvas p-3 max-sm:static max-sm:overflow-visible sm:p-8"
            data-testid="image-start-screen"
        >
            {/* m-auto centers it, yet keeps the top reachable by scrolling in short panes. */}
            <div className="@container m-auto flex w-full max-w-[40rem] flex-col gap-3">
                <section
                    aria-labelledby="image-start-title"
                    className="flex w-full flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-primary/40 bg-card px-4 py-6 text-center sm:px-6 sm:py-12"
                >
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-foreground">
                        <Upload className="h-7 w-7" aria-hidden />
                    </span>
                    <h2 id="image-start-title" className="mt-2 text-xl font-bold">
                        {t('startScreen.title')}
                    </h2>
                    <p className="max-w-md text-sm text-muted-foreground">
                        {t('startScreen.description')}
                    </p>
                    <div className="mt-3 flex w-full max-w-64 flex-col gap-3 @lg:max-w-none @lg:flex-row @lg:justify-center">
                        <Button
                            ref={chooseRef}
                            size="lg"
                            className="h-auto min-h-10 whitespace-normal px-5 py-2"
                            onClick={onChooseImage}
                            disabled={disabled}
                            data-testid="start-choose-image"
                        >
                            <ImagePlus className="h-4 w-4" aria-hidden />
                            {t('startScreen.chooseImage')}
                        </Button>
                        <Button
                            size="lg"
                            variant="outline"
                            className="h-auto min-h-10 whitespace-normal border-border bg-background px-5 py-2 hover:border-border hover:bg-muted"
                            onClick={onOpenProject}
                            disabled={openProjectDisabled}
                            data-testid="start-open-project"
                        >
                            <FolderOpen className="h-4 w-4" aria-hidden />
                            {t('project.open')}
                        </Button>
                    </div>
                    {/* Phones and tablets have no paste shortcut. */}
                    <p className="mt-2 text-xs text-muted-foreground max-sm:hidden pointer-coarse:hidden">
                        <Trans
                            t={t}
                            i18nKey="startScreen.paste"
                            values={{ keys: PASTE_KEYS }}
                            components={{
                                kbd: (
                                    <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-sans font-semibold" />
                                ),
                            }}
                        />
                    </p>
                    <div
                        role="group"
                        aria-labelledby="start-samples-title"
                        className="mt-4 w-full max-w-md border-t border-border pt-5"
                    >
                        <p
                            id="start-samples-title"
                            className="flex items-center justify-center gap-1.5 text-sm font-medium"
                        >
                            <Sparkles className="h-4 w-4 text-primary" aria-hidden />
                            {t('startScreen.trySample')}
                        </p>
                        <div className="mt-3 grid grid-cols-3 gap-3">
                            {SAMPLE_IMAGES.map(({ id, src }) => (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => onTrySample(src)}
                                    disabled={disabled}
                                    data-testid={
                                        id === 'logo' ? 'start-try-sample' : `start-sample-${id}`
                                    }
                                    className="group min-w-0 cursor-pointer rounded-lg text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-default disabled:opacity-50"
                                >
                                    <img
                                        src={src}
                                        alt=""
                                        className={`aspect-[4/3] w-full rounded-lg border border-border bg-muted/40 transition-colors group-hover:border-primary/60 ${id === 'logo' ? 'object-contain p-2' : 'object-cover'}`}
                                    />
                                    <span className="mt-1.5 block [overflow-wrap:anywhere]">
                                        {t(`startScreen.samples.${id}`)}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>
                </section>
                <ol aria-label={t('startScreen.steps')} className="grid gap-2.5 @lg:grid-cols-3">
                    {STEPS.map((step, index) => (
                        <li
                            key={step}
                            className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-sm"
                        >
                            <span
                                aria-hidden
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground"
                            >
                                {index + 1}
                            </span>
                            <span className="min-w-0 [overflow-wrap:anywhere]">
                                <span className="block font-semibold">
                                    {t(`startScreen.${step}`)}
                                </span>
                                <span className="block text-xs text-muted-foreground">
                                    {t(`startScreen.${step}Hint`)}
                                </span>
                            </span>
                        </li>
                    ))}
                </ol>
            </div>
        </div>
    );
}
