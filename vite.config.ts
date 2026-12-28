import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { SUPPORTED_LANGUAGES } from './src/lib/languagePreferences';
import { LANGUAGE_FONT_FAMILIES, selectFontFaceRules } from './src/lib/languageFonts';
import { OFFLINE_COPY_ENABLED } from './src/lib/offlineCopyEnabled';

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
 * Write `src/serviceWorker.js` to /sw.js with the files of this build that the app needs. Files of
 * one language are listed apart, and translated guides and diagram templates are left out: the
 * worker keeps those once they are used. See docs/SERVICE_WORKER.md.
 */
function offlineCopyWorker(): Plugin {
    return {
        name: 'offline-copy-worker',
        apply: 'build',
        enforce: 'post',
        generateBundle(_, bundle) {
            const first: string[] = [];
            const files = readdirSync(new URL('./public/fonts', import.meta.url))
                .filter((name) => name.endsWith('-latin.woff2'))
                .map((name) => `/fonts/${name}`);
            const languages: Record<string, string[]> = {};
            let entry = '';
            for (const [name, output] of Object.entries(bundle)) {
                // The logo is also the sample image of the start screen.
                if (!/\.(js|css|wasm)$|\/logo-[^/]+\.png$/.test(name)) continue;
                const url = `/${name}`;
                const module = (output.type === 'chunk' && output.facadeModuleId) || '';
                const language =
                    module.match(/\/locales\/([^/]+)\/[^/]+\.json$/)?.[1] ??
                    name.match(/\/language-fonts-([a-z]{2}(?:-[A-Z]{2})?)-[^/]+\.css$/)?.[1];
                if (language) (languages[language] ??= []).push(url);
                else if (/\?raw$|\.md\b/.test(module)) continue;
                else if (output.type === 'chunk' && output.isEntry) entry = url;
                else if (/\/(App|index)-[^/]+$/.test(name)) first.push(url);
                else files.push(url);
            }
            if (!entry) this.error('The build has no entry for the service worker');
            const release = { entry, files: [entry, ...first.sort(), ...files.sort()], languages };
            const id = createHash('sha256').update(JSON.stringify(release)).digest('hex');
            const source = readFileSync(
                new URL('./src/serviceWorker.js', import.meta.url),
                'utf8'
            ).replace('__RELEASE__', () =>
                OFFLINE_COPY_ENABLED ? JSON.stringify({ id: id.slice(0, 12), ...release }) : 'null'
            );
            this.emitFile({ type: 'asset', fileName: 'sw.js', source });
        },
    };
}

// https://vite.dev/config/
export default defineConfig({
    base: '/',
    plugins: [
        languageFontStylesheets(),
        react(),
        tailwindcss(),
        localizedManifests(),
        offlineCopyWorker(),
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
