import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { readFileSync } from 'node:fs';
import { SUPPORTED_LANGUAGES } from './src/lib/languagePreferences';
import { LANGUAGE_FONT_FAMILIES, selectFontFaceRules } from './src/lib/languageFonts';

const packageJson = JSON.parse(
    readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { version: string };

/** Keep browser installation text local too, without changing the installed app identity. */
function localizedManifests(): Plugin {
    const languages = SUPPORTED_LANGUAGES.filter(({ code }) => code !== 'en');
    const render = (language: string) => {
        const base = JSON.parse(
            readFileSync(new URL('./public/site.webmanifest', import.meta.url), 'utf8')
        );
        const messages = JSON.parse(
            readFileSync(new URL(`./src/locales/${language}/public.json`, import.meta.url), 'utf8')
        );
        return JSON.stringify({
            ...base,
            lang: language,
            description: messages.seo.appDescription,
        });
    };
    return {
        name: 'localized-web-app-manifests',
        configureServer(server) {
            server.middlewares.use((request, response, next) => {
                const pathname = request.url?.split(/[?#]/)[0];
                const match = languages.find(
                    ({ code }) => pathname === `/${code}/site.webmanifest`
                );
                if (!match) return next();
                response.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
                response.end(render(match.code));
            });
        },
        generateBundle() {
            for (const { code } of languages) {
                this.emitFile({
                    type: 'asset',
                    fileName: `${code}/site.webmanifest`,
                    source: render(code),
                });
            }
        },
    };
}

/**
 * Serve `src/styles/language-fonts-<language>.css` as the slice of the vendored
 * `language-fonts.css` that language needs, so English never ships the CJK/Indic faces.
 */
function languageFontStylesheets(): Plugin {
    const stylesDir = path.resolve(__dirname, 'src/styles');
    const source = path.join(stylesDir, 'language-fonts.css');
    const pattern = /[\\/]language-fonts-([A-Za-z-]+)\.css$/;
    const familiesFor = (id: string) => {
        const language = id.match(pattern)?.[1];
        return language
            ? LANGUAGE_FONT_FAMILIES[language as keyof typeof LANGUAGE_FONT_FAMILIES]
            : undefined;
    };
    return {
        name: 'language-font-stylesheets',
        enforce: 'pre',
        resolveId(id, importer) {
            const file = importer ? path.resolve(path.dirname(importer), id) : id;
            if (path.dirname(file) === stylesDir && familiesFor(file)) return file;
            return undefined;
        },
        load(id) {
            const families = familiesFor(id);
            if (path.dirname(id) !== stylesDir || !families) return undefined;
            this.addWatchFile(source);
            return selectFontFaceRules(readFileSync(source, 'utf8'), families);
        },
    };
}

/**
 * `vite build --mode desktop` leaves out the two website pages that carry the photos of finished
 * prints: the desktop app shows only the workspace and the guides (selectRoute in
 * src/lib/routes.ts). Only the imports in main.tsx are replaced, and Vite packs whatever the rest
 * of the code still imports, so nothing the app itself uses can go missing.
 */
function desktopWithoutWebsitePages(): Plugin {
    const entry = /[\\/]src[\\/]main\.tsx$/;
    const pages = ['./components/LandingPage.tsx', './components/AwardsPage.tsx'];
    const emptyPage = '\0website-page';
    return {
        name: 'desktop-without-website-pages',
        enforce: 'pre',
        apply: (_, { command, mode }) => command === 'build' && mode === 'desktop',
        resolveId(id, importer) {
            return importer && entry.test(importer) && pages.includes(id) ? emptyPage : undefined;
        },
        load(id) {
            return id === emptyPage ? 'export default () => null;' : undefined;
        },
    };
}

// https://vite.dev/config/
export default defineConfig({
    base: '/',
    plugins: [
        desktopWithoutWebsitePages(),
        languageFontStylesheets(),
        react(),
        tailwindcss(),
        localizedManifests(),
    ],
    define: {
        __APP_VERSION__: JSON.stringify(packageJson.version),
    },
    server: {
        watch: {
            // Tauri watches native sources itself. Cargo outputs can be locked while linking.
            ignored: ['**/src-tauri/**', '**/wasm/target/**'],
        },
    },
    resolve: {
        alias: {
            '@': path.resolve(__dirname, './src'),
        },
    },
    optimizeDeps: {
        // Start from the app, not generated HTML in native build output or test reports.
        entries: ['index.html'],
        include: ['three'],
        // Treat three example controls as source to avoid stale optimized deps
        exclude: [
            'three/examples/jsm/controls/OrbitControls',
            'three/examples/jsm/controls/OrbitControls.js',
        ],
    },
});
