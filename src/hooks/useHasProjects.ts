import { useEffect, useState } from 'react';
import { browserProjects } from '../lib/browserShelf';
import type { ProjectFolder } from '../lib/projectFolder';

/**
 * Whether the Projects page (#329) has something to show, for the start screen: a projects folder,
 * or copies the browser kept. Checked while `active`.
 */
export function useHasProjects(folder: ProjectFolder | null, active: boolean): boolean {
    const [hasCopies, setHasCopies] = useState(false);
    useEffect(() => {
        if (!active || folder) return;
        let current = true;
        browserProjects.shelf.list().then(
            (entries) => current && setHasCopies(entries.length > 0),
            // Without storage there are no copies.
            () => undefined
        );
        return () => {
            current = false;
        };
    }, [folder, active]);
    return !!folder || hasCopies;
}
