import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, normalizePath, type Rollup } from 'vite';
import { SUPPORTED_LANGUAGES } from '../src/lib/languagePreferences.ts';
import { selectRoute } from '../src/lib/routes.ts';
import { slowTest } from './helpers/slowTest.ts';
import { skipWithoutWasm } from './helpers/wasmPackage.ts';

// The desktop installers pack everything `npm run build:desktop` leaves in dist, so this looks at
// the files that build makes: all the app can ask for, and nothing only the website shows.
const root = normalizePath(path.resolve(fileURLToPath(new URL('..', import.meta.url))));
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const list = (folder: string, extension: string) =>
    readdirSync(path.join(root, folder))
        .filter((name) => name.endsWith(extension))
        .map((name) => `${folder}/${name}`);

let bundle: ReturnType<typeof buildDesktop> | undefined;
async function buildDesktop() {
    const nodeEnv = process.env.NODE_ENV;
    const { output } = (await build({
        root,
        configFile: path.join(root, 'vite.config.ts'),
        mode: 'desktop',
        logLevel: 'error',
        build: { write: false },
    })) as Rollup.RollupOutput;
    // Vite sets it to production, and npm test runs every file in this process.
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
    const relative = (id: string) => normalizePath(id).split('?')[0].replace(`${root}/`, '');
    return {
        files: new Set(output.map((file) => file.fileName)),
        sources: new Set(
            output.flatMap((file) =>
                file.type === 'chunk' ? file.moduleIds.map(relative) : file.originalFileNames
            )
        ),
        texts: output.flatMap((file) => {
            const text = file.type === 'chunk' ? file.code : file.source;
            return typeof text === 'string' ? [{ name: file.fileName, text }] : [];
        }),
    };
}
const desktop = () => (bundle ??= buildDesktop());

test(
    'every file the desktop app can ask for is packed',
    { skip: skipWithoutWasm, ...slowTest },
    async () => {
        const { files, sources, texts } = await desktop();
        // Vite copies public/ as it is.
        const packed = (url: string) =>
            files.has(url) || existsSync(path.join(root, 'public', url));

        let links = 0;
        for (const { name, text } of texts) {
            const urls = [
                ...text.matchAll(/(?<![\w.-]|\.\.\/)(?:assets|fonts)\/[\w./@-]+\.\w+/g),
                ...(name.endsWith('.html') ? text.matchAll(/(?<=(?:href|src)="\/)[^"]+/g) : []),
            ].map(([url]) => url);
            // Chunks import each other by the hashed name beside them.
            for (const [, file] of text.matchAll(/["'`]\.\/([\w.-]+-[\w-]{8}\.(?:js|css))["'`]/g)) {
                urls.push(`assets/${file}`);
            }
            links += urls.length;
            for (const url of urls) assert.ok(packed(url), `${name} asks for the missing ${url}`);
        }
        assert.ok(links > 500, `only ${links} links found`);

        const guides = list('src/docs', '.md');
        assert.ok(guides.length > 10);
        const needed = [
            'src/App.tsx',
            'src/components/docs/DocsPage.tsx',
            'src/components/NotFoundPage.tsx',
            ...guides,
            ...list('src/assets/diagrams', '.svg'),
            ...SUPPORTED_LANGUAGES.filter(({ code }) => code !== 'en').flatMap(({ code }) => [
                ...guides.map((guide) => guide.replace('src/docs', `src/locales/${code}/docs`)),
                ...list(`src/locales/${code}`, '.json'),
            ]),
        ];
        for (const source of needed) assert.ok(sources.has(source), `missing ${source}`);

        const built = [...files].join('\n');
        for (const worker of list('src/workers', '.worker.ts')) {
            assert.match(built, new RegExp(`assets/${path.basename(worker, '.ts')}-.+\\.js`));
        }
        assert.match(built, /assets\/kromacut_wasm_bg-.+\.wasm/);
        assert.ok(packed('version.json'));
    }
);

test('files only the website shows stay out of the installers', slowTest, async () => {
    const { files, sources } = await desktop();
    assert.deepEqual(
        [...files].filter((file) => file.endsWith('.html')),
        ['index.html']
    );
    assert.deepEqual(
        [...sources].filter((source) =>
            /^assets\/|\/(LandingPage|HeroPreview|AwardsPage)\.tsx$/.test(source)
        ),
        []
    );
    // The desktop app never routes to the pages that were left out.
    for (const url of ['/', '/index.html', '/awards', '/de/awards', '/de']) {
        assert.equal(selectRoute(url, true), 'app');
    }

    // The website's static pages, with 95 MB of translated diagrams, come from a script after Vite.
    const config = JSON.parse(read('src-tauri/tauri.conf.json')).build;
    assert.equal(config.beforeBuildCommand, 'npm run build:desktop');
    assert.equal(config.frontendDist, '../dist');
    const { scripts } = JSON.parse(read('package.json'));
    assert.match(scripts['build:desktop'], /&& vite build --mode desktop$/);
    assert.match(scripts.build, /&& vite build && node .*generate-localized-pages\.mjs$/);
    for (const file of list('src-tauri', '.conf.json')) {
        if (file.endsWith('/tauri.conf.json')) continue;
        assert.equal(JSON.parse(read(file)).build, undefined, `${file} changes the build`);
    }
});
