import type { ReactNode } from 'react';

/** A filament's name, given as children, with its hex code small beside it. */
export function NamedColor({ hex, children }: { hex: string; children?: ReactNode }) {
    return (
        <>
            <span className="font-semibold text-foreground">{children}</span>{' '}
            <span className="whitespace-nowrap font-mono text-[0.85em] font-normal text-muted-foreground">
                {hex.toLowerCase()}
            </span>
        </>
    );
}
