import { useEffect, useRef, useState } from 'react';
import {
    Brush,
    Check,
    Crop,
    Droplets,
    Eraser,
    FlipHorizontal2,
    FlipVertical2,
    FolderOpen,
    Highlighter,
    History,
    Image as ImageIcon,
    Merge,
    PaintBucket,
    Palette,
    Pencil,
    RotateCcwSquare,
    RotateCwSquare,
    Scaling,
    SlidersHorizontal,
    SquareRoundCorner,
    SquareSquare,
    SwatchBook,
    Type,
    WandSparkles,
    type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { HistoryRow, HistoryStepKind } from '../lib/historyTimeline';

const ICONS: Record<HistoryStepKind, LucideIcon> = {
    opened: FolderOpen,
    openedImage: FolderOpen,
    sample: FolderOpen,
    start: ImageIcon,
    quantize: Palette,
    quantizePalette: Palette,
    resize: Scaling,
    crop: Crop,
    rotateLeft: RotateCcwSquare,
    rotateRight: RotateCwSquare,
    flipHorizontal: FlipHorizontal2,
    flipVertical: FlipVertical2,
    adjust: SlidersHorizontal,
    threshold: SlidersHorizontal,
    dedither: Droplets,
    narrowMerge: Merge,
    remapColor: SwatchBook,
    mergeColors: Merge,
    replaceColors: SwatchBook,
    cleanEdges: WandSparkles,
    mergeSmallColors: Merge,
    border: SquareSquare,
    roundEdges: SquareRoundCorner,
    brush: Brush,
    eraser: Eraser,
    fill: PaintBucket,
    text: Type,
    mark: Highlighter,
    touchUp: Pencil,
    edit: Pencil,
};

interface Props {
    /** Oldest first; read when the list opens. */
    rows: () => HistoryRow[];
    /** There is a step to go to. */
    enabled: boolean;
    /** Another edit is running. */
    disabled: boolean;
    /** Goes this many steps: negative undoes, positive redoes. */
    onJump: (offset: number) => void;
    className?: string;
}

/** Every 2D step by name, oldest first; choosing one goes back or forward to it. */
export function HistoryMenu({ rows, enabled, disabled, onJump, className }: Props) {
    const { t } = useTranslation('workspace');
    const [open, setOpen] = useState(false);
    const shown = open ? rows() : [];
    const currentSrc = shown.find((row) => row.offset === 0)?.src;
    const currentRef = useRef<HTMLButtonElement>(null);
    // Long histories open at the current step, and follow it.
    useEffect(() => {
        if (open) currentRef.current?.scrollIntoView({ block: 'nearest' });
    }, [open, currentSrc]);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    size="icon"
                    title={t('history.title')}
                    aria-label={t('history.title')}
                    disabled={disabled || !enabled}
                    data-testid="history-menu"
                    className={cn(className, 'data-[state=open]:bg-accent')}
                >
                    <History className="w-4 h-4" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                sideOffset={8}
                collisionPadding={8}
                aria-label={t('history.title')}
                className="flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-72 flex-col p-1.5"
            >
                <p className="px-2.5 pb-1.5 pt-1 text-sm font-semibold">{t('history.title')}</p>
                <ol className="min-h-0 overflow-y-auto">
                    {shown.map((row) => {
                        const current = row.offset === 0;
                        const Icon = current ? Check : ICONS[row.kind];
                        return (
                            <li key={row.src}>
                                <button
                                    type="button"
                                    aria-current={current ? 'step' : undefined}
                                    disabled={disabled}
                                    ref={current ? currentRef : undefined}
                                    onClick={() => {
                                        if (!current) onJump(row.offset);
                                    }}
                                    className={cn(
                                        'flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none',
                                        current && 'cursor-default bg-accent font-medium',
                                        row.offset > 0 && 'text-muted-foreground'
                                    )}
                                >
                                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                                    <span className="min-w-0 flex-1 truncate">
                                        {t(`history.step.${row.kind}`, row.values)}
                                    </span>
                                    {current && (
                                        <span className="shrink-0 text-xs font-normal text-muted-foreground">
                                            {t('history.now')}
                                        </span>
                                    )}
                                </button>
                            </li>
                        );
                    })}
                </ol>
            </PopoverContent>
        </Popover>
    );
}
