import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import commonRo from '../../src/locales/ro/common.json' with { type: 'json' };
import { SUPPORTED_LANGUAGES, type AppLanguage } from '../../src/lib/languagePreferences';
import {
    fakeDesktopBeforeLoad,
    fakeDesktopCalls,
    installDesktopSaveMock,
} from './helpers/fakeDesktop';
import { build3DModel, buildHistoryCount, downloadModelFile } from './helpers/model3d';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';
import { uploadRectsPng } from './helpers/testImages';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import { collectPageErrors, initAppStorage } from './helpers/workspace';

requirePlaywrightConfig('playwright.i18n.config.ts', 'test:e2e:i18n');

const languageName = (code: AppLanguage) =>
    SUPPORTED_LANGUAGES.find((language) => language.code === code)!.name;

async function selectLanguage(page: Page, code: AppLanguage) {
    await page.getByTestId('app-language').click();
    await page.getByRole('option', { name: languageName(code), exact: true }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
}

test('desktop release notes switch languages without refetching or replacing the release', async ({
    page,
}) => {
    const feed = JSON.parse(await readFile('public/version.json', 'utf8'));
    await fakeDesktopBeforeLoad(
        page,
        (desktop, metadata) => {
            desktop.handle('get_app_version', () => '3.9.0');
            desktop.handle('check_for_updates', () => metadata);
        },
        feed
    );
    await page.goto('/app');
    await expect(page.getByText(feed.release_notes, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByTestId('settings-section-updates').click();
    await page.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(page.getByText(feed.release_notes, { exact: true })).toHaveCount(2);
    const updateChecks = async () =>
        (await fakeDesktopCalls(page)).filter((command) => command === 'check_for_updates').length;
    const calls = await updateChecks();
    await page.getByTestId('settings-section-general').click();
    await selectLanguage(page, 'fr');
    const notes = page.getByText(feed.release_notes_localized.fr, { exact: true });
    await expect(notes).toHaveCount(2);
    for (const note of await notes.all()) await expect(note).toHaveAttribute('lang', 'fr');
    expect(await updateChecks()).toBe(calls);
    await expect(page.getByText(feed.release_notes, { exact: true })).toHaveCount(0);
});

test('language changes live, persists, and leaves workspace print settings untouched', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await page.goto('/app');
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    const width = page.getByTestId('print-effective-line-width');
    await width.fill('0.27');
    await width.press('Enter');
    const stored = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEYS.autoPaint);
    await page.getByRole('button', { name: 'Open settings' }).click();
    const language = page.getByTestId('app-language');
    await expect(language).toHaveRole('combobox');
    await language.click();
    await expect(page.getByRole('option')).toHaveCount(SUPPORTED_LANGUAGES.length + 1);
    await expect(
        page.getByRole('option', { name: languageName('pt-PT'), exact: true })
    ).toBeVisible();
    await page.getByRole('option', { name: languageName('ro'), exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ro');
    await expect(page.getByText(commonRo.language.title, { exact: true })).toBeVisible();
    await expect(language).toBeEnabled();
    await page.getByRole('button', { name: commonRo.settings.close, exact: true }).click();
    // The same value, written with the Romanian decimal comma.
    await expect(width).toHaveValue('0,27');
    await expect(width).toHaveAttribute('aria-valuenow', '0.27');
    expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEYS.autoPaint)).toBe(
        stored
    );
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ro');
    await page.getByRole('button', { name: commonRo.settings.open }).click();
    await expect(page.getByTestId('app-language')).toHaveText(languageName('ro'));
    await selectLanguage(page, 'en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(errors).toEqual([]);
});

test('the shared language selector supports keyboard selection and nested Escape in settings', async ({
    page,
}, testInfo) => {
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open settings' }).click();
    const language = page.getByTestId('app-language');
    await expect(language).toHaveRole('combobox');
    await language.focus();
    await language.press('Space');
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(page.getByRole('option', { name: 'System language', exact: true })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('language-selector-desktop.png') });
    await page.keyboard.press('Home');
    await expect(page.getByRole('option', { name: 'System language', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: languageName('en'), exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: languageName('fr'), exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(language).toHaveText(languageName('fr'));
    await expect(language).toBeEnabled();
    await expect(language).toBeFocused();
    await expect(page.getByRole('dialog')).toBeVisible();

    await language.focus();
    await language.press('ArrowDown');
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(page.getByRole('option', { name: languageName('fr'), exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(language).toBeFocused();
    await expect(language).toHaveText(languageName('fr'));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('English public pages and legal contact remain usable through i18n', async ({ page }) => {
    await page.goto('/?landing=1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'Turn pixels into printable layers.'
    );
    await expect(page.getByTestId('app-language')).toBeVisible();
    await page.getByTestId('landing-privacy-link').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy & local data');
    await page.getByRole('button', { name: 'Reveal email address', exact: true }).click();
    await expect(
        page.getByRole('button', { name: 'Reveal email address', exact: true })
    ).toHaveCount(0);
    await expect(
        page.getByRole('button', { name: 'Copy email address', exact: true })
    ).toBeVisible();
    await page.getByRole('link', { name: 'Docs', exact: true }).click();
    await expect(
        page.getByRole('navigation', { name: 'Documentation', exact: true })
    ).toBeVisible();
});

for (const width of [1440, 1024, 768, 390]) {
    test(`the landing footer language selector matches its links at ${width}px`, async ({
        page,
    }, testInfo) => {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
        await page.goto('/ro/?landing=1');
        const language = page.getByTestId('app-language');
        const footer = page.locator('footer').filter({ has: language });
        const terms = footer.getByTestId('landing-terms-link');
        const tagline = footer.locator('p').first();
        const brand = footer.getByRole('link', { name: 'Kromacut', exact: true });

        for (const code of ['ro', 'en'] as const) {
            if (code === 'en') await selectLanguage(page, code);
            await expect(page.locator('html')).toHaveAttribute('lang', code);
            await expect(footer.getByTestId('app-language')).toHaveCount(1);
            await expect(language).toHaveRole('combobox');
            await expect(language).toHaveText(languageName(code));
            await expect(language).toHaveAccessibleName(code === 'ro' ? 'Limbă' : 'Language');
            await page.evaluate(() => document.fonts.ready);
            await footer.scrollIntoViewIfNeeded();
            await page.mouse.move(0, 0);
            await language.evaluate((element) => (element as HTMLElement).blur());

            const linkStyle = await terms.evaluate((element) => {
                const style = getComputedStyle(element);
                return {
                    fontFamily: style.fontFamily,
                    fontSize: style.fontSize,
                    fontWeight: style.fontWeight,
                    lineHeight: style.lineHeight,
                    color: style.color,
                };
            });
            await expect(language).toHaveCSS('font-family', linkStyle.fontFamily);
            await expect(language).toHaveCSS('font-size', linkStyle.fontSize);
            await expect(language).toHaveCSS('font-weight', linkStyle.fontWeight);
            await expect(language).toHaveCSS('line-height', linkStyle.lineHeight);
            await expect(language).toHaveCSS('color', linkStyle.color);
            await expect(language).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
            await expect(language).toHaveCSS('border-width', '0px');
            const shadow = await language.evaluate(
                (element) => getComputedStyle(element).boxShadow
            );
            expect(
                shadow === 'none' ||
                    shadow
                        .replaceAll('rgba(0, 0, 0, 0)', 'transparent')
                        .split(',')
                        .every((part) => /^transparent(?: 0px){2,4}$/.test(part.trim()))
            ).toBe(true);

            const triggerBounds = (await language.boundingBox())!;
            const taglineBounds = (await tagline.boundingBox())!;
            const brandBounds = (await brand.boundingBox())!;
            expect(triggerBounds.height).toBeCloseTo((await terms.boundingBox())!.height, 0);
            if (width >= 1024) {
                // Under the text, with the icon in line with it.
                expect(triggerBounds.y).toBeGreaterThan(taglineBounds.y + taglineBounds.height);
                const icon = (await language.locator('svg').first().boundingBox())!;
                expect(icon.x).toBeCloseTo(brandBounds.x, 0);
            } else {
                // Across from the logo, at the right edge.
                expect(triggerBounds.y).toBeCloseTo(brandBounds.y, 0);
                expect(triggerBounds.x + triggerBounds.width).toBeLessThanOrEqual(width);
                expect(triggerBounds.x).toBeGreaterThan(brandBounds.x + brandBounds.width);
            }
            expect(
                await page.evaluate(
                    () => document.documentElement.scrollWidth <= window.innerWidth + 1
                )
            ).toBe(true);

            await footer.screenshot({
                path: testInfo.outputPath(`footer-${code}-${width}-closed.png`),
            });
            await language.click();
            await expect(page.getByRole('listbox')).toBeVisible();
            await expect(
                page.getByRole('option', { name: languageName(code), exact: true })
            ).toBeVisible();
            await page.screenshot({
                path: testInfo.outputPath(`footer-${code}-${width}-open.png`),
            });
            await page.keyboard.press('Escape');
            await expect(page.getByRole('listbox')).toHaveCount(0);
            await expect(language).toBeFocused();
        }
    });
}

test('the language selector keeps keyboard focus and cannot reopen while loading', async ({
    page,
}) => {
    let releaseTranslation!: () => void;
    const translationReady = new Promise<void>((resolve) => {
        releaseTranslation = resolve;
    });
    await page.route('**/src/locales/fr/common.json*', async (route) => {
        await translationReady;
        await route.continue();
    });
    try {
        await page.goto('/app');
        await page.getByRole('button', { name: 'Open settings' }).click();
        const language = page.getByTestId('app-language');
        await language.focus();
        await page.keyboard.press('Space');
        await expect(page.getByRole('listbox')).toBeVisible();
        await page.keyboard.press('Home');
        await expect(
            page.getByRole('option', { name: 'System language', exact: true })
        ).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(
            page.getByRole('option', { name: languageName('en'), exact: true })
        ).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(
            page.getByRole('option', { name: languageName('fr'), exact: true })
        ).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(language).toHaveAttribute('aria-busy', 'true');
        await expect(language).toHaveAttribute('aria-disabled', 'true');
        await expect(language).toBeFocused();
        const loading = page.getByRole('dialog').getByRole('status');
        await expect(loading).toBeVisible();
        await page.keyboard.press('Space');
        await expect(language).toHaveAttribute('aria-expanded', 'false');
        await expect(page.getByRole('listbox')).toHaveCount(0);
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        releaseTranslation();
        await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
        await expect(language).toBeEnabled();
        await expect(language).toBeFocused();
        await expect(language).toHaveText(languageName('fr'));
        await expect(loading).toHaveCount(0);
    } finally {
        releaseTranslation();
    }
});

test('switching language keeps the built mesh and exported STL unchanged', async ({ page }) => {
    await initAppStorage(page, {
        storage: {
            'kromacut.language.v1': 'en',
            [STORAGE_KEYS.autoPaint]: {
                schemaVersion: 2,
                filaments: [],
                paintMode: 'manual',
                ditherLineWidth: 0.21,
            },
            'kromacut:3d-print-settings': {
                pixelSize: 0.2,
                layerHeight: 0.12,
                slicerFirstLayerHeight: 0.2,
                smoothMeshing: false,
            },
        },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'language-invariance.png', 24, 24, [
        [0, 0, 24, 24, '#ffffff'],
        [8, 0, 8, 24, '#000000'],
    ]);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await build3DModel(page);
    const before = await buildHistoryCount(page);
    const exportStl = async () => (await downloadModelFile(page, 'stl')).bytes.subarray(80);
    const english = await exportStl();
    await page.getByRole('button', { name: 'Open settings' }).click();
    await selectLanguage(page, 'ro');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ro');
    await page.getByRole('button', { name: commonRo.settings.close, exact: true }).click();
    expect(await exportStl()).toEqual(english);
    expect(await buildHistoryCount(page)).toBe(before);
});

test('all languages fit mobile settings and use bundled fonts', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const externalFonts: string[] = [];
    page.on('request', (request) => {
        if (/fonts\.(googleapis|gstatic)\.com/.test(request.url()))
            externalFonts.push(request.url());
    });
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByTestId('app-language').click();
    const dropdown = page.getByRole('listbox');
    await expect(dropdown).toBeVisible();
    const bounds = await dropdown.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);
    await page.screenshot({ path: testInfo.outputPath('language-selector-mobile.png') });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 320, height: 844 });
    for (const { code } of SUPPORTED_LANGUAGES) {
        const catalog = JSON.parse(await readFile(`src/locales/${code}/common.json`, 'utf8'));
        const selector = page.getByTestId('app-language');
        await selectLanguage(page, code);
        await expect(page.locator('html')).toHaveAttribute('lang', code);
        await expect(selector).toBeEnabled();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const dialog = page.getByRole('dialog');
        await expect(
            dialog.getByRole('heading', { name: catalog.settings.title, exact: true })
        ).toBeVisible();
        const theme = dialog.getByRole('group', { name: catalog.settings.theme, exact: true });
        const labels = theme.locator('button span');
        await expect(labels).toHaveCount(3);
        expect(
            await labels.evaluateAll((items) =>
                items.every((el) => el.scrollWidth <= el.clientWidth + 1)
            ),
            code
        ).toBe(true);
        expect(
            await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
            code
        ).toBe(true);
        if (['de', 'ja', 'hi', 'bn'].includes(code)) {
            await page.screenshot({ path: testInfo.outputPath(`settings-${code}.png`) });
        }
    }
    const dialog = page.getByRole('dialog');
    await dialog.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(dialog.getByRole('heading', { level: 2 }).first()).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button').first()).toBeInViewport({ ratio: 1 });
    expect(externalFonts).toEqual([]);
});

test('Auto-paint and calibration controls keep inside their cards on phones in every language', async ({
    page,
}) => {
    test.setTimeout(180_000);
    // A live announcement would cover the print profile button.
    await page.route('https://raw.githubusercontent.com/**', (route) => route.abort());
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto('/app');
    for (const { code } of SUPPORTED_LANGUAGES) {
        await page.evaluate(
            ([languageKey, autoPaintKey, language]) => {
                localStorage.setItem(languageKey, language);
                localStorage.setItem(
                    autoPaintKey,
                    JSON.stringify({
                        schemaVersion: 2,
                        paintMode: 'autopaint',
                        filaments: [
                            { id: 'black', name: 'Black', color: '#111111', td: 0.05 },
                            { id: 'white', name: 'White', color: '#f4f4f4', td: 0.6 },
                        ],
                    })
                );
            },
            [STORAGE_KEYS.language, STORAGE_KEYS.autoPaint, code] as const
        );
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('lang', code);
        await page.locator('button[aria-pressed]:has(svg.lucide-box):visible').first().click();

        // Labels end before their field, and lists keep their arrow.
        const outside = await page.locator('#optimizer-seed').evaluate((seed) => {
            const rows = [seed, ...['region-weighting', 'transition-opacity'].map(byId)];
            return rows.flatMap((field) => {
                const box = field!.getBoundingClientRect();
                const text = document.createRange();
                text.selectNodeContents(document.querySelector(`label[for="${field!.id}"]`)!);
                const arrow = field!.querySelector('svg')?.getBoundingClientRect();
                return text.getBoundingClientRect().right > box.left ||
                    (arrow && arrow.right > box.right)
                    ? [field!.id]
                    : [];
            });
            function byId(id: string) {
                return document.getElementById(id);
            }
        });
        expect(outside, code).toEqual([]);

        await page.getByTestId('print-profile-save').click();
        const profile = page.getByTestId('print-profile-dialog');
        await expect(profile).toBeVisible();
        expect(
            await profile.evaluate((element) => element.scrollWidth <= element.clientWidth),
            `${code}: print profile`
        ).toBe(true);
        await page.keyboard.press('Escape');
        await expect(profile).toHaveCount(0);

        const calibration = JSON.parse(
            await readFile(`src/locales/${code}/calibration.json`, 'utf8')
        );
        await page.locator('button:has(svg.lucide-flask-conical)').first().click();
        const dialog = page.getByRole('alertdialog');
        await dialog.getByRole('button', { name: calibration.hd.selectAll }).click();
        for (let step = 0; step < 2; step++)
            await dialog.locator('button:has(svg.lucide-arrow-right)').click();
        const fits = async (name: string) =>
            expect(
                await dialog.getByRole('button', { name, exact: true }).evaluate((button) => {
                    let card = button.parentElement!;
                    while (!parseFloat(getComputedStyle(card).borderRightWidth))
                        card = card.parentElement!;
                    return (
                        button.getBoundingClientRect().right <= card.getBoundingClientRect().right
                    );
                }),
                `${code}: ${name}`
            ).toBe(true);
        await fits(calibration.hd.threeMfFormat);
        await dialog.getByTestId('calibration-surface-tabs').getByRole('tab').last().click();
        await fits(calibration.matrix.createAndDownload3MF);
    }
});

test('the German multi-head section fits a narrow phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/de/');
    const section = page.getByTestId('landing-multi-head');
    await expect(section.getByText('Druckkopf 4')).toBeVisible();
    const right = await section
        .locator('figure')
        .evaluate((figure) => figure.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(301);
});

test('a failed language download keeps the current language and preference', async ({ page }) => {
    await page.route('**/src/locales/fr/common.json*', (route) => route.abort());
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open settings' }).click();
    const selector = page.getByTestId('app-language');
    await selectLanguage(page, 'fr');
    await expect(page.getByRole('alert')).toHaveText(
        'Could not load this language. Your current language has been kept.'
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(selector).toBeEnabled();
    expect(await page.evaluate(() => localStorage.getItem('kromacut.language.v1'))).toBeNull();
});

test('language preferences synchronize between open tabs', async ({ page, context }) => {
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open settings' }).click();
    const other = await context.newPage();
    await other.goto('/app');
    await other.getByRole('button', { name: 'Open settings' }).click();
    await selectLanguage(page, 'ro');
    await expect(other.locator('html')).toHaveAttribute('lang', 'ro');
    await expect(other.getByTestId('app-language')).toHaveText(languageName('ro'));
    await expect(
        other.getByRole('heading', { name: commonRo.settings.title, exact: true })
    ).toBeVisible();
});

test('color picker accessibility stays translated through keyboard changes and live switching', async ({
    page,
    context,
}) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'gray.png', 4, 4, [[0, 0, 4, 4, '#808080']]);
    // A swatch opens Merge into…; Recolor… opens the color picker.
    await page.getByTitle(/#808080\s+alpha:/i).click();
    await page.getByRole('button', { name: 'Recolor…', exact: true }).click();
    const other = await context.newPage();
    await other.goto('/app');
    await other.getByRole('button', { name: 'Open settings' }).click();
    await selectLanguage(other, 'ro');
    // Adjustments has its own Hue slider, so look only inside the color dialog.
    const picker = page.getByRole('dialog');
    const hue = picker.getByRole('slider', { name: commonRo.colorPicker.hue, exact: true });
    await expect(hue).toBeVisible();
    await hue.press('ArrowRight');
    await expect(hue).toHaveAttribute('aria-valuenow', '18');
    const color = picker.getByRole('slider', { name: commonRo.colorPicker.color, exact: true });
    await expect(color).toHaveAttribute(
        'aria-valuetext',
        commonRo.colorPicker.saturationBrightness
            .replace('{{saturation}}', '0')
            .replace('{{brightness}}', '50')
    );
    await color.press('ArrowRight');
    await expect(color).toHaveAttribute(
        'aria-valuetext',
        commonRo.colorPicker.saturationBrightness
            .replace('{{saturation}}', '5')
            .replace('{{brightness}}', '50')
    );
    await expect(
        picker.getByRole('slider', { name: commonRo.colorPicker.alpha, exact: true })
    ).toBeVisible();
});

test('a shared translated public URL keeps its language when opening the workspace', async ({
    page,
}) => {
    const french = JSON.parse(await readFile('src/locales/fr/public.json', 'utf8'));
    await page.goto('/fr/privacy');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await page.getByRole('link', { name: french.navigation.openApp, exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    expect(await page.evaluate(() => localStorage.getItem('kromacut.language.v1'))).toBe('fr');
});

test('desktop save prompts translate without changing filenames or bytes', async ({ page }) => {
    const messages = JSON.parse(await readFile('src/locales/ro/messages.json', 'utf8'));
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open settings' }).click();
    await selectLanguage(page, 'ro');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ro');
    const desktopSave = await installDesktopSaveMock(page, {
        selectedPath: 'C:\\prints\\my-model.stl',
        initialOutcome: 'success',
    });
    const saved = await page.evaluate(async () => {
        const modulePath = '/src/hooks/saveBlobToFile.ts';
        const { saveBlobToFile } = await import(modulePath);
        return saveBlobToFile(new Blob([new Uint8Array([0, 17, 200, 255])]), {
            defaultFileName: 'my-model.stl',
            extension: 'stl',
            filterName: 'STL model',
        });
    });
    const { calls, chunks } = await desktopSave.state();
    expect(saved).toBe('C:\\prints\\my-model.stl');
    expect(chunks.flat()).toEqual([0, 17, 200, 255]);
    expect(calls[0]).toEqual({
        command: 'plugin:dialog|save',
        args: {
            options: {
                title: messages.files.save.replace('{{format}}', messages.files.stl),
                defaultPath: 'my-model.stl',
                filters: [{ name: messages.files.stl, extensions: ['stl'] }],
            },
        },
    });
    expect(calls.at(-1)).toEqual({
        command: 'plugin:dialog|message',
        args: {
            message: messages.files.saved.replace('{{path}}', saved!),
            title: 'Kromacut',
            kind: 'info',
        },
    });
});

test('translated guides keep stable anchors and self-contained full-size diagrams', async ({
    page,
    context,
}, testInfo) => {
    const french = JSON.parse(await readFile('src/locales/fr/common.json', 'utf8'));
    const diagrams = JSON.parse(await readFile('src/locales/fr/diagrams.json', 'utf8'));
    const metadata = JSON.parse(await readFile('src/locales/fr/docsMeta.json', 'utf8'));
    await page.goto('/fr/docs/image-adjustments#preview-versus-apply');
    const article = page.getByRole('article', { name: metadata['image-adjustments'].title });
    await expect(article).toBeVisible();
    await expect(article.locator('#preview-versus-apply')).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(metadata['image-adjustments'].title));
    const diagram = article.locator('img[src^="blob:"]').first();
    await expect(diagram).toBeVisible();
    await expect
        .poll(() =>
            diagram.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
        )
        .toBe(true);
    const svg = await diagram.evaluate(async (img: HTMLImageElement) =>
        (await fetch(img.src)).text()
    );
    expect(svg).toContain('xml:lang="fr"');
    expect(svg).toContain('data:font/woff2;base64,');
    expect(svg).toContain(diagrams['32_adjustment_controls'].title);
    expect(svg).not.toMatch(/https?:\/\/fonts\.(googleapis|gstatic)/);
    const opened = context.waitForEvent('page');
    await diagram.locator('..').click();
    const illustration = await opened;
    await illustration.waitForLoadState();
    await expect(illustration.locator('svg')).toBeVisible();
    await illustration.evaluate(() => document.fonts.ready);
    await illustration.screenshot({ path: testInfo.outputPath('french-diagram.png') });
    await illustration.close();
    await page.getByRole('button', { name: french.settings.open }).click();
    await selectLanguage(page, 'en');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect(page).toHaveURL(/\/docs\/image-adjustments#preview-versus-apply$/);
    await expect(page.getByRole('article', { name: 'Image adjustments' })).toBeVisible();
    await expect(page.locator('#preview-versus-apply')).toBeVisible();
    await expect(page.locator('link[rel="alternate"][hreflang="ja"]')).toHaveAttribute(
        'href',
        'https://kromacut.com/ja/docs/image-adjustments'
    );
    await page
        .getByRole('navigation', { name: 'Documentation', exact: true })
        .locator('a[href="/docs/faq"]')
        .click();
    await expect(page.getByRole('article', { name: 'FAQ', exact: true })).toBeVisible();
    await expect(page.locator('link[rel="alternate"][hreflang="ja"]')).toHaveAttribute(
        'href',
        'https://kromacut.com/ja/docs/faq'
    );
});
