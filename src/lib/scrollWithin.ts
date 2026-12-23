/**
 * The nearest ancestor of `element` that scrolls vertically, if any. An ancestor with only
 * `overflow-x: auto` or `hidden` also counts, because its `overflow-y` then computes to `auto`.
 */
function nearestScrollContainer(element: Element): HTMLElement | null {
    for (let node = element.parentElement; node; node = node.parentElement) {
        const overflowY = getComputedStyle(node).overflowY;
        if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return node;
    }
    return null;
}

/**
 * Scrolls `target` to the top of its nearest scroll container, honoring the target's
 * `scroll-margin-top` and the container's `scroll-padding-top`.
 *
 * Unlike `scrollIntoView`, this moves only that one container. `scrollIntoView` also scrolls
 * every other ancestor, `overflow: hidden` ones and the page included, whenever the container
 * alone cannot bring the target to the top, which shifts the whole app layout. `space` is kept free
 * above a target that has no margin of its own.
 */
export function scrollToTopWithin(
    target: Element,
    behavior: ScrollBehavior = 'auto',
    space = 0
): void {
    const container = nearestScrollContainer(target);
    if (!container) return;
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || space;
    const padding = parseFloat(getComputedStyle(container).scrollPaddingTop) || 0;
    const offset =
        target.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        container.clientTop;
    container.scrollTo({
        top: Math.max(0, container.scrollTop + offset - margin - padding),
        behavior,
    });
}
