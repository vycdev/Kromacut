import * as React from 'react';
import { NumberInput } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** A number field with its unit (mm, px) shown inside, at the right edge. */
export function UnitInput({
    unit,
    className,
    wrapperClassName,
    ...props
}: React.ComponentProps<typeof NumberInput> & { unit: string; wrapperClassName?: string }) {
    const unitId = React.useId();
    return (
        <span className={cn('relative block', wrapperClassName)}>
            <NumberInput {...props} aria-describedby={unitId} className={cn(className, 'pr-9')} />
            <span
                id={unitId}
                className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground"
            >
                {unit}
            </span>
        </span>
    );
}
