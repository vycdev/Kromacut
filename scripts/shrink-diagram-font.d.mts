export interface DiagramFont {
    /** Every table as it is in the file, `glyf` still in WOFF2's own form. */
    tables: { tag: string; data: Buffer }[];
    /** The pieces of each glyph's outline, by glyph number. */
    outlines: { parts: Buffer[]; components: number[] }[];
    glyphsFor(text: string): Set<number>;
    has(character: string): boolean;
    shrinkTo(text: string): Buffer;
}
export function readDiagramFont(woff2: Buffer): DiagramFont;
export function diagramText(svg: string): string;
export function createDiagramFonts(
    stylesheet: string,
    readFile: (url: string) => Buffer
): (language: string, svg: string) => string;
