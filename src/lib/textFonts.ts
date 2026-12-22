/**
 * The fonts of the Text tool. Apart from the device's own sans serif, they ship with Kromacut
 * (`src/styles/fonts.css`), so they are there on every platform. The placed text is saved as
 * pixels; its font is only kept to say what it was.
 */
export const TEXT_FONTS = {
    sans: 'sans-serif',
    serif: "'Source Serif 4', serif",
    mono: "'Source Code Pro', monospace",
    oxanium: 'Oxanium, sans-serif',
} as const;

export type TextFont = keyof typeof TEXT_FONTS;

export interface TextStyle {
    font: TextFont;
    bold: boolean;
}

export const DEFAULT_TEXT_STYLE: TextStyle = { font: 'sans', bold: true };

export const isTextFont = (value: unknown): value is TextFont =>
    typeof value === 'string' && Object.hasOwn(TEXT_FONTS, value);

/** CSS `font` value for a canvas. */
export const canvasFont = ({ font, bold }: TextStyle, size: number): string =>
    `${bold ? 700 : 400} ${size}px ${TEXT_FONTS[font]}`;
