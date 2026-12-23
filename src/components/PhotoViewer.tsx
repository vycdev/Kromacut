import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useRef, type KeyboardEvent, type RefObject, type TouchEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog';

const SWIPE_PX = 48;
const buttonClassName =
    'grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';

interface PhotoViewerProps {
    title: string;
    photos: { src: string; alt: string; caption: string; note?: string }[];
    index: number;
    /** Gets the focus back when the viewer closes. */
    opener: RefObject<HTMLElement | null>;
    onIndexChange: (index: number) => void;
    onClose: () => void;
}

/** One project's photos over the page: arrow keys, buttons or a swipe go to the next one. */
export default function PhotoViewer({
    title,
    photos,
    index,
    opener,
    onIndexChange,
    onClose,
}: PhotoViewerProps) {
    const { t } = useTranslation('public');
    const content = useRef<HTMLDivElement>(null);
    const touch = useRef<{ x: number; y: number } | null>(null);
    const photo = photos[index];
    const step = (by: number) => onIndexChange((index + by + photos.length) % photos.length);

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const by = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
        if (!by) return;
        event.preventDefault();
        step(by);
    };
    const onTouchStart = ({ touches }: TouchEvent) => {
        // Two fingers, or a finger on a zoomed page, move the picture itself.
        const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
        touch.current =
            touches.length === 1 && !zoomed
                ? { x: touches[0].clientX, y: touches[0].clientY }
                : null;
    };
    const onTouchEnd = ({ changedTouches }: TouchEvent) => {
        if (!touch.current) return;
        const x = changedTouches[0].clientX - touch.current.x;
        const y = changedTouches[0].clientY - touch.current.y;
        touch.current = null;
        if (Math.abs(x) > SWIPE_PX && Math.abs(x) > 2 * Math.abs(y)) step(x < 0 ? 1 : -1);
    };

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogPortal>
                <DialogOverlay className="bg-black/90" />
                <DialogPrimitive.Content
                    ref={content}
                    tabIndex={-1}
                    aria-describedby={undefined}
                    data-testid="photo-viewer"
                    // The arrow keys work at once, without a ring around the first button.
                    onOpenAutoFocus={(event) => {
                        event.preventDefault();
                        content.current?.focus();
                    }}
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        opener.current?.focus({ preventScroll: true });
                    }}
                    onKeyDown={onKeyDown}
                    className="fixed inset-0 z-50 flex flex-col gap-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white outline-none sm:gap-4 sm:p-5"
                >
                    <header className="flex items-center gap-2">
                        <DialogTitle className="min-w-0 flex-1 truncate">{title}</DialogTitle>
                        <a
                            href={photo.src}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t('landing.openOriginalPhoto')}
                            title={t('landing.openOriginalPhoto')}
                            className={buttonClassName}
                        >
                            <ArrowUpRight aria-hidden className="size-5" />
                        </a>
                        <DialogPrimitive.Close
                            aria-label={t('common:dialog.close')}
                            title={t('common:dialog.close')}
                            className={buttonClassName}
                        >
                            <X aria-hidden className="size-5" />
                        </DialogPrimitive.Close>
                    </header>
                    {/* On phones the arrows sit beside the caption, so the photo gets the full width. */}
                    <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[minmax(0,1fr)_auto] items-center gap-3 sm:gap-x-5">
                        <button
                            type="button"
                            onClick={() => step(-1)}
                            aria-label={t('landing.previousPhoto')}
                            aria-keyshortcuts="ArrowLeft"
                            title={t('landing.previousPhoto')}
                            className={`${buttonClassName} col-start-1 row-start-2 self-start sm:row-start-1 sm:self-center`}
                        >
                            <ChevronLeft aria-hidden className="size-5" />
                        </button>
                        <div
                            className="relative col-span-3 col-start-1 row-start-1 h-full sm:col-span-1 sm:col-start-2"
                            onClick={(event) => event.target === event.currentTarget && onClose()}
                            onTouchStart={onTouchStart}
                            onTouchEnd={onTouchEnd}
                        >
                            <img
                                key={photo.src}
                                src={photo.src}
                                alt={photo.alt}
                                className="absolute inset-0 m-auto max-h-full max-w-full rounded-lg"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={() => step(1)}
                            aria-label={t('landing.nextPhoto')}
                            aria-keyshortcuts="ArrowRight"
                            title={t('landing.nextPhoto')}
                            className={`${buttonClassName} col-start-3 row-start-2 self-start sm:row-start-1 sm:self-center`}
                        >
                            <ChevronRight aria-hidden className="size-5" />
                        </button>
                        {/* A fixed height, so the photo and the arrows stay put between captions. */}
                        <div
                            aria-live="polite"
                            className="col-start-2 row-start-2 mx-auto h-28 max-w-2xl overflow-y-auto text-center text-sm leading-6 max-sm:pt-2.5 sm:h-20"
                        >
                            <p className="font-semibold">
                                {photo.caption}
                                <span className="ml-2 font-normal tabular-nums text-white/70">
                                    {index + 1} / {photos.length}
                                </span>
                            </p>
                            {photo.note && <p className="text-white/70">{photo.note}</p>}
                        </div>
                    </div>
                </DialogPrimitive.Content>
            </DialogPortal>
        </Dialog>
    );
}
