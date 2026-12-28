import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, GalleryThumbnails, Loader } from 'lucide-react';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CornerClose } from '@/components/ui/corner-close';
import { sampleCanvasImage } from '../hooks/canvasTools';
import { quantizeRunnerDeps } from '../hooks/useQuantize';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import { resolveQuantizeApply, type QuantizeApplySettings } from '../lib/quantizeApply';
import { createQuantizeRunner } from '../lib/quantizeClient';

/** Longest side of the copy the algorithms run on: sharp in a tile, and quick to reduce. */
const PREVIEW_SIDE = 512;

interface Props {
    /** The image Apply reads; null while there is none. */
    image: HTMLCanvasElement | null;
    options: { value: string; label: string }[];
    /** The algorithm chosen in the list. */
    algorithm: string;
    settings: Omit<QuantizeApplySettings, 'algorithm'>;
    disabled: boolean;
    /** Chooses an algorithm and applies it. */
    onUse: (algorithm: string) => void;
}

/** The image reduced by one algorithm, or its spinner or failure. */
function Preview({ result }: { result: ImageData | 'failed' | undefined }) {
    const { t } = useTranslation('workspace');
    const canvas = useRef<HTMLCanvasElement>(null);
    const pixels = result === 'failed' ? undefined : result;
    useEffect(() => {
        if (!pixels || !canvas.current) return;
        canvas.current.width = pixels.width;
        canvas.current.height = pixels.height;
        canvas.current.getContext('2d')?.putImageData(pixels, 0, 0);
    }, [pixels]);
    return (
        <span className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded bg-muted">
            {pixels ? (
                <canvas ref={canvas} aria-hidden className="h-full w-full object-contain" />
            ) : result === 'failed' ? (
                <span className="px-2 text-xs text-muted-foreground">
                    {t('controlsPanel.compareFailed')}
                </span>
            ) : (
                <Loader className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
            )}
        </span>
    );
}

/** Mounted while the dialog is open: runs every algorithm once, one after the other. */
function Comparison({ image, options, algorithm, settings, onUse }: Omit<Props, 'disabled'>) {
    const { t } = useTranslation('workspace');
    const [chosen, setChosen] = useState(algorithm);
    const [results, setResults] = useState<Record<string, ImageData | 'failed'>>({});
    // Nothing behind the open dialog can change, so the previews are made once.
    const inputs = useRef({ image, options, settings });
    useEffect(() => {
        const { image, options, settings } = inputs.current;
        const source = image && sampleCanvasImage(image, PREVIEW_SIDE);
        if (!source) return;
        const abort = new AbortController();
        const runner = createQuantizeRunner(quantizeRunnerDeps);
        // None takes the longest on a photo with many colors, so it doesn't hold up the others.
        const order = [...options].sort(
            (a, b) => Number(a.value === 'none') - Number(b.value === 'none')
        );
        void (async () => {
            for (const { value } of order) {
                let result: ImageData | 'failed' = 'failed';
                try {
                    const run = await runner.run({
                        // The run may take the pixels over, so each gets its own copy.
                        readPixels: () =>
                            new ImageData(
                                new Uint8ClampedArray(source.data),
                                source.width,
                                source.height
                            ),
                        settings: resolveQuantizeApply({ ...settings, algorithm: value }).op,
                        wasm: getWasmEnabled(),
                        swatches: false,
                        signal: abort.signal,
                    });
                    if (run) result = new ImageData(run.pixels, run.width, run.height);
                } catch (error) {
                    if (!abort.signal.aborted) console.warn('Algorithm preview failed', error);
                }
                if (abort.signal.aborted) return;
                setResults((now) => ({ ...now, [value]: result }));
            }
        })();
        return () => {
            abort.abort();
            runner.dispose();
        };
    }, []);
    return (
        <>
            <div
                role="group"
                aria-label={t('controlsPanel.algorithm')}
                className="grid grid-cols-2 gap-3 sm:grid-cols-3"
            >
                {options.map(({ value, label }) => (
                    <button
                        key={value}
                        type="button"
                        aria-pressed={value === chosen}
                        aria-busy={!results[value]}
                        data-testid="compare-algorithm"
                        onClick={() => setChosen(value)}
                        className="flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border border-border p-1.5 text-left text-sm font-medium outline-none transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:ring-1 aria-pressed:ring-primary"
                    >
                        <Preview result={results[value]} />
                        <span className="px-1 pb-0.5 wrap-anywhere">{label}</span>
                    </button>
                ))}
            </div>
            <DialogFooter>
                <DialogClose asChild>
                    <Button type="button" variant="outline">
                        {t('paletteManager.cancel')}
                    </Button>
                </DialogClose>
                <DialogClose asChild>
                    <Button type="button" onClick={() => onUse(chosen)} data-testid="compare-apply">
                        <Check aria-hidden />
                        {t('controlsPanel.apply')}
                    </Button>
                </DialogClose>
            </DialogFooter>
        </>
    );
}

/** "Compare algorithms": the image reduced by each one, side by side, and Apply for the best. */
export function AlgorithmCompareDialog({ disabled, ...comparison }: Props) {
    const { t } = useTranslation('workspace');
    return (
        <Dialog>
            <DialogTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 shrink-0"
                    disabled={disabled || !comparison.image}
                    aria-label={t('controlsPanel.compareAlgorithms')}
                    title={t('controlsPanel.compareAlgorithms')}
                    data-testid="compare-algorithms"
                >
                    <GalleryThumbnails aria-hidden />
                </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[95dvh] max-w-4xl overflow-y-auto max-sm:p-4 sm:w-[95vw]">
                <DialogHeader>
                    <DialogTitle>{t('controlsPanel.compareAlgorithms')}</DialogTitle>
                    <DialogDescription>{t('controlsPanel.compareHelp')}</DialogDescription>
                </DialogHeader>
                <Comparison {...comparison} />
                <CornerClose kind="dialog" />
            </DialogContent>
        </Dialog>
    );
}
