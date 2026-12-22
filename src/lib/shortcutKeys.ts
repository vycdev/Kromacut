import { translate } from './i18n.ts';
import { isApplePlatform } from './utils.ts';

/** The key of Ctrl shortcuts, written for `aria-keyshortcuts`: Command on Apple platforms. */
export const ariaCommandKey = () => (isApplePlatform() ? 'Meta' : 'Control');

/** Redo, as the shortcuts list shows it. */
export const ariaRedoKeys = () => (isApplePlatform() ? 'Meta+Shift+Z' : 'Control+Y');

/** The keys an element answers to, as its keyboard shows them: "Meta+Shift+Z" is ⇧ ⌘ Z. */
export function shortcutKeys(element: Element): string[] {
    const shortcut = element.getAttribute('aria-keyshortcuts');
    if (!shortcut) return [];
    const apple = isApplePlatform();
    const keys = shortcut.split('+');
    const symbols: Record<string, string> = {
        // The + key's name in `aria-keyshortcuts`, where + itself joins keys.
        Plus: '+',
        ArrowLeft: '←',
        ArrowRight: '→',
        ...(apple ? { Meta: '⌘', Shift: '⇧' } : { Control: 'Ctrl' }),
    };
    if (keys.includes('Space')) symbols.Space = translate('workspace:shortcuts.space');
    // Apple writes Shift before Command.
    if (apple) keys.sort((a, b) => Number(b === 'Shift') - Number(a === 'Shift'));
    return keys.map((key) => symbols[key] ?? key);
}
