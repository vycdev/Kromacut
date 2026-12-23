import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyAppearanceProfile } from '../src/lib/appearanceProfile.ts';
import { PROFILES_STORAGE_KEY } from '../src/lib/profileStorage.ts';
import { testWithStorage } from './helpers/memoryStorage.ts';
import { withViteTestServer } from './helpers/viteModule.ts';

type Hooks = typeof import('../src/hooks/useProfileManager.ts');
type Profiles = typeof import('../src/lib/profileManager.ts');

testWithStorage(
    'stale proof and matrix callbacks reject removed or replaced profiles',
    async (storage) => {
        await withViteTestServer(async (server) => {
            const { useProfileManager } = (await server.ssrLoadModule(
                '/src/hooks/useProfileManager.ts'
            )) as Hooks;
            const profiles = (await server.ssrLoadModule('/src/lib/profileManager.ts')) as Profiles;
            const profile = profiles.createProfile('Test', [{ id: 'a', color: '#ffffff', td: 1 }]);
            profile.appearance = createEmptyAppearanceProfile();
            assert.ok(profiles.saveProfilesToStorage([profile]));
            profiles.saveLastProfileId(profile.id);

            // Keep this render's callbacks while the underlying list changes, just as
            // it does between a storage notification and the next React render.
            let manager!: ReturnType<Hooks['useProfileManager']>;
            function Probe() {
                manager = useProfileManager({
                    filaments: profile.filaments,
                    setFilaments: () => {},
                    followLibrary: () => {},
                    showSaveNewPopover: false,
                    setShowSaveNewPopover: () => {},
                    showRenamePopover: false,
                    setShowRenamePopover: () => {},
                });
                return null;
            }
            renderToStaticMarkup(createElement(Probe));
            assert.ok(manager.appearance);
            const checkRejected = () => {
                const before = storage.getItem(PROFILES_STORAGE_KEY);
                assert.throws(
                    () => manager.handleDeletePaletteProof('old'),
                    /Load the filament profile/
                );
                assert.throws(
                    () => manager.handleDeleteStackMatrixCalibration('old'),
                    /Load the filament profile/
                );
                assert.equal(storage.getItem(PROFILES_STORAGE_KEY), before);
            };
            assert.ok(
                manager.importText(
                    JSON.stringify({ ...profile, appearance: undefined }),
                    'replacement.kfil'
                )
            );
            assert.equal(profiles.loadProfiles()[0].appearance, undefined);
            checkRejected();
            assert.ok(
                manager.importText(
                    JSON.stringify({
                        ...profile,
                        filaments: [{ id: 'b', color: '#000000', td: 2 }],
                    }),
                    'different-filament.kfil'
                )
            );
            assert.equal(profiles.loadProfiles()[0].filaments[0].id, 'b');
            checkRejected();
            manager.handleDeleteProfile(profile.id);
            assert.deepEqual(profiles.loadProfiles(), []);
            checkRejected();
            assert.throws(
                () => manager.handleSetPaletteTargetResponse('old', 0, { response: 'none' }),
                /Load the filament profile/
            );
        });
    }
);
