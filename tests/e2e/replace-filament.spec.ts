import { expect, test, type Page } from '@playwright/test';
import {
    createEmptyAppearanceProfile,
    fingerprintAppearanceFilaments,
} from '../../src/lib/appearanceProfile';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import {
    adaptiveMatrixFilaments,
    adaptiveStackMatrixFixture,
} from '../helpers/adaptiveStackMatrixFixture';
import { storedLibrary, storedProfiles } from './helpers/appStorage';
import { build3DModel } from './helpers/model3d';
import { makeRectsPngFile } from './helpers/testImages';
import { chooseProjectAction, initAppStorage, openProjectArchive } from './helpers/workspace';

const black = { id: 'black', name: 'Black', color: '#16161a', td: 0.1 };
const scarlet = { id: 'scarlet', name: 'Scarlet Red', color: '#d9282e', td: 0.4 };
const white = { id: 'white', name: 'White', color: '#f6f3ea', td: 0.5 };
const fireRed = { id: 'fire', name: 'Fire Red', color: '#c8202f', td: 0.36 };
const blue = { id: 'blue', name: 'Sky Blue', color: '#58a8e0', td: 0.5 };

const names = (page: Page) => page.getByTestId('filament-name');
const dialog = (page: Page) => page.getByTestId('replace-filament');
const options = (page: Page) => dialog(page).getByTestId('replacement-option');
const side = (page: Page, id: 'now' | 'then') => dialog(page).getByTestId(`replacement-${id}`);
const baseSelect = (page: Page) => page.getByTestId('autopaint-base-select');
const projectNote = (page: Page) => page.getByTestId('project-filaments-note');

const poster = (page: Page) =>
    makeRectsPngFile(page, 'poster.png', 40, 30, [
        [0, 0, 40, 30, '#d9282e'],
        [0, 18, 40, 12, '#16161a'],
        [24, 4, 10, 10, '#f6f3ea'],
    ]);

/** A shelf with some filaments, and a project whose red is not one of them. */
async function openProject(
    page: Page,
    working3D: Record<string, unknown> = {},
    filamentNames = ['Black', 'Scarlet Red', 'White']
) {
    await initAppStorage(page, {
        onceKey: 'replace-filament-test',
        e2eHook: true,
        storage: {
            [STORAGE_KEYS.language]: 'en',
            [STORAGE_KEYS.autoPaintProfiles]: [
                {
                    id: 'shelf',
                    name: 'My shelf',
                    version: 3,
                    filaments: [black, white, fireRed, blue],
                    createdAt: 1,
                    updatedAt: 1,
                },
            ],
        },
    });
    await page.goto('/app');
    await openProjectArchive(
        page,
        'poster.kproj',
        {
            name: 'Poster',
            print: {
                layerHeight: 0.12,
                slicerFirstLayerHeight: 0.2,
                pixelSize: 0.5,
                smoothMeshingStrength: 'none',
            },
            working3D: {
                paintMode: 'autopaint',
                enhancedColorMatch: true,
                filaments: [black, scarlet, white],
                ...working3D,
            },
        },
        (await poster(page)).buffer
    );
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(names(page)).toHaveText(filamentNames);
}

async function openMenuItem(page: Page, name: string) {
    await page
        .getByTestId('filament-row')
        .filter({ hasText: name })
        .getByTestId('filament-status-chip')
        .click();
    await page.getByRole('menuitem', { name: 'Use one of mine…' }).click();
    await expect(dialog(page)).toBeVisible();
}

test('@smoke a project’s missing filament is compared with an owned one, used, and taken back', async ({
    page,
}) => {
    await openProject(page, { baseFilamentId: 'scarlet' });
    await expect(projectNote(page)).toContainText(
        "1 filament in this project isn't in your library"
    );
    expect((await storedLibrary(page)).map(({ name }) => name)).not.toContain('Scarlet Red');
    const profiles = await storedProfiles(page);
    const built = await build3DModel(page);
    await expect(page.getByTestId('download-built-model')).toBeVisible();

    await projectNote(page).getByRole('button', { name: 'Use mine…' }).click();
    await expect(dialog(page)).toContainText('Replace Scarlet Red');
    await expect(options(page).first()).toContainText('Fire Red');
    await expect(options(page).first()).toContainText('Close');
    await expect(options(page).first()).toHaveAttribute('aria-pressed', 'true');
    await expect(side(page, 'now').getByRole('img', { name: 'Now' })).toBeVisible();
    await expect(side(page, 'then').getByRole('img', { name: 'With Fire Red' })).toBeVisible();
    await expect(dialog(page).getByTestId('replacement-less-certain')).toContainText(
        "Fire Red isn't calibrated"
    );
    const heightOf = async (id: 'now' | 'then') =>
        parseFloat(
            (await side(page, id)
                .getByText(/^\d+\.\d+ mm$/)
                .textContent())!
        );
    expect(await heightOf('now')).toBeCloseTo(built.dimensions!.depth, 2);
    const planned = await heightOf('then');

    // Cancelling leaves the filaments, the plan and the built model alone.
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(names(page)).toHaveText(['Black', 'Scarlet Red', 'White']);
    await expect(page.getByTestId('download-built-model')).toBeVisible();

    await openMenuItem(page, 'Scarlet Red');
    const use = dialog(page).getByTestId('use-replacement');
    await expect(use).toHaveText('Use Fire Red');
    await expect(use).toBeEnabled();
    await use.click();
    await expect(names(page)).toHaveText(['Black', 'Fire Red', 'White']);
    await expect(projectNote(page)).toHaveCount(0);
    // The previewed plan is in place at once, for a build that waits for the user.
    const buildButton = page.getByTestId('build-3d-model');
    await expect(buildButton).toHaveText('Build 3D model');
    await expect(page.getByTestId('model-outdated-dot')).toBeVisible();
    await expect(baseSelect(page)).toContainText('Fire Red');
    expect(await storedProfiles(page)).toEqual(profiles);

    const undo = page.getByTestId('filament-replaced').getByRole('button', { name: 'Undo' });
    await expect(undo).toBeFocused();
    await undo.click();
    await expect(names(page)).toHaveText(['Black', 'Scarlet Red', 'White']);
    await expect(page.getByTestId('download-built-model')).toBeVisible();
    await expect(baseSelect(page)).toContainText('Scarlet Red');

    await openMenuItem(page, 'Scarlet Red');
    await expect(use).toBeEnabled();
    await use.click();
    const rebuilt = await build3DModel(page);
    expect(rebuilt.dimensions!.depth).toBeCloseTo(planned, 2);
});

test('@smoke a project’s filaments stay out of the library until the user keeps them', async ({
    page,
}) => {
    await openProject(page);
    await projectNote(page).getByRole('button', { name: 'Not now' }).click();
    await expect(projectNote(page)).toHaveCount(0);
    // Leaving the project makes its settings the defaults, which a reload brings back.
    await chooseProjectAction(page, 'New project');
    await page.getByTestId('image-file-input').setInputFiles(await poster(page));
    await page.reload();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(names(page)).toHaveText(['Black', 'Scarlet Red', 'White']);
    await expect(projectNote(page)).toHaveCount(0);
    const libraryNames = async () => (await storedLibrary(page)).map(({ name }) => name);
    expect(await libraryNames()).toEqual(['Black', 'White', 'Fire Red', 'Sky Blue']);

    // Opening it in the library says it is there.
    await names(page).nth(1).click();
    await expect(page.getByTestId('library-details').getByLabel('Name')).toHaveValue('Scarlet Red');
    await expect.poll(libraryNames).toContain('Scarlet Red');
});

test('@smoke replacing says when nothing is close and never lists a filament twice', async ({
    page,
}) => {
    const green = { id: 'green', name: 'Leaf Green', color: '#2f9e44', td: 0.4 };
    await openProject(page, { filaments: [black, green, white] }, ['Black', 'Leaf Green', 'White']);
    await openMenuItem(page, 'Leaf Green');
    await expect(dialog(page)).toContainText('None of yours is close to this color.');
    await dialog(page).getByRole('searchbox').fill('whi');
    await expect(options(page)).toHaveCount(1);
    await expect(options(page)).toContainText('In use');
    await options(page).click();
    const use = dialog(page).getByTestId('use-replacement');
    await expect(use).toHaveText('Use White');
    await expect(use).toBeEnabled();
    await use.click();
    await expect(names(page)).toHaveText(['Black', 'White']);
});

test('@smoke the used plan is the compared one when the profile’s measurements stop applying', async ({
    page,
}) => {
    // Blue was added after the Stack Matrix was measured, so the other three keep its colors.
    const filaments = [...adaptiveMatrixFilaments, blue];
    const fingerprint = fingerprintAppearanceFilaments(adaptiveMatrixFilaments);
    await initAppStorage(page, {
        storage: {
            [STORAGE_KEYS.language]: 'en',
            [STORAGE_KEYS.printSettings]: { layerHeight: 0.04, slicerFirstLayerHeight: 0.1 },
            [STORAGE_KEYS.autoPaintLastProfileId]: 'measured',
            [STORAGE_KEYS.autoPaint]: {
                schemaVersion: 2,
                paintMode: 'autopaint',
                enhancedColorMatch: true,
                filaments,
            },
            [STORAGE_KEYS.autoPaintProfiles]: [
                {
                    id: 'measured',
                    name: 'Measured',
                    version: 3,
                    filaments,
                    appearance: {
                        ...createEmptyAppearanceProfile(),
                        stackMatrices: [adaptiveStackMatrixFixture(fingerprint)],
                    },
                    createdAt: 1,
                    updatedAt: 1,
                },
                {
                    id: 'shelf',
                    name: 'My shelf',
                    version: 3,
                    filaments: [fireRed],
                    createdAt: 1,
                    updatedAt: 1,
                },
            ],
        },
    });
    await page.goto('/app');
    // Half of the image is a color the matrix measured, which only its evidence predicts.
    const measuredColor = await makeRectsPngFile(page, 'measured.png', 40, 30, [
        [0, 0, 40, 30, '#64463c'],
        [0, 0, 40, 15, '#e03040'],
    ]);
    await page.getByTestId('image-file-input').setInputFiles(measuredColor);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await openMenuItem(page, 'Sky Blue');
    await options(page).filter({ hasText: 'Fire Red' }).click();
    await expect(side(page, 'now').getByRole('img', { name: 'Now' })).toBeVisible();
    await expect(side(page, 'then').getByRole('img', { name: 'With Fire Red' })).toBeVisible();
    const deltaE = (id: 'now' | 'then') => side(page, id).getByText(/^ΔE /).textContent();
    const compared = await deltaE('then');
    expect(compared).not.toBe(await deltaE('now'));
    await dialog(page).getByTestId('use-replacement').click();

    await openMenuItem(page, 'Fire Red');
    await expect(side(page, 'now').getByRole('img', { name: 'Now' })).toBeVisible();
    expect(await deltaE('now')).toBe(compared);
});
