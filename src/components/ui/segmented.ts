import { cn } from '@/lib/utils';

/**
 * Toggle groups (Most used / Hue, Border position, Theme…) share the neutral look of the 2D / 3D
 * switch and the tab lists: a muted track, the pressed option raised on the page background.
 * Blue stays for actions and the active canvas tool.
 */
export const SEGMENT_GROUP = 'rounded-md bg-muted p-1';

/** Classes for one option of a toggle group, on a plain button or a ghost `Button`. */
export function segmentClass(active: boolean, className?: string) {
    return cn(
        'rounded-sm font-medium shadow-none transition-all',
        active
            ? 'bg-background text-foreground shadow hover:bg-background hover:text-foreground'
            : 'bg-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground',
        className
    );
}
