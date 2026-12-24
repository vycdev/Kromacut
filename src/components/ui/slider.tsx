import * as React from 'react';
import { flushSync } from 'react-dom';
import * as SliderPrimitive from '@radix-ui/react-slider';

import { useComposedRefs } from '@/components/ui/compose-refs';
import { useScrollableTouch } from '@/hooks/useScrollableTouch';
import { cn } from '@/lib/utils';

const Slider = React.forwardRef<
    React.ElementRef<typeof SliderPrimitive.Root>,
    React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> & {
        /** For controlled sliders with a neutral value at the midpoint. */
        centered?: boolean;
        /** Paints the whole track, for a centered slider whose values stand for colors. */
        trackColors?: string[];
    }
>(
    (
        {
            className,
            centered,
            trackColors,
            'aria-label': ariaLabel,
            'aria-labelledby': ariaLabelledBy,
            ...props
        },
        ref
    ) => {
        const [slider, setSlider] = React.useState<HTMLElement | null>(null);
        useScrollableTouch(slider);
        const refs = useComposedRefs(ref, setSlider);
        const { min = 0, max = 100, value, onValueChange, onValueCommit } = props;
        const position = (((value?.[0] ?? min) - min) / (max - min)) * 100;
        return (
            <SliderPrimitive.Root
                ref={refs}
                className={cn(
                    'relative flex w-full touch-pan-y select-none items-center',
                    className
                )}
                {...props}
                // The slider commits the value it last rendered, so a quick slide must not end
                // before its value has.
                onValueChange={
                    onValueCommit ? (next) => flushSync(() => onValueChange?.(next)) : onValueChange
                }
            >
                <SliderPrimitive.Track
                    className={cn(
                        'relative h-1.5 w-full grow overflow-hidden rounded-full',
                        centered ? 'bg-border' : 'bg-primary/20'
                    )}
                    style={
                        trackColors && {
                            backgroundImage: `linear-gradient(to right, ${trackColors.join(', ')})`,
                        }
                    }
                >
                    {centered ? (
                        <>
                            {!trackColors && (
                                <span
                                    className="absolute h-full bg-primary"
                                    style={{
                                        left: Math.min(position, 50) + '%',
                                        width: Math.abs(position - 50) + '%',
                                    }}
                                />
                            )}
                            <span className="absolute inset-y-0 left-1/2 w-px bg-muted-foreground" />
                        </>
                    ) : (
                        <SliderPrimitive.Range className="absolute h-full bg-primary" />
                    )}
                </SliderPrimitive.Track>
                {/* The thumb has the slider role, so it carries the accessible name. */}
                <SliderPrimitive.Thumb
                    aria-label={ariaLabel}
                    aria-labelledby={ariaLabelledBy}
                    className={cn(
                        'block h-4 w-4 rounded-full border border-primary/50 bg-background shadow transition-colors hover:bg-background hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
                        centered && 'border-primary'
                    )}
                />
            </SliderPrimitive.Root>
        );
    }
);
Slider.displayName = SliderPrimitive.Root.displayName;

export { Slider };
