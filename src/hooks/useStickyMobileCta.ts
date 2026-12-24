import { useEffect, useRef, useState, type RefObject } from 'react';

type ActionRef = RefObject<HTMLAnchorElement | null>;

/**
 * Show a mobile shortcut once the header action scrolls above the page, but never beside another
 * action on screen that does the same.
 */
export function useStickyMobileCta(
    scrollRootRef: RefObject<HTMLElement | null>,
    headerActionRef: ActionRef,
    ...otherActionRefs: ActionRef[]
): boolean {
    const [visible, setVisible] = useState(false);
    // The caller passes the same refs on every render.
    const others = useRef(otherActionRefs);

    useEffect(() => {
        const root = scrollRootRef.current;
        const header = headerActionRef.current;
        if (!root || !header) return;
        const otherActions = others.current.flatMap((ref) => ref.current ?? []);

        const mobile = window.matchMedia('(max-width: 767px)');
        const update = () => {
            const page = root.getBoundingClientRect();
            const headerPassed = header.getBoundingClientRect().bottom <= page.top;
            const anotherShown = otherActions.some((action) => {
                const box = action.getBoundingClientRect();
                return box.bottom > page.top && box.top < page.bottom;
            });
            setVisible(mobile.matches && headerPassed && !anotherShown);
        };
        const observer =
            typeof IntersectionObserver === 'undefined'
                ? undefined
                : new IntersectionObserver(update, { root, threshold: 0 });

        if (observer) [header, ...otherActions].forEach((action) => observer.observe(action));
        else root.addEventListener('scroll', update, { passive: true });
        mobile.addEventListener('change', update);
        window.addEventListener('resize', update);
        update();

        return () => {
            observer?.disconnect();
            if (!observer) root.removeEventListener('scroll', update);
            mobile.removeEventListener('change', update);
            window.removeEventListener('resize', update);
        };
    }, [scrollRootRef, headerActionRef]);

    return visible;
}
