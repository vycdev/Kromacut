import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { STORAGE_KEYS, storedProfilesText } from './helpers/appStorage';

test.describe('landing page smoke @smoke', () => {
    test('all showcase cards share headers, captions, image sizing and full-size links across screen sizes', async ({
        page,
    }, testInfo) => {
        for (const width of [1440, 768, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            await page.goto('/?landing=1');
            const gallery = page.getByTestId('community-gallery');
            const columns = await gallery.evaluate(
                (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length
            );
            expect(columns).toBe(width >= 1024 ? 2 : 1);
            const cards = gallery.locator('article');
            // The first four prints show; Show all reveals the rest and moves focus to the fifth.
            await expect(cards.locator('visible=true')).toHaveCount(4);
            const showAll = page.getByTestId('community-showcase-show-all');
            await expect(showAll).toHaveText('Show all 10 prints');
            await showAll.click();
            await expect(showAll).toHaveCount(0);
            await expect(cards.nth(4).locator('h3')).toBeFocused();
            await expect(cards.locator('visible=true')).toHaveCount(10);
            const u1Projects = [
                {
                    title: 'Skelly',
                    post: 6,
                    pin: '1073545629950431111',
                    captions: ['Kromacut prediction', 'On the build plate', 'Finished print'],
                },
                {
                    title: 'Pizza Cat',
                    post: 6,
                    pin: '1147010598872941439',
                    captions: ['Prepared 2D image', 'Kromacut prediction', 'Finished print'],
                },
                {
                    title: 'Red Portrait',
                    post: 5,
                    pin: '809873945524820337',
                    captions: ['Prepared 2D image', 'Finished print'],
                },
                {
                    title: 'Naruto · U1',
                    artwork: 'Naruto',
                    post: 4,
                    pin: '1073545629950429056',
                    captions: ['Kromacut prediction', 'Finished print'],
                },
            ];
            const photoCounts = [
                ...u1Projects.map((project) => project.captions.length),
                2,
                2,
                3,
                3,
                3,
                3,
            ];
            await expect(cards).toHaveCount(photoCounts.length);
            for (const [index, count] of photoCounts.entries()) {
                const card = cards.nth(index);
                await expect(card.locator(':scope > header')).toHaveCount(1);
                await expect(card.locator('header h3')).toHaveCount(1);
                // A footer only holds links (post, artwork credit), so a card without them has none.
                const footer = card.locator(':scope > footer');
                expect(await footer.count()).toBeLessThanOrEqual(1);
                if (await footer.count())
                    await expect(footer.getByRole('link').first()).toBeVisible();
                await expect(card.getByText('Open any photo at full size.')).toHaveCount(0);
                await expect(card.locator('img')).toHaveCount(count);
                await expect(card.locator('figcaption')).toHaveCount(count);
                await expect(
                    card.locator('header').getByText(`${count} photos`, { exact: true })
                ).toHaveCount(0);
                const links = card.getByRole('link', { name: /at full size/ });
                await expect(links).toHaveCount(count);
                for (const link of await links.all()) {
                    const image = link.locator('img');
                    await expect(link.locator('figcaption')).toHaveCount(1);
                    await image.scrollIntoViewIfNeeded();
                    await expect
                        .poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth))
                        .toBeGreaterThan(0);
                    await expect(image).toHaveAttribute('alt', /^(?!landing\.).+/);
                    await expect(image).toHaveAttribute('loading', 'lazy');
                    await expect(link).toHaveAttribute('href', (await image.getAttribute('src'))!);
                    await expect(link).toHaveAttribute('target', '_blank');
                    if (index >= u1Projects.length) {
                        await expect(image).toHaveCSS('object-fit', 'contain');
                        await expect(image).toHaveCSS('height', width >= 640 ? '320px' : '288px');
                    }
                }
            }
            for (const [index, project] of u1Projects.entries()) {
                const card = cards.nth(index);
                await expect(card.getByRole('heading')).toHaveText(project.title);
                await expect(card.locator('figcaption')).toHaveText(project.captions);
                await expect(
                    card.getByRole('link', { name: 'Snapmaker U1 print notes' })
                ).toHaveAttribute('href', new RegExp(`/43848/${project.post}$`));
                const artwork = card.locator('footer p a');
                await expect(artwork).toHaveAttribute(
                    'href',
                    `https://ro.pinterest.com/pin/${project.pin}/`
                );
                await expect(artwork).toHaveText(project.artwork ?? project.title);
                // Cropped photos can be scaled past the edges of their visible frames.
                const frames = await card
                    .locator('figure > div')
                    .evaluateAll((elements) =>
                        elements.map((frame) => frame.getBoundingClientRect())
                    );
                for (const frame of frames) {
                    expect(frame.width / frame.height).toBeCloseTo(
                        frames.length === 3 ? 1 : 0.8,
                        2
                    );
                }
                expect(frames[0].y).toBe(frames[1].y);
                if (frames.length === 3) {
                    if (width < 640) {
                        expect(frames[2].width).toBeGreaterThan(frames[0].width * 2);
                    } else {
                        expect(frames[2].y).toBe(frames[0].y);
                    }
                }
            }
            const titan = cards.filter({
                has: page.getByRole('heading', { name: 'Titan poster', exact: true }),
            });
            await expect(
                titan.locator('header').getByText('102.4 × 152.7 mm footprint')
            ).toHaveCount(1);
            await expect(
                titan.locator('footer').getByRole('link', { name: /NASA\/JPL/ })
            ).toHaveCount(1);
            await expect(page.getByTestId('titan-showcase')).toHaveCount(0);
            await expect(page.getByTestId('hope-showcase')).toHaveCount(0);
            await expect(titan).toHaveCount(1);
            await expect(titan.getByText('By vycdev', { exact: true })).toHaveCount(1);
            await expect(
                titan.getByRole('link', { name: 'NASA/JPL — Titan, Visions of the Future' })
            ).toHaveAttribute('href', 'https://www.jpl.nasa.gov/images/titan-jpl-travel-poster/');
            expect(
                await titan
                    .locator('img')
                    .evaluateAll((images) => images.map((image) => image.getAttribute('alt')))
            ).toEqual([
                'Kromacut Auto-paint prediction for the golden waves of the Titan poster',
                'Creality Print slicer preview of the Titan poster with its filament change tower',
                'Finished Titan layered print with golden yellow and orange wave reflections on a dark background',
            ]);
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth)
            ).toBeLessThanOrEqual(width);
            const cardHeight = await titan.evaluate((card) => card.getBoundingClientRect().height);
            await page.setViewportSize({
                width,
                height: Math.max(1000, Math.ceil(cardHeight) + 120),
            });
            await titan.last().scrollIntoViewIfNeeded();
            await titan.last().screenshot({ path: testInfo.outputPath(`titan-${width}.png`) });
            const batmanga = cards.filter({
                has: page.getByRole('heading', {
                    name: 'Batman: The Jiro Kuwata Batmanga',
                    exact: true,
                }),
            });
            await expect(batmanga).toHaveCount(1);
            await expect(
                batmanga.locator('header').getByText('65.8 × 100.0 mm footprint')
            ).toHaveCount(1);
            await expect(
                batmanga.locator('footer').getByRole('link', { name: /Jiro Kuwata \/ DC/ })
            ).toHaveAttribute(
                'href',
                'https://m.media-amazon.com/images/I/81rOZq5ZgqL._AC_UF1000,1000_QL80_.jpg'
            );
            expect(await batmanga.locator('figcaption > p:first-child').allTextContents()).toEqual([
                'Kromacut prediction',
                'Slicer preview',
                'Finished print',
            ]);
            const batmangaHeight = await batmanga.evaluate(
                (card) => card.getBoundingClientRect().height
            );
            await page.setViewportSize({
                width,
                height: Math.max(1000, Math.ceil(batmangaHeight) + 120),
            });
            await batmanga.scrollIntoViewIfNeeded();
            await batmanga.screenshot({ path: testInfo.outputPath(`batmanga-${width}.png`) });
            const naruto = cards.filter({
                has: page.getByRole('heading', { name: 'Naruto', exact: true }),
            });
            await expect(naruto).toHaveCount(1);
            await expect(
                naruto.locator('footer').getByRole('link', { name: 'Naruto', exact: true })
            ).toHaveAttribute('href', 'https://in.pinterest.com/pin/169870217190172931/');
            await expect(
                naruto.locator('header').getByText('110.4 × 190.2 mm footprint')
            ).toHaveCount(1);
            expect(await naruto.locator('figcaption > p:first-child').allTextContents()).toEqual([
                'Kromacut prediction',
                'Slicer preview',
                'Finished print',
            ]);
            expect(
                await naruto
                    .locator('img')
                    .evaluateAll((images) => images.map((image) => image.getAttribute('alt')))
            ).toEqual([
                'Kromacut Auto-paint prediction of Naruto looking up at a blue sky',
                'Creality Print slicer preview of the Naruto print with seven filament colors and a change tower',
                'Finished Naruto layered print with yellow hair, orange clothing, and a lavender-blue sky',
            ]);
            const narutoHeight = await naruto.evaluate(
                (card) => card.getBoundingClientRect().height
            );
            await page.setViewportSize({
                width,
                height: Math.max(1000, Math.ceil(narutoHeight) + 120),
            });
            await naruto.scrollIntoViewIfNeeded();
            await naruto.screenshot({ path: testInfo.outputPath(`naruto-${width}.png`) });
        }
    });

    test('community photos open on the page, one project at a time', async ({ page }) => {
        await page.goto('/?landing=1');
        const skelly = page.getByTestId('community-gallery').locator('article').first();
        const last = skelly.getByRole('link', { name: /Finished print/ });
        await last.click();
        const viewer = page.getByRole('dialog', { name: 'Skelly' });
        await expect(viewer.getByText('3 / 3')).toBeVisible();
        await page.keyboard.press('ArrowRight');
        await expect(viewer.getByText('1 / 3')).toBeVisible();
        await viewer.getByRole('button', { name: 'Next photo' }).click();
        await expect(viewer.getByRole('img')).toHaveAttribute('alt', /textured build plate/);
        await expect(
            viewer.getByRole('link', { name: 'Open the photo in a new tab' })
        ).toHaveAttribute('href', /skelly-on-plate/);
        await page.keyboard.press('Escape');
        await expect(viewer).toHaveCount(0);
        await expect(last).toBeFocused();
        expect(page.context().pages()).toHaveLength(1);
    });

    test('landing CTA opens the tool and direct /app loading works', async ({ page }) => {
        await page.addInitScript(() => localStorage.clear());

        await page.goto('/');
        await expect(page.getByTestId('landing-page')).toBeVisible();
        await expect(
            page.getByRole('heading', { name: /Turn pixels into printable layers/i })
        ).toBeVisible();
        await expect(page.getByTestId('landing-open-app')).toHaveAttribute('href', '/app');
        await expect(page.getByTestId('landing-privacy-link')).toHaveAttribute('href', '/privacy');
        await expect(page.getByTestId('landing-terms-link')).toHaveAttribute('href', '/terms');
        await expect(
            page
                .getByRole('navigation', { name: 'Footer navigation' })
                .getByRole('link', { name: 'Privacy', exact: true })
        ).toHaveCount(1);
        await expect(
            page
                .getByRole('navigation', { name: 'Footer navigation' })
                .getByRole('link', { name: 'Terms', exact: true })
        ).toHaveCount(1);
        const communityLinks = page.getByTestId('landing-community-links');
        await expect(communityLinks).toBeVisible();
        await expect(communityLinks.getByRole('link')).toHaveCount(4);
        await expect(
            communityLinks.getByRole('link', { name: 'r/kromacut on Reddit' })
        ).toHaveAttribute('href', 'https://www.reddit.com/r/kromacut/');
        const awards = page.getByTestId('landing-awards');
        await expect(
            awards.getByRole('heading', { name: 'Snapmaker Innovation Fund Winner' })
        ).toBeVisible();
        await expect(
            awards.getByRole('link', { name: 'About the Snapmaker Innovation Fund' })
        ).toHaveAttribute('href', 'https://www.snapmaker.com/innovation-fund');
        await awards.scrollIntoViewIfNeeded();
        await expect
            .poll(() =>
                awards
                    .locator('img')
                    .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)
            )
            .toBe(960);
        await expect(page.getByTestId('landing-awards-link')).toHaveAttribute('href', '/awards');
        await expect(
            page.getByRole('heading', { name: 'Made by the Kromacut community.' })
        ).toBeVisible();
        const showcase = page.getByTestId('community-showcase');
        const communityGallery = showcase.getByTestId('community-gallery');
        // Role queries skip the hidden prints, so show them all first.
        await showcase.getByTestId('community-showcase-show-all').click();
        await expect(communityGallery.getByAltText(/Hobbits and Dragons/)).toHaveCount(2);
        await expect(
            communityGallery.getByAltText(/King of Hearts playing-card print/)
        ).toHaveCount(2);
        await expect(communityGallery.getByText('By vycdev')).toHaveCount(9);
        await expect(communityGallery.getByText('47.72 \u00d7 66.53 \u00d7 3.2 mm')).toHaveCount(1);
        const redditLinks = communityGallery.getByRole('link', { name: 'View Reddit post' });
        await expect(redditLinks).toHaveCount(1);
        await expect(redditLinks.first()).toHaveAttribute(
            'href',
            'https://www.reddit.com/r/kromacut/comments/1vum7om/hobbits_and_dragons/'
        );
        const king = communityGallery
            .locator('article')
            .filter({ has: page.getByRole('heading', { name: 'King of Hearts', exact: true }) });
        const showcaseImageAlts = await king
            .locator('img')
            .evaluateAll((images) => images.map((image) => image.getAttribute('alt')));
        expect(showcaseImageAlts).toEqual([
            'Slicer preview of the multicolor King of Hearts playing-card print',
            'A multicolor layered King of Hearts playing-card print',
        ]);
        const hopeShowcase = communityGallery
            .locator('article')
            .filter({ has: page.getByRole('heading', { name: 'Hope poster', exact: true }) });
        await expect(hopeShowcase.getByAltText(/Hope poster/)).toHaveCount(3);
        await expect(hopeShowcase.getByText('By vycdev')).toHaveCount(1);
        await expect(hopeShowcase.getByText('72 \u00d7 108.4 \u00d7 3.04 mm')).toHaveCount(1);
        const share = page.getByTestId('landing-share-links').getByRole('link');
        await expect(share).toHaveText(['Discord', 'Reddit', 'GitHub']);
        await expect(share.nth(2)).toHaveAttribute(
            'href',
            'https://github.com/vycdev/Kromacut/pulls'
        );
        const questions = page.getByTestId('landing-questions');
        await expect(
            questions.getByText('Yes. Kromacut is open source, free to use and needs no account.')
        ).toBeVisible();
        const privacyAnswer = questions.getByText(/Kromacut does not upload them/);
        await expect(privacyAnswer).toBeHidden();
        await questions.getByText('Do my images leave my device?').press('Enter');
        await expect(privacyAnswer).toBeVisible();

        await page.getByTestId('landing-open-app').click();
        await expect(page).toHaveURL(/\/app$/);
        await expect(page.getByTestId('image-file-input')).toBeAttached();
        await expect
            .poll(() => page.evaluate(() => localStorage.getItem('kromacut.has-launched.v1')))
            .toBe('v1');
    });

    test('an image dropped or chosen on the landing page opens in the app without leaving the device', async ({
        page,
    }) => {
        const image = path.resolve('src/assets/logo.png');
        const sent: string[] = [];
        page.on('request', (request) => {
            if (request.method() !== 'GET') sent.push(request.url());
        });
        await page.goto('/');
        const transfer = await page.evaluateHandle(
            (bytes) => {
                const data = new DataTransfer();
                data.items.add(
                    new File([new Uint8Array(bytes)], 'dropped.png', { type: 'image/png' })
                );
                return data;
            },
            [...readFileSync(image)]
        );
        await page
            .getByTestId('landing-hero')
            .dispatchEvent('dragover', { dataTransfer: transfer });
        await expect(page.getByTestId('drop-overlay')).toBeVisible();
        await page.getByTestId('landing-hero').dispatchEvent('drop', { dataTransfer: transfer });
        await expect(page).toHaveURL(/\/app$/);
        await expect(page.getByTestId('project-menu')).toBeVisible();
        await expect(page.getByTestId('image-start-screen')).toHaveCount(0);
        await expect(page.getByTestId('quantize-apply')).toBeEnabled();
        expect(sent).toEqual([]);

        // Back shows the landing page again, not the app under its address, and Forward the app.
        await page.goBack();
        await expect(page.getByTestId('landing-page')).toBeVisible();
        await page.goForward();
        await expect(page.getByTestId('project-menu')).toBeVisible();
        await page.goto('/?landing=1');
        await page.getByTestId('landing-image-input').setInputFiles(image);
        await expect(page).toHaveURL(/\/app$/);
        await expect(page.getByTestId('quantize-apply')).toBeEnabled();
    });

    test('landing bypass and same-origin storage survive navigation', async ({ page }) => {
        const persisted = {
            'kromacut.autopaint.profiles': '[{"id":"smoke"}]',
            'kromacut.palettes': '[{"id":"palette-smoke"}]',
            'kromacut:3d-print-settings': '{"layerHeight":0.2}',
            [STORAGE_KEYS.autoPaint]: '{"schemaVersion":2,"filaments":[]}',
            'kromacut:3d-preview-mode': 'layered',
            theme: 'dark',
        };
        await page.addInitScript((values) => {
            if (!sessionStorage.getItem('kromacut-e2e-seeded')) {
                localStorage.clear();
                Object.entries(values).forEach(([key, value]) => localStorage.setItem(key, value));
                sessionStorage.setItem('kromacut-e2e-seeded', '1');
            }
        }, persisted);

        await page.goto('/?landing=1');
        await expect(page.getByTestId('landing-page')).toBeVisible();
        await page.goto('/app');
        await expect(page.getByTestId('image-file-input')).toBeAttached();
        await expect
            .poll(() =>
                page.evaluate(
                    ({ values, keys }) => {
                        // Profiles move to IndexedDB on the app's first start; checked below.
                        const stableEntries = Object.entries(values).filter(
                            ([key]) => key !== keys.autoPaint && key !== keys.autoPaintProfiles
                        );
                        const autoPaint = JSON.parse(localStorage.getItem(keys.autoPaint) ?? '{}');
                        return (
                            stableEntries.every(
                                ([key, value]) => localStorage.getItem(key) === value
                            ) &&
                            autoPaint.schemaVersion === 2 &&
                            Array.isArray(autoPaint.filaments) &&
                            autoPaint.filaments.length === 0 &&
                            document.documentElement.classList.contains('dark')
                        );
                    },
                    { values: persisted, keys: STORAGE_KEYS }
                )
            )
            .toBe(true);
        await expect
            .poll(() => page.evaluate(() => localStorage.getItem('kromacut.autopaint.profiles')))
            .toBeNull();
        expect(await storedProfilesText(page)).toBe(persisted['kromacut.autopaint.profiles']);

        await page.goto('/');
        await expect(page).toHaveURL(/\/app$/);
        await page.goto('/?landing=1');
        await expect(page.getByTestId('landing-page')).toBeVisible();
    });

    test('app logo returns launched users to the landing page', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('kromacut.has-launched.v1', 'v1');
        });
        await page.goto('/app');

        const homeLink = page.getByRole('link', { name: 'Kromacut home' });
        await expect(homeLink).toHaveAttribute('href', '/?landing=1');
        await homeLink.click();

        await expect(page).toHaveURL(/\/?\?landing=1$/);
        await expect(page.getByTestId('landing-page')).toBeVisible();
    });

    test('the hero print builds up once, and stays still with reduced motion', async ({ page }) => {
        const video = page.getByTestId('hero-build-up');
        await page.goto('/?landing=1');
        await expect(video).toBeVisible();
        await expect(video).toHaveJSProperty('muted', true);
        await expect(video).toHaveCount(0, { timeout: 15_000 });
        await expect(page.getByAltText('Color-layered 3D print preview')).toBeVisible();

        await page.emulateMedia({ reducedMotion: 'reduce' });
        const requests: string[] = [];
        page.on('request', (request) => requests.push(request.url()));
        await page.goto('/?landing=1', { waitUntil: 'networkidle' });
        await expect(video).toHaveCount(0);
        expect(requests.filter((url) => url.endsWith('.mp4'))).toEqual([]);
    });

    test('the divider between artwork and print follows the pointer and the keyboard', async ({
        page,
    }) => {
        await page.goto('/?landing=1');
        const comparison = page.getByTestId('print-comparison');
        const divider = comparison.getByRole('slider');
        await comparison.scrollIntoViewIfNeeded();
        const box = (await comparison.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + 40);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.2, box.y + 60, { steps: 4 });
        await page.mouse.up();
        // The thumb's middle, not its edge, is under the pointer.
        expect(Number(await divider.inputValue())).toBeCloseTo(20, 0);
        await divider.press('End');
        await expect(divider).toHaveAttribute('aria-valuetext', '100%');
    });

    test('landing hero fills 1080p and 1440p viewports', async ({ page }) => {
        for (const viewport of [
            { width: 1920, height: 1080 },
            { width: 2560, height: 1440 },
        ]) {
            await page.setViewportSize(viewport);
            await page.goto('/?landing=1');

            const dimensions = await page.getByTestId('landing-hero').evaluate((hero) => ({
                heroHeight: hero.getBoundingClientRect().height,
                viewportHeight: window.innerHeight,
            }));
            expect(dimensions.heroHeight).toBeGreaterThanOrEqual(dimensions.viewportHeight);
        }
    });

    test('mobile landing navigation fits and remains keyboard accessible', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 720 });
        await page.addInitScript(() => localStorage.clear());
        await page.goto('/');

        await expect(page.getByTestId('landing-open-app')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
            320
        );
        await expect
            .poll(() =>
                page
                    .getByTestId('landing-page')
                    .evaluate((landing) => landing.scrollHeight > landing.clientHeight)
            )
            .toBe(true);

        await page.keyboard.press('Tab');
        await expect(page.getByText('Skip to workflow', { exact: true })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('#workflow')).toBeFocused();

        await page.goto('/');
        const menu = page.getByRole('button', { name: 'Mobile navigation' });
        const nav = page.getByRole('navigation', { name: 'Mobile navigation' });
        await expect(nav).toBeHidden();
        await menu.focus();
        await page.keyboard.press('Enter');
        await expect(nav.getByRole('link')).toHaveCount(3);
        await expect(nav).toBeVisible();
        const mobileCommunityLinks = page.getByTestId('landing-mobile-community-links');
        await expect(mobileCommunityLinks).toBeVisible();
        await expect(mobileCommunityLinks.getByRole('link')).toHaveCount(4);
        await mobileCommunityLinks.getByRole('button', { name: /Theme:/ }).click();
        await page.getByRole('button', { name: 'Light', exact: true }).click();
        await expect(
            mobileCommunityLinks.getByRole('button', { name: 'Theme: light' })
        ).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(nav).toBeHidden();
        await expect(menu).toBeFocused();
        await menu.click();
        await nav.getByRole('link', { name: 'How it works' }).click();
        await expect(nav).toBeHidden();
        await expect(page.locator('#workflow')).toBeFocused();

        const actions = page.getByTestId('landing-final-cta').locator('..');
        const buttons = actions.locator('> a');
        await expect(buttons).toHaveCount(2);
        const width = (await actions.boundingBox())!.width;
        for (const button of await buttons.all()) {
            expect((await button.boundingBox())!.width).toBeCloseTo(width, 0);
        }
        // Community stands beside Product and Legal.
        const groups = page.getByRole('navigation', { name: 'Footer navigation' }).locator('> div');
        const lefts = await groups.evaluateAll((items) =>
            items.map((el) => el.getBoundingClientRect().left)
        );
        expect(lefts).toHaveLength(3);
        expect(lefts[2]).toBe(lefts[0]);
        expect(lefts[1]).toBeGreaterThan(lefts[0]);
    });

    for (const [system, userAgent, file, others] of [
        ['Mac', 'Macintosh; Intel Mac OS X 10_15_7', '_aarch64.dmg', ['_x64.dmg']],
        ['Windows', 'Windows NT 10.0; Win64; x64', '_x64-setup.exe', ['_offline-setup.exe']],
        ['Linux', 'X11; Linux x86_64', '_amd64.AppImage', ['_amd64.deb', '-1.x86_64.rpm']],
        ['a phone', 'Linux; Android 10; K', null, []],
    ] as const) {
        test(`the landing page offers the right download on ${system}`, async ({ browser }) => {
            const page = await browser.newPage({ userAgent: `Mozilla/5.0 (${userAgent})` });
            await page.goto('/');
            const actions = page.getByTestId('landing-final-cta').locator('..');
            const button = actions.locator('> a').last();
            const releases = 'https://github.com/vycdev/Kromacut/releases';
            if (!file) {
                await expect(button).toHaveText('Desktop releases');
                await expect(button).toHaveAttribute('href', releases);
            } else {
                await expect(button).toHaveText(`Download for ${system}`);
                const links = page.getByTestId('landing-other-downloads').getByRole('link');
                await expect(links).toHaveCount(others.length + 1);
                await expect(links.last()).toHaveAttribute('href', releases);
                for (const [index, name] of [file, ...others].entries()) {
                    const link = index ? links.nth(index - 1) : button;
                    const href = (await link.getAttribute('href'))!;
                    expect(href.startsWith(`${releases}/download/v`)).toBe(true);
                    expect(href.endsWith(name)).toBe(true);
                }
            }
            await page.close();
        });
    }

    test('the header language switch changes the page and the footer switch', async ({ page }) => {
        await page.setViewportSize({ width: 1024, height: 800 });
        await page.goto('/?landing=1');
        const switcher = page
            .getByTestId('landing-community-links')
            .getByRole('combobox', { name: 'Language' });
        await switcher.click();
        await page.getByRole('option', { name: 'Français', exact: true }).click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
        await expect(page.getByTestId('app-language')).toHaveText('Français');
        // The longest header names stay on one line at the narrowest full header.
        expect((await page.locator('header').first().boundingBox())!.height).toBeLessThan(90);
    });

    test('landing theme picker persists light mode', async ({ page }) => {
        await page.goto('/');
        await page.evaluate(() => localStorage.clear());
        await page.reload();

        const communityLinks = page.getByTestId('landing-community-links');
        await communityLinks.getByRole('button', { name: 'Theme: dark' }).click();
        await page.getByRole('button', { name: 'Light', exact: true }).click();

        await expect(page.locator('html')).not.toHaveClass(/dark/);
        await expect.poll(() => page.evaluate(() => localStorage.getItem('theme'))).toBe('light');
        await page.reload();
        await expect(communityLinks.getByRole('button', { name: 'Theme: light' })).toBeVisible();
        await expect(page.locator('html')).not.toHaveClass(/dark/);
    });

    test('settings resources are keyboard-modal and restore focus', async ({ page }) => {
        await page.goto('/app');
        const settingsButton = page.getByRole('button', { name: 'Open settings' });
        await expect(page.getByRole('link', { name: 'r/kromacut on Reddit' })).toHaveCount(0);
        await settingsButton.click();

        const dialog = page.getByRole('dialog', { name: 'Settings' });
        await expect(dialog).toBeVisible();
        const close = page.getByRole('button', { name: 'Close settings' });
        await expect(close).toBeFocused();
        await dialog.getByRole('button', { name: 'About', exact: true }).click();
        await expect(dialog.getByRole('button', { name: /Docs/ })).toBeVisible();
        await expect(dialog.getByRole('link', { name: /Discord/ })).toBeVisible();
        await expect(dialog.getByRole('link', { name: 'r/kromacut on Reddit' })).toBeVisible();
        await expect(dialog.getByRole('link', { name: /GitHub/ })).toBeVisible();
        await expect(dialog.getByRole('link', { name: /Support me/ })).toBeVisible();

        // Shift+Tab from Close wraps to the last control, the Awards link.
        await close.focus();
        await page.keyboard.press('Shift+Tab');
        await expect(dialog.getByRole('link', { name: 'Awards' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(settingsButton).toBeFocused();
    });

    test('tablet landing header keeps one row with the menu beside Open Kromacut', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 820, height: 1000 });
        await page.goto('/?landing=1');
        const open = page.getByTestId('landing-open-app');
        const menu = page.getByRole('button', { name: 'Mobile navigation' });
        await expect(menu).toBeVisible();
        await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeHidden();
        await expect(page.getByTestId('landing-community-links')).toBeHidden();
        const openBox = (await open.boundingBox())!;
        const menuBox = (await menu.boundingBox())!;
        // Same row, menu last and both at the right.
        expect(
            Math.abs(openBox.y + openBox.height / 2 - (menuBox.y + menuBox.height / 2))
        ).toBeLessThan(2);
        expect(menuBox.x).toBeGreaterThan(openBox.x + openBox.width);
        expect(openBox.x).toBeGreaterThan(820 / 2);
        await menu.click();
        await expect(
            page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link')
        ).toHaveCount(3);
        await expect(
            page.getByTestId('landing-mobile-community-links').getByRole('link')
        ).toHaveCount(4);
    });

    test('awards page lists the Snapmaker Innovation Fund award', async ({ page }) => {
        for (const [path, title] of [
            ['/awards', 'Awards'],
            ['/ro/awards', 'Premii'],
        ]) {
            await page.goto(path);
            const awards = page.getByTestId('awards-page');
            await expect(awards.getByRole('heading', { level: 1, name: title })).toBeVisible();
            await expect(awards.locator('.awards-entry img')).toHaveJSProperty('naturalWidth', 960);
            await expect(
                awards.getByRole('link', { name: /Snapmaker Innovation Fund/ })
            ).toHaveAttribute('href', 'https://www.snapmaker.com/innovation-fund');
            await expect(awards.locator('.privacy-intro')).toHaveCount(0);
            await expect(
                awards.getByRole('link', { name: /Open Kromacut|Deschide Kromacut/ }).locator('svg')
            ).toHaveCount(1);
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/awards');
        const entry = page.locator('.awards-entry');
        const medal = (await entry.locator('img').boundingBox())!;
        const box = (await entry.boundingBox())!;
        expect(Math.abs(medal.x + medal.width / 2 - (box.x + box.width / 2))).toBeLessThan(2);
        await expect(page).toHaveTitle('Premii | Kromacut');
    });

    test('docs direct loading keeps the docs shell', async ({ page }) => {
        await page.addInitScript(() => localStorage.clear());
        await page.goto('/docs/overview');
        await expect(page.getByRole('main')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Contents' })).toBeVisible();
        await expect(page.getByText('Overview', { exact: true }).first()).toBeVisible();
        await expect
            .poll(() => page.evaluate(() => localStorage.getItem('kromacut.has-launched.v1')))
            .toBeNull();
    });

    test('settings Docs action remains in documentation when Docs is already open', async ({
        page,
    }) => {
        await page.goto('/docs/overview');
        await page.getByRole('button', { name: 'Open settings' }).click();
        const dialog = page.getByRole('dialog', { name: 'Settings' });
        await dialog.getByRole('button', { name: 'About', exact: true }).click();
        await dialog.getByRole('button', { name: /Docs/ }).click();

        await expect(page).toHaveURL(/\/docs\/overview$/);
        await expect(page.getByRole('heading', { name: 'Contents' })).toBeVisible();
        await expect(page.getByTestId('docs-back-to-app')).toBeVisible();
    });
});
