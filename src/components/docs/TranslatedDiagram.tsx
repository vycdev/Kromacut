import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { builtTranslatedDiagram, loadTranslatedDiagram } from '@/docs/assets';
import { diagramSize } from '@/lib/docs/diagramSizes';

/**
 * A diagram in the reader's language, which is built after the guide's text shows. Until then an
 * empty picture of the same size holds its place, so nothing moves when the diagram arrives.
 */
export default function TranslatedDiagram({
    file,
    language,
    alt,
    title,
    attempt,
    onRetry,
}: {
    file: string;
    language: string;
    alt: string;
    title?: string;
    /** Goes up when the reader asks to load the guide's missing diagrams again. */
    attempt: number;
    onRetry: () => void;
}) {
    const { t } = useTranslation('public');
    const [src, setSrc] = useState(() => builtTranslatedDiagram(file, language));
    const [failedAttempt, setFailedAttempt] = useState<number>();
    const failed = !src && failedAttempt === attempt;
    const [width, height] = diagramSize(file);

    useEffect(() => {
        if (src) return;
        let current = true;
        loadTranslatedDiagram(file, language).then(
            (url) => {
                if (current) setSrc(url);
            },
            (error) => {
                console.warn('A diagram could not be loaded', error);
                if (current) setFailedAttempt(attempt);
            }
        );
        return () => {
            current = false;
        };
    }, [src, file, language, attempt]);

    return (
        // The border is on the link: Firefox counts an image's own border into the reserved shape.
        <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={src && t('docs.openIllustration', { title: alt || t('docs.image') })}
            className="relative my-5 block overflow-hidden rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <img
                src={
                    src ??
                    `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${height}'/%3E`
                }
                width={width}
                height={height}
                alt={alt}
                title={src && (title || t('docs.fullSize'))}
                loading="lazy"
                className="h-auto w-full"
            />
            {failed && (
                <span
                    role="status"
                    className="absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-auto p-3 text-center text-sm"
                >
                    {t('docs.loadFailed')}
                    <button
                        type="button"
                        className="rounded-md border border-border px-4 py-2"
                        onClick={onRetry}
                    >
                        {t('docs.retry')}
                    </button>
                </span>
            )}
        </a>
    );
}
