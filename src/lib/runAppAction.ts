import type { AppAction } from './appActions';
import { scrollToTopWithin } from './scrollWithin';

/** 3D controls mount after the first switch to 3D, which takes a moment on slow devices. */
const FIND_MS = 5000;
/** A little longer than a card's opening animation. */
const OPEN_ANIMATION_MS = 250;
/** Keeps a control's label in view, below the sidebar's sticky build button. */
const SPACE_ABOVE = 128;

const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const isShown = (element: HTMLElement) => element.getClientRects().length > 0;

/** Focus comes first: a tab opens on focus, and a menu returns focus to its button. */
function press(element: HTMLElement) {
    element.focus({ preventScroll: true });
    // Pressing a tool or view that is already on would turn it off.
    const isOn = ['aria-pressed', 'aria-selected'].some(
        (name) => element.getAttribute(name) === 'true'
    );
    if (!isOn) element.click();
}

/**
 * Does what a click on the action's own control does, once the workspace shows it: opens the card
 * around it, then presses it or, for a setting, scrolls to it and focuses it. `isCurrent` turns
 * false when another action or a click takes over.
 */
export async function runAppAction(
    action: AppAction,
    translate: (key: string) => string,
    isCurrent: () => boolean
): Promise<void> {
    if (!action.target && !action.card) return;
    const find = (selector: string, text?: string) => {
        const filled = selector.replace(/\{([^}]+)\}/g, (_, key) => CSS.escape(translate(key)));
        const name = text && translate(text);
        return Array.from(document.querySelectorAll<HTMLElement>(filled)).find(
            (element) =>
                (action.hidden || isShown(element)) &&
                (!name || !!element.textContent?.trim().startsWith(name))
        );
    };
    const cardSelector = action.card && `[data-card="${action.card}"]`;
    const steps = [...(action.via ?? [])];
    const until = performance.now() + FIND_MS;

    while (isCurrent() && performance.now() < until) {
        const card = cardSelector ? find(cardSelector) : undefined;
        const toggle = card?.querySelector<HTMLElement>('button[data-state][aria-expanded]');
        if (toggle?.getAttribute('aria-expanded') === 'false') {
            toggle.click();
            // Opening animates, so the card has no room to scroll to yet.
            await pause(OPEN_ANIMATION_MS);
            continue;
        }
        const target = action.target ? find(action.target, action.text) : undefined;
        // A setting can be missing, for example without filaments: its card says why.
        const place = target ?? toggle;
        if (place && (target || action.show || !action.target)) {
            if (target && !action.show) return press(target);
            scrollToTopWithin(target ?? card!, 'smooth', SPACE_ABOVE);
            place.focus({ preventScroll: true });
            return;
        }
        // On phones Results cover the settings.
        const step = steps.find((selector) => find(selector));
        if (step) {
            steps.splice(steps.indexOf(step), 1);
            press(find(step)!);
        } else if (cardSelector && !card) {
            const model = find('[data-testid="preview-view-model"]');
            const sidebar = document.querySelector<HTMLElement>(
                '[data-testid="workspace-sidebar"]'
            );
            if (model && sidebar && !isShown(sidebar)) press(model);
        }
        await pause(50);
    }
}
