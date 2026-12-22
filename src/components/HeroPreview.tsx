import { useEffect, useRef, useState } from 'react';
import still from '../assets/workflow/fuji-hero.webp';
import buildUp from '../assets/workflow/fuji-hero.mp4';

/** Data saver, where the browser reports it. */
const savesData = () =>
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData ===
    true;

/**
 * The app's 3D preview. After the page has loaded and once it is on screen, the print builds up
 * layer by layer one time, then the still picture stays. Reduced motion and data saver keep the
 * still, and never fetch the video.
 */
export default function HeroPreview({ alt }: { alt: string }) {
    const host = useRef<HTMLDivElement>(null);
    const [phase, setPhase] = useState<'still' | 'loading' | 'playing'>('still');

    useEffect(() => {
        const element = host.current;
        if (
            !element ||
            savesData() ||
            typeof IntersectionObserver === 'undefined' ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        )
            return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry?.isIntersecting) return;
                observer.disconnect();
                setPhase('loading');
            },
            { threshold: 0.6 }
        );
        // The still picture and the rest of the page load first.
        const watch = () => observer.observe(element);
        if (document.readyState === 'complete') watch();
        else window.addEventListener('load', watch, { once: true });
        return () => {
            window.removeEventListener('load', watch);
            observer.disconnect();
        };
    }, []);

    return (
        <div ref={host} className="relative h-full w-full">
            <img
                src={still}
                alt={alt}
                width={1240}
                height={1016}
                className="h-full w-full object-cover"
                fetchPriority="high"
            />
            {phase !== 'still' && (
                <video
                    data-testid="hero-build-up"
                    src={buildUp}
                    muted
                    playsInline
                    autoPlay
                    aria-hidden="true"
                    tabIndex={-1}
                    className={`absolute inset-0 h-full w-full object-cover ${phase === 'playing' ? '' : 'opacity-0'}`}
                    onPlaying={() => setPhase('playing')}
                    onEnded={() => setPhase('still')}
                    onError={() => setPhase('still')}
                />
            )}
        </div>
    );
}
