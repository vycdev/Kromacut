import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Filament, RuntimeMessage } from '../types';
import {
    appearanceHasEvidence,
    createProfile,
    exportProfileBlob,
    importableFilaments,
    isNewerBuildProfile,
    lastFilamentLibrary,
    loadFilamentLibrary,
    parseHueForgeCSV,
    parseProfileFile,
    profileFileName,
    saveFilamentLibrary,
    saveProfilesToStorage,
    type AutoPaintProfile,
} from '../lib/profileManager';
import {
    applyLibraryEdit,
    applyLibraryEdits,
    editLibraryFilament,
    filamentKey,
    findLibraryFilament,
    sameFilament,
    withFilaments,
    withLibrarySlicerSettings,
    type FilamentIdentity,
    type LibraryFilament,
} from '../lib/filamentLibrary';
import { subscribeToStoredProfileChanges } from '../lib/profileStorage';
import { loadAutoPaintPersisted, updateStoredFilaments } from '../lib/autoPaintStorage';
import { estimateHidingDistanceFromColor } from '../lib/colorUtils';
import { filamentDisplayName } from '../lib/filamentNames';
import { deduplicateName } from '../lib/nameUtils';
import { messageCode } from '../lib/messageCode.ts';
import { dismissProjectFilaments, loadProjectFilaments } from '../lib/projectFilaments.ts';
import { randomUuid } from '../lib/uuid.ts';
import { saveBlobToFile } from './saveBlobToFile';

const NEW_FILAMENT_COLOR = '#808080';

interface UseFilamentLibraryOptions {
    profiles: AutoPaintProfile[];
    /** The saved list as the latest save left it, before React renders it. */
    profilesRef: RefObject<AutoPaintProfile[]>;
    setProfiles: (profiles: AutoPaintProfile[]) => void;
    activeProfile: AutoPaintProfile | undefined;
    /** The working filaments, saved in a profile or not. */
    filaments: Filament[];
    setFilaments: (filaments: Filament[]) => void;
    followLibrary: (filaments: Filament[]) => void;
}

/**
 * Brings another tab's library edits to the working filaments while the 3D controls, which
 * otherwise do that, are not open.
 */
export function useLibraryEditsWithoutControls(
    controlsOpen: boolean,
    filaments: Filament[],
    followLibrary: (filaments: Filament[]) => void
) {
    const filamentsRef = useRef(filaments);
    filamentsRef.current = filaments;
    useEffect(() => {
        if (controlsOpen) return;
        // What the first edit is compared with.
        loadFilamentLibrary();
        return subscribeToStoredProfileChanges(() => {
            const before = lastFilamentLibrary();
            const working = applyLibraryEdits(filamentsRef.current, before, loadFilamentLibrary());
            if (working !== filamentsRef.current) followLibrary(working);
        });
    }, [controlsOpen, followLibrary]);
}

/**
 * The shared filament library. Every filament in a saved profile or the working list has an
 * entry, and an edit here reaches all of them; their hiding distances and calibration stay
 * their own. Filaments an opened project brought stay out until the user keeps them: the
 * library lists what they have.
 */
export function useFilamentLibrary({
    profiles,
    profilesRef,
    setProfiles,
    activeProfile,
    filaments,
    setFilaments,
    followLibrary,
}: UseFilamentLibraryOptions) {
    const [library, setLibraryState] = useState(loadFilamentLibrary);
    const libraryRef = useRef(library);
    const setLibrary = useCallback((next: LibraryFilament[]) => {
        libraryRef.current = next;
        setLibraryState(next);
    }, []);
    const filamentsRef = useRef(filaments);
    filamentsRef.current = filaments;
    const activeProfileRef = useRef(activeProfile);
    activeProfileRef.current = activeProfile;
    const [feedback, setFeedback] = useState<RuntimeMessage | null>(null);
    /** The filament created last, until the library closes. */
    const newIdRef = useRef<string | null>(null);

    /** Saves the library, with profiles it changed, and shows both once stored. */
    const commit = useCallback(
        (next: LibraryFilament[], nextProfiles?: AutoPaintProfile[]): boolean => {
            const saved = nextProfiles
                ? saveProfilesToStorage(nextProfiles, next)
                : saveFilamentLibrary(next);
            if (!saved) {
                setFeedback(messageCode('messages:library.saveFailed'));
                return false;
            }
            setLibrary(next);
            if (nextProfiles) setProfiles(nextProfiles);
            setFeedback(null);
            return true;
        },
        [setLibrary, setProfiles]
    );

    /** Filaments entries must not be taken for: an opened project's can lack an entry. */
    const unlistedFilaments = () => [
        ...filamentsRef.current,
        ...(loadAutoPaintPersisted()?.filaments ?? []),
    ];

    const [fromProject, setFromProject] = useState(loadProjectFilaments);
    /** Working filaments an opened project brought that have no entry; one of each. */
    const missing = useMemo(() => {
        const project = new Set(fromProject.keys);
        return filaments.filter(
            (filament, index) =>
                project.has(filamentKey(filament)) &&
                !findLibraryFilament(library, filament) &&
                filaments.findIndex((other) => sameFilament(other, filament)) === index
        );
    }, [fromProject, filaments, library]);

    useEffect(() => {
        const project = new Set(fromProject.keys);
        // Only an import gives an entry settings. A project, or a profile a newer build saved, can
        // still hold the ones an entry had before they were cleared.
        const next = withFilaments(
            libraryRef.current,
            [
                ...profiles.map((profile) => profile.filaments),
                filaments.filter((filament) => !project.has(filamentKey(filament))),
            ],
            false
        );
        if (next !== libraryRef.current) {
            setLibrary(next);
            // A failed save loses nothing: these entries come from the filaments again next time.
            saveFilamentLibrary(next, true);
        }
        // An older project or profile can hold slicer settings from before a library edit.
        const current = withLibrarySlicerSettings(filaments, next);
        if (current !== filaments) setFilaments(current);
        // `library` is here for settings an import just gave it.
    }, [profiles, filaments, library, fromProject, setLibrary, setFilaments]);

    // An opened project replaces the working list, but the saved one follows library edits too. Its
    // filaments need entries, so none is taken for a new filament. Mounting follows each opening.
    useEffect(() => {
        const project = new Set(loadProjectFilaments().keys);
        const stored = loadAutoPaintPersisted()?.filaments ?? [];
        const next = withFilaments(
            libraryRef.current,
            [stored.filter((filament) => !project.has(filamentKey(filament)))],
            false
        );
        if (next === libraryRef.current) return;
        setLibrary(next);
        saveFilamentLibrary(next, true);
    }, [setLibrary]);

    /**
     * Another tab saved the library, together with the profiles just reloaded. Its edits reach
     * this tab's working filaments too, which would otherwise come back as entries of their own.
     */
    const reload = useCallback(() => {
        const next = loadFilamentLibrary();
        const working = applyLibraryEdits(filamentsRef.current, libraryRef.current, next);
        setLibrary(next);
        if (working !== filamentsRef.current) followLibrary(working);
    }, [setLibrary, followLibrary]);

    const edit = useCallback(
        (id: string, changes: Partial<Omit<LibraryFilament, 'id'>>) => {
            const before = libraryRef.current.find((entry) => entry.id === id);
            if (!before) return;
            const next = editLibraryFilament(
                libraryRef.current,
                id,
                changes,
                filamentDisplayName,
                unlistedFilaments()
            );
            const after = next.find((entry) => entry.id === id)!;
            const nextProfiles = profilesRef.current.map((profile) => {
                // This build cannot save such a profile without losing what it cannot read.
                if (isNewerBuildProfile(profile)) return profile;
                const edited = applyLibraryEdit(profile.filaments, before, after);
                return edited === profile.filaments
                    ? profile
                    : { ...profile, filaments: edited, updatedAt: Date.now() };
            });
            const changed = nextProfiles.some(
                (profile, index) => profile !== profilesRef.current[index]
            );
            if (!commit(next, changed ? nextProfiles : undefined)) return;
            updateStoredFilaments((stored) => applyLibraryEdit(stored, before, after));
            let working = applyLibraryEdit(filamentsRef.current, before, after);
            // A filament being created is in the working list already and still gets its values.
            if (id === newIdRef.current && before.td !== after.td) {
                working = working.map((filament) =>
                    sameFilament(filament, after) &&
                    !filament.calibration &&
                    filament.td === before.td
                        ? { ...filament, td: after.td }
                        : filament
                );
            }
            if (working !== filamentsRef.current) setFilaments(working);
        },
        [commit, profilesRef, setFilaments]
    );

    /** Adds the filament to the working list, or takes it out. */
    const setInProfile = useCallback(
        (filament: LibraryFilament, included: boolean) => {
            const working = filamentsRef.current;
            const others = working.filter((other) => !sameFilament(other, filament));
            if (!included) {
                if (others.length !== working.length) setFilaments(others);
                return;
            }
            if (others.length !== working.length) return;
            // Adding back a filament the saved profile has restores its calibration.
            const saved = activeProfileRef.current?.filaments.find(
                (other) =>
                    sameFilament(other, filament) && !working.some(({ id }) => id === other.id)
            );
            setFilaments([...working, saved ? { ...saved } : { ...filament, id: randomUuid() }]);
        },
        [setFilaments]
    );

    /** A new gray filament, already in the working list. Returns its id. */
    const add = useCallback((): string | null => {
        const entry: LibraryFilament = {
            id: randomUuid(),
            color: NEW_FILAMENT_COLOR,
            td: estimateHidingDistanceFromColor(NEW_FILAMENT_COLOR),
        };
        const known = [...libraryRef.current, ...unlistedFilaments()];
        if (known.some((filament) => sameFilament(filament, entry))) {
            entry.name = deduplicateName(
                filamentDisplayName(entry),
                known.map(filamentDisplayName)
            );
        }
        if (!commit([...libraryRef.current, entry])) return null;
        newIdRef.current = entry.id;
        setInProfile(entry, true);
        return entry.id;
    }, [commit, setInProfile]);

    /** The filament's entry, which a filament an opened project brought gets here. */
    const entryFor = useCallback(
        (filament: Filament): string | null => {
            const next = withFilaments(libraryRef.current, [[filament]], false);
            if (next !== libraryRef.current && !commit(next)) return null;
            return findLibraryFilament(next, filament)?.id ?? null;
        },
        [commit]
    );

    const duplicate = useCallback(
        (id: string): string | null => {
            const source = libraryRef.current.find((entry) => entry.id === id);
            if (!source) return null;
            const copy: LibraryFilament = {
                ...source,
                id: randomUuid(),
                name: deduplicateName(
                    `${filamentDisplayName(source)} (copy)`,
                    [...libraryRef.current, ...unlistedFilaments()].map(filamentDisplayName)
                ),
            };
            return commit([...libraryRef.current, copy]) ? copy.id : null;
        },
        [commit]
    );

    const remove = useCallback(
        (id: string) => commit(libraryRef.current.filter((entry) => entry.id !== id)),
        [commit]
    );

    /** Slicer settings from an imported profile, for entries without any. */
    const takeSettings = useCallback(
        (filaments: readonly Filament[]) => {
            const next = withFilaments(libraryRef.current, [filaments]);
            if (next !== libraryRef.current) commit(next);
        },
        [commit]
    );

    const importFile = useCallback(
        async (file: File) => {
            let incoming: AutoPaintProfile[] | null = null;
            try {
                const text = (await file.text()).replace(/^\uFEFF/, '');
                incoming = /\.(csv|tsv)$/i.test(file.name)
                    ? parseHueForgeCSV(text)
                    : parseProfileFile(text);
            } catch (error) {
                console.warn('Reading the filament file failed', error);
            }
            const found = importableFilaments(incoming ?? []);
            if (found.length === 0) {
                setFeedback(messageCode('messages:library.noFilaments'));
                return;
            }
            const next = withFilaments(libraryRef.current, [found]);
            const added = next.length - libraryRef.current.length;
            if (next !== libraryRef.current && !commit(next)) return;
            setFeedback(messageCode('messages:library.added', { count: added }));
        },
        [commit]
    );

    const exportFile = useCallback(async () => {
        const profile = createProfile('Filament library', libraryRef.current);
        try {
            await saveBlobToFile(exportProfileBlob(profile), {
                defaultFileName: profileFileName(profile.name),
                extension: 'kfil',
                filterName: messageCode('messages:files.profile'),
            });
        } catch (error) {
            console.error('Filament library export failed', error);
            setFeedback(messageCode('messages:profiles.exportFailed'));
        }
    }, []);

    const profilesByFilament = useMemo(() => {
        const byFilament = new Map<string, { id: string; name: string; measured: boolean }[]>();
        for (const profile of profiles) {
            const hasEvidence = appearanceHasEvidence(profile.appearance);
            for (const filament of profile.filaments) {
                const key = filamentKey(filament);
                const used = byFilament.get(key) ?? [];
                byFilament.set(key, used);
                const measured = hasEvidence || !!filament.calibration;
                const listed = used.find(({ id }) => id === profile.id);
                if (listed) listed.measured ||= measured;
                else used.push({ id: profile.id, name: profile.name, measured });
            }
        }
        return byFilament;
    }, [profiles]);
    /** Saved profiles with this filament, and whether a new color would turn off measurements. */
    const usage = useCallback(
        (filament: FilamentIdentity) => profilesByFilament.get(filamentKey(filament)) ?? [],
        [profilesByFilament]
    );

    return {
        library,
        libraryRef,
        feedback,
        /** The library closed: forget its messages and the filament just created. */
        finish: useCallback(() => {
            newIdRef.current = null;
            setFeedback(null);
        }, []),
        reload,
        takeSettings,
        edit,
        setInProfile,
        add,
        entryFor,
        missing,
        /** The missing filament to offer replacing, which takes filaments to replace it with. */
        offered:
            library.length > 0
                ? missing.find((filament) => !fromProject.dismissed.includes(filamentKey(filament)))
                : undefined,
        dismissMissing: useCallback(() => {
            dismissProjectFilaments(missing);
            setFromProject(({ keys, dismissed }) => ({
                keys,
                dismissed: [...dismissed, ...missing.map(filamentKey)],
            }));
        }, [missing]),
        duplicate,
        remove,
        importFile,
        exportFile,
        usage,
    };
}

export type FilamentLibraryState = Omit<
    ReturnType<typeof useFilamentLibrary>,
    'libraryRef' | 'reload' | 'takeSettings'
>;
