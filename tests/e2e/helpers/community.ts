import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { COMMUNITY_BASE_URL } from '../../../src/lib/communityCatalog';

const COMMUNITY_DIR = fileURLToPath(new URL('../../../community/', import.meta.url));

/**
 * Serve the community catalog from this checkout's `community/` folder instead of GitHub, so
 * tests use the same files the pull request ships. `failIndex` aborts that many index requests
 * first, like a missing connection.
 */
export async function routeCommunityCatalog(page: Page, { failIndex = 0 } = {}) {
    let failures = failIndex;
    const requests: string[] = [];
    await page.route(`${COMMUNITY_BASE_URL}**`, async (route) => {
        const path = route.request().url().slice(COMMUNITY_BASE_URL.length).split(/[?#]/)[0];
        requests.push(path);
        if (path === 'index.json' && failures > 0) {
            failures--;
            await route.abort('internetdisconnected');
            return;
        }
        if (!/^[a-z0-9/._-]+$/.test(path) || path.includes('..')) {
            await route.fulfill({ status: 404, body: 'not found' });
            return;
        }
        try {
            await route.fulfill({
                status: 200,
                body: readFileSync(`${COMMUNITY_DIR}${path}`),
                headers: {
                    'content-type': 'application/json',
                    'access-control-allow-origin': '*',
                },
            });
        } catch {
            await route.fulfill({ status: 404, body: 'not found' });
        }
    });
    return { requests };
}

/** A supplier palette as the app saves it after downloading it, for seeding localStorage. */
export function downloadedPalette(path: string) {
    const palette = JSON.parse(readFileSync(`${COMMUNITY_DIR}${path}.kpal`, 'utf8'));
    const meta = JSON.parse(readFileSync(`${COMMUNITY_DIR}${path}.meta.json`, 'utf8'));
    return {
        id: palette.id,
        name: palette.name,
        version: palette.version,
        colors: palette.colors,
        colorNames: palette.colorNames,
        supplier: { brand: meta.brand, line: meta.line, material: meta.material },
        createdAt: 1,
        updatedAt: 1,
    };
}

/** Download one supplier palette through Palette → Import → Community palettes…. */
export async function downloadCommunityPalette(page: Page, name: string) {
    await page.getByTestId('palette-import').click();
    await page.getByRole('button', { name: 'Community palettes…' }).click();
    const dialog = page.getByTestId('community-palettes-dialog');
    await dialog.getByRole('button', { name: `Download ${name}`, exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
}
