import type { ReactNode } from 'react';

/** A short note above the filament list, with its actions at the end. */
export default function FilamentNotice({
    children,
    actions,
    testId,
}: {
    children: ReactNode;
    actions: ReactNode;
    testId: string;
}) {
    return (
        <div
            role="status"
            data-testid={testId}
            className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-2 text-xs"
        >
            <p className="min-w-40 flex-1">{children}</p>
            <div className="flex items-center gap-1.5">{actions}</div>
        </div>
    );
}
