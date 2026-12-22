import { useEffect, useState } from 'react';

/** Room above a heading that still counts as having reached it. */
const REACHED = 96;

/**
 * The id of the heading being read in the scrolling page around `element`. Over the last
 * screenful the line that marks the place moves down, so short closing sections get their turn.
 */
export function useCurrentSection(element: HTMLElement | null, ids: string[]): string | undefined {
    const [current, setCurrent] = useState(ids[0]);
    const key = ids.join(' ');

    useEffect(() => {
        const page = element?.closest<HTMLElement>('.privacy-page');
        if (!page) return;
        const sections = key.split(' ');
        // Where a link landed: there its own section counts, even if the page could not go further.
        let landed: { id: string; at: number } | null = null;

        const update = () => {
            if (landed && Math.abs(page.scrollTop - landed.at) < 2) {
                setCurrent(landed.id);
                return;
            }
            const left = page.scrollHeight - page.clientHeight - page.scrollTop;
            const ending = Math.max(0, 1 - left / page.clientHeight);
            const line =
                page.getBoundingClientRect().top +
                REACHED +
                (page.clientHeight - REACHED) * (page.scrollTop > 0 ? ending : 0);
            const reached = sections.filter(
                (id) =>
                    (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= line
            );
            setCurrent(reached.at(-1) ?? sections[0]);
        };
        const onHash = () => {
            const id = decodeURIComponent(window.location.hash.slice(1));
            if (sections.includes(id)) landed = { id, at: page.scrollTop };
            update();
        };

        if (page.scrollTop > 0) onHash();
        else update();
        page.addEventListener('scroll', update, { passive: true });
        window.addEventListener('resize', update);
        window.addEventListener('hashchange', onHash);
        return () => {
            page.removeEventListener('scroll', update);
            window.removeEventListener('resize', update);
            window.removeEventListener('hashchange', onHash);
        };
    }, [element, key]);

    return current;
}
