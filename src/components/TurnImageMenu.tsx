import { FlipHorizontal2, FlipVertical2, RotateCcwSquare, RotateCwSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { IMAGE_TURNS } from '../lib/turnImage';
import type { ImageTurn } from '../lib/turnImage';

const ICONS = {
    rotateLeft: RotateCcwSquare,
    rotateRight: RotateCwSquare,
    flipHorizontal: FlipHorizontal2,
    flipVertical: FlipVertical2,
};

interface Props {
    disabled: boolean;
    onTurn: (turn: ImageTurn) => void;
    className?: string;
    itemClassName?: string;
}

/** Rotate and flip, in a menu that stays open: two clicks on Rotate make a half turn. */
export function TurnImageMenu({ disabled, onTurn, className, itemClassName }: Props) {
    const { t } = useTranslation('workspace');
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button
                    size="icon"
                    title={t('previewActions.rotateFlip')}
                    aria-label={t('previewActions.rotateFlip')}
                    disabled={disabled}
                    data-testid="turn-image-menu"
                    className={cn(className, 'data-[state=open]:bg-accent')}
                >
                    <RotateCwSquare className="w-4 h-4" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                sideOffset={8}
                collisionPadding={8}
                aria-label={t('previewActions.rotateFlip')}
                className="flex w-auto min-w-44 flex-col p-1"
                // The More menu around it closes on a click inside.
                onClick={(event) => event.stopPropagation()}
            >
                {IMAGE_TURNS.map((turn, index) => {
                    const Icon = ICONS[turn];
                    return (
                        <Button
                            key={turn}
                            variant="ghost"
                            disabled={disabled}
                            onClick={() => onTurn(turn)}
                            data-testid={`turn-image-${turn}`}
                            className={cn(
                                itemClassName,
                                'bg-transparent',
                                index === 2 &&
                                    'relative mt-2 before:absolute before:inset-x-0 before:-top-1 before:h-px before:bg-border'
                            )}
                        >
                            <Icon className="w-4 h-4 text-muted-foreground" />
                            {t(`previewActions.${turn}`)}
                        </Button>
                    );
                })}
            </PopoverContent>
        </Popover>
    );
}
