import { useCallback, useEffect, useState } from 'react';
import type { MessageCode, PrintProfile, PrintProfileSettings } from '../types';
import {
    buildSettingsFromProfile,
    currentProfileSettings,
    parsePrintProfileFile,
    PRINT_PROFILE_EXTENSION,
    printProfileFile,
    samePrintProfile,
} from '../lib/printProfile';
import { loadPrintProfiles, savePrintProfiles } from '../lib/printProfileStorage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { deduplicateName } from '../lib/nameUtils';
import { messageCode } from '../lib/messageCode';
import { randomUuid } from '../lib/uuid';
import { safeFileStem } from '../lib/fileName';
import { saveBlobToFile } from './saveBlobToFile';
import { useBuildSettings } from './useBuildSettings';

/**
 * Saved print profiles (#330) and the one in use. The build settings hold the profile in use with
 * its values, so projects carry it; choosing one also sets the panel's layer heights and line
 * width, the way typing them does.
 */
export function usePrintProfiles() {
    const { settings, actions } = useBuildSettings();
    const { change } = actions;
    const [profiles, setProfiles] = useState(loadPrintProfiles);
    const [error, setError] = useState<MessageCode | null>(null);
    const chosen = settings.printProfile;
    const { layerHeight, slicerFirstLayerHeight, ditherLineWidth } = settings;

    // Another tab saved its list.
    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            if (event.key === STORAGE_KEYS.printProfiles || event.key === null) {
                setProfiles(loadPrintProfiles());
            }
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);

    /** The profile in use, with the panel's edits to the values it sets. */
    const active: PrintProfile | null = chosen && {
        ...chosen,
        settings: currentProfileSettings(chosen.settings, {
            layerHeight,
            slicerFirstLayerHeight,
            ditherLineWidth,
        }),
    };
    const saved = profiles.find(({ id }) => id === chosen?.id) ?? null;
    // A project can bring a profile this device does not have; saving keeps it here.
    const dirty = !!active && !samePrintProfile(active, saved);

    const apply = useCallback(
        (profile: PrintProfile | null) =>
            change({
                ...(profile ? buildSettingsFromProfile(profile.settings) : {}),
                printProfile: profile,
            }),
        [change]
    );
    /** Saves the list as `update` changes it, from what is stored now; false when it failed. */
    const store = useCallback((update: (list: PrintProfile[]) => PrintProfile[]) => {
        const next = update(loadPrintProfiles());
        const kept = savePrintProfiles(next);
        setError(kept ? null : messageCode('messages:printProfiles.saveFailed'));
        if (kept) setProfiles(next);
        return kept;
    }, []);

    /** Saves a new or changed profile and uses it; false when it could not be saved. */
    const save = (profile: PrintProfile): boolean => {
        const kept = store((list) => {
            const others = list.filter(({ id }) => id !== profile.id);
            const named = {
                ...profile,
                name: deduplicateName(
                    profile.name,
                    others.map(({ name }) => name)
                ),
            };
            return list.some(({ id }) => id === profile.id)
                ? list.map((entry) => (entry.id === profile.id ? named : entry))
                : [...list, named];
        });
        if (!kept) return false;
        apply(loadPrintProfiles().find(({ id }) => id === profile.id) ?? profile);
        return true;
    };

    return {
        profiles,
        active,
        dirty,
        error,
        select: (id: string | null) => {
            setError(null);
            apply(profiles.find((profile) => profile.id === id) ?? null);
        },
        save,
        saveActive: () => active && save(active),
        create: (name: string, profileSettings: PrintProfileSettings) =>
            save({ id: randomUuid(), name, settings: profileSettings }),
        duplicate: () => active && save({ ...active, id: randomUuid() }),
        remove: () => {
            if (!chosen) return;
            if (store((list) => list.filter(({ id }) => id !== chosen.id))) apply(null);
        },
        importFile: async (file: File) => {
            try {
                const added = parsePrintProfileFile(await file.text()).map((profile) => ({
                    ...profile,
                    id: randomUuid(),
                }));
                const kept = store((list) =>
                    added.reduce(
                        (all, profile) => [
                            ...all,
                            {
                                ...profile,
                                name: deduplicateName(
                                    profile.name,
                                    all.map(({ name }) => name)
                                ),
                            },
                        ],
                        list
                    )
                );
                if (kept) apply(loadPrintProfiles().find(({ id }) => id === added[0].id) ?? null);
            } catch (failure) {
                setError(
                    failure instanceof Error && failure.message === 'version'
                        ? messageCode('messages:printProfiles.newerFile')
                        : messageCode('messages:printProfiles.invalidFile')
                );
            }
        },
        exportActive: async () => {
            if (!active) return;
            setError(null);
            try {
                await saveBlobToFile(
                    new Blob([printProfileFile([active])], { type: 'application/json' }),
                    {
                        defaultFileName: `${safeFileStem(active.name) || 'print-profile'}.${PRINT_PROFILE_EXTENSION}`,
                        extension: PRINT_PROFILE_EXTENSION,
                        filterName: messageCode('messages:files.printProfile'),
                    }
                );
            } catch (failure) {
                console.error('Print profile could not be exported', failure);
                setError(messageCode('messages:printProfiles.exportFailed'));
            }
        },
    };
}
