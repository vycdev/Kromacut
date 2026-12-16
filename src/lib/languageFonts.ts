import type { AppLanguage } from './languagePreferences.ts';

/**
 * Vendored font families each language needs (see `src/styles/language-layout.css`).
 * Languages missing here render with the always-loaded Latin fonts.
 */
export const LANGUAGE_FONT_FAMILIES: Partial<Record<AppLanguage, readonly string[]>> = {
    ja: ['Noto Sans JP', 'Noto Sans'],
    'zh-CN': ['Noto Sans SC', 'Noto Sans'],
    hi: ['Noto Sans Devanagari', 'Noto Sans'],
    bn: ['Noto Sans Bengali', 'Noto Sans'],
    uk: ['Noto Sans'],
};

/** Built stylesheet name for a language's fonts, e.g. `language-fonts-ja.css`. */
export function languageFontStylesheetName(language: string): string {
    return `language-fonts-${language}.css`;
}

/** Keep only the `@font-face` rules (with their subset comments) for the given families. */
export function selectFontFaceRules(stylesheet: string, families: readonly string[]): string {
    const rules: string[] = [];
    for (const match of stylesheet.matchAll(/(\/\*[^*]*\*\/\s*)?@font-face\s*\{[^}]+\}/g)) {
        const family = match[0].match(/font-family:\s*'([^']+)'/)?.[1];
        if (family && families.includes(family)) rules.push(match[0].trim());
    }
    return rules.length > 0 ? `${rules.join('\n')}\n` : '';
}
