import logoImage from '@/assets/logo.png';
import tdTestImage from '@/assets/tdTest.png';
import hdWedgesPhoto from '@/assets/hd-wedges-eight-colors-2026-09-13.jpg';
import workflowLoad from '@/assets/workflow/fuji-photo.webp';
import workflowReduce from '@/assets/workflow/fuji-reduced.webp';
import workflowClean from '@/assets/workflow/fuji-clean.webp';
import workflowPreview from '@/assets/workflow/fuji-layers.webp';
import workflowExport from '@/assets/workflow/fuji-printed.webp';
import { i18n } from '@/lib/i18n';
import { localizeDiagramSvg } from '@/lib/docs/diagramLocalization';
import { selectDiagramFontFaces } from '@/lib/docs/diagramFonts';

// Keep diagrams as files, including small SVGs, so the static documentation and
// the app can both link to the same built assets.
const diagrams = import.meta.glob('../assets/diagrams/*.svg', {
    eager: true,
    query: '?url&no-inline',
    import: 'default',
});
// Templates and the font stylesheet are only needed to translate a diagram, so English readers and
// the workspace never download them for one. They are fetched rather than imported: browsers
// remember a failed import, so it could not be tried again.
async function fetchText(url: string): Promise<string> {
    // The development server only sends a stylesheet as CSS when asked for CSS.
    const response = await fetch(url, { headers: { Accept: 'text/css,*/*' } });
    if (!response.ok) throw new Error(`Unable to load ${url}`);
    return response.text();
}
let fontStylesheet: Promise<string> | undefined;

function loadFontStylesheet(): Promise<string> {
    fontStylesheet ??= fetchText(
        new URL('../styles/language-fonts.css', import.meta.url).href
    ).catch((error) => {
        fontStylesheet = undefined;
        throw error;
    });
    return fontStylesheet;
}
const localizedAssets = new Map<string, string>();
const pendingAssets = new Map<string, Promise<string>>();
const fontData = new Map<string, Promise<string>>();

function loadFontData(url: string): Promise<string> {
    const cached = fontData.get(url);
    if (cached) return cached;
    const result = fetch(url)
        .then(async (response) => {
            if (!response.ok) throw new Error(`Unable to load bundled font: ${url}`);
            const bytes = new Uint8Array(await response.arrayBuffer());
            let binary = '';
            for (let index = 0; index < bytes.length; index += 8192)
                binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
            return `data:font/woff2;base64,${btoa(binary)}`;
        })
        .catch((error) => {
            fontData.delete(url);
            throw error;
        });
    fontData.set(url, result);
    return result;
}

async function buildTranslatedDiagram(file: string, language: string): Promise<string> {
    const name = file.replace(/\.svg$/, '');
    const messages = i18n.getResource(language, 'diagrams', name) as
        | Record<string, string>
        | undefined;
    if (!messages) throw new Error(`Missing localized diagram: ${language}/${file}`);
    const [template, stylesheet] = await Promise.all([
        fetchText(DOC_ASSETS[file]),
        loadFontStylesheet(),
    ]);
    const faces = selectDiagramFontFaces(stylesheet, language, Object.values(messages).join(' '));
    const fontCss = (
        await Promise.all(
            faces.map(async (face) => face.css.replace(face.url, await loadFontData(face.url)))
        )
    ).join('\n');
    const svg = localizeDiagramSvg(template, messages, language, fontCss, name);
    // Blob links also support opening the illustration at full size; browsers
    // deliberately block top-level navigation to data: URLs. This bounded
    // cache lives with the tab; its URLs are released when the tab closes.
    return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
}

/** The translated diagram, if it was built before. */
export function builtTranslatedDiagram(file: string, language: string): string | undefined {
    return localizedAssets.get(`${language}/${file}`);
}

export function loadTranslatedDiagram(file: string, language: string): Promise<string> {
    const key = `${language}/${file}`;
    const built = localizedAssets.get(key);
    if (built) return Promise.resolve(built);
    const existing = pendingAssets.get(key);
    if (existing) return existing;
    const pending = buildTranslatedDiagram(file, language)
        .then((url) => {
            localizedAssets.set(key, url);
            return url;
        })
        .finally(() => pendingAssets.delete(key));
    pendingAssets.set(key, pending);
    return pending;
}

/** Starts on a guide's diagrams while its text downloads, so they are ready sooner. */
export function preloadTranslatedDiagrams(content: string, language: string): void {
    for (const path of Object.keys(diagrams)) {
        const file = path.split('/').pop()!;
        // The guide asks again for a diagram that failed, and says so if that fails too.
        if (content.includes(file)) loadTranslatedDiagram(file, language).catch(() => {});
    }
}

const DOC_ASSETS: Record<string, string> = {
    'kromacut-logo.png': logoImage,
    'td-test.png': tdTestImage,
    'hd-wedges-eight-colors-2026-09-13.jpg': hdWedgesPhoto,
    'workflow-load.webp': workflowLoad,
    'workflow-reduce.webp': workflowReduce,
    'workflow-clean.webp': workflowClean,
    'workflow-preview.webp': workflowPreview,
    'workflow-export.webp': workflowExport,
    ...Object.fromEntries(
        Object.entries(diagrams).map(([path, url]) => [path.split('/').pop()!, String(url)])
    ),
};

/** The diagram file `src` names, when readers of `language` need a translated copy of it. */
export function translatedDiagramFile(src: string, language: string): string | undefined {
    if (language === 'en') return undefined;
    const file = Object.keys(DOC_ASSETS).find((key) => src.includes(key));
    return file && `../assets/diagrams/${file}` in diagrams ? file : undefined;
}

export function resolveDocAsset(src: string): string | undefined {
    const explicitMatch = Object.keys(DOC_ASSETS).find((key) => src.includes(key));
    if (explicitMatch) {
        const language = i18n.resolvedLanguage ?? 'en';
        // Never fall back to the English file in a translated guide.
        const diagram = translatedDiagramFile(explicitMatch, language);
        return diagram ? builtTranslatedDiagram(diagram, language) : DOC_ASSETS[explicitMatch];
    }

    const clean = src
        .trim()
        .replace(/^\.?\//, '')
        .split(/\s+/)[0]
        .replace(/^["']|["']$/g, '');
    return DOC_ASSETS[clean];
}
