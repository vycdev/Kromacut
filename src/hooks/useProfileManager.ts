import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Filament } from '../types';
import type { FinalPrintableStackSnapshot } from '../types/appearance';
import {
    buildPaletteProofRecord,
    completePaletteProofEvaluation,
    deletePaletteProof,
    deleteStackMatrixCalibration,
    reopenPaletteProofEvaluation,
    setPaletteTargetResponse,
    upsertPaletteProofRecord,
    upsertStackMatrixCalibration,
    type PaletteProofRecord,
    type PaletteTargetResponse,
    type StackMatrixCalibrationV1,
} from '../lib/appearanceProfile';
import type { PaletteProofSpec } from '../lib/paletteProof';
import {
    type AutoPaintProfile,
    loadProfiles,
    saveProfilesToStorage,
    createProfile,
    overwriteProfile,
    renameProfile,
    deleteProfile as deleteProfileFromList,
    importProfiles,
    parseProfileFile,
    parseHueForgeCSV,
    exportProfileBlob,
    profileFileName,
    loadLastProfileId,
    saveLastProfileId,
    profileFilamentsEqual,
    buildProfileExportSnapshot,
} from '../lib/profileManager';
import { deduplicateName } from '../lib/nameUtils';
import { saveBlobToFile } from './saveBlobToFile';
import {
    profileStorageDegraded,
    subscribeToProfileSaveFailures,
    subscribeToStoredProfileChanges,
} from '../lib/profileStorage';

const PROFILE_STORAGE_FAILURE_MESSAGE =
    'Profile changes could not be saved. Existing profiles and selection were left unchanged; free browser storage and try again.';
const PROFILE_BACKGROUND_SAVE_FAILURE_MESSAGE =
    'Recent profile changes could not be stored and will be lost when Kromacut closes. Export your profiles to keep them, then free browser storage.';
const PROFILE_STORAGE_DEGRADED_MESSAGE =
    'Your saved profiles could not be loaded this time, so the list may look empty. Restart Kromacut to get them back; profiles saved now are kept beside them.';
// Warnings about stored data stay until something replaces them.
const PERSISTENT_FEEDBACK = new Set([
    PROFILE_BACKGROUND_SAVE_FAILURE_MESSAGE,
    PROFILE_STORAGE_DEGRADED_MESSAGE,
]);

export interface UseProfileManagerOptions {
    /** Current filament list (used for save/export operations). */
    filaments: Filament[];
    /** Setter to replace the filament list when loading a profile. */
    setFilaments: (filaments: Filament[]) => void;
    /** App-owned editor state also defers incoming desktop files. */
    showSaveNewPopover: boolean;
    setShowSaveNewPopover: (open: boolean) => void;
    showRenamePopover: boolean;
    setShowRenamePopover: (open: boolean) => void;
}

export function useProfileManager({
    filaments,
    setFilaments,
    showSaveNewPopover,
    setShowSaveNewPopover,
    showRenamePopover,
    setShowRenamePopover,
}: UseProfileManagerOptions) {
    const [initialState] = useState(() => {
        const loadedProfiles = loadProfiles();
        const lastId = loadLastProfileId();
        // Built-in templates moved to the community catalog. A selection that pointed at one
        // finds nothing here, and the working filaments stay as they were.
        const activeProfile = lastId ? loadedProfiles.find((p) => p.id === lastId) : null;
        return {
            profiles: loadedProfiles,
            activeProfileId: activeProfile ? activeProfile.id : null,
            initialFilaments: activeProfile
                ? activeProfile.filaments.map((f) => ({ ...f }))
                : undefined,
        };
    });

    const [profiles, setProfilesState] = useState<AutoPaintProfile[]>(initialState.profiles);
    const profilesRef = useRef(profiles);
    // Successful writes update the import snapshot synchronously, before React renders.
    // A delayed FileReader must merge with every profile saved since its read began.
    const setProfiles = useCallback((updated: AutoPaintProfile[]) => {
        profilesRef.current = updated;
        setProfilesState(updated);
    }, []);
    const [activeProfileId, setActiveProfileId] = useState<string | null>(
        initialState.activeProfileId
    );
    const [saveProfileName, setSaveProfileName] = useState('');
    const [renameProfileName, setRenameProfileName] = useState('');
    const [importFeedback, setImportFeedback] = useState<string | null>(null);
    const importInputRef = useRef<HTMLInputElement>(null);
    // Dirty state: detect if current filaments differ from the active profile's
    const isDirty = useMemo(() => {
        if (!activeProfileId) return false;
        const active = profiles.find((p) => p.id === activeProfileId);
        if (!active) return false;
        return !profileFilamentsEqual(active.filaments, filaments);
    }, [activeProfileId, profiles, filaments]);
    const activeProfile = useMemo(
        () => profiles.find((profile) => profile.id === activeProfileId),
        [activeProfileId, profiles]
    );
    const persistAndCommit = useCallback(
        (updated: AutoPaintProfile[], onCommitted?: () => void) => {
            if (!saveProfilesToStorage(updated)) {
                setImportFeedback(PROFILE_STORAGE_FAILURE_MESSAGE);
                return;
            }
            setProfiles(updated);
            onCommitted?.();
            setImportFeedback(null);
        },
        [setProfiles]
    );

    // Save New: always creates a new profile
    const handleSaveNewProfile = useCallback(
        (name: string) => {
            if (!name.trim()) return;
            const newProfile = createProfile(name, filaments);
            const updated = [...profilesRef.current, newProfile];
            persistAndCommit(updated, () => {
                setActiveProfileId(newProfile.id);
                saveLastProfileId(newProfile.id);
                setShowSaveNewPopover(false);
                setSaveProfileName('');
            });
        },
        [filaments, persistAndCommit, setShowSaveNewPopover]
    );

    // Save (overwrite): updates existing profile in-place
    const handleOverwriteProfile = useCallback(() => {
        if (!activeProfileId) return;
        const updated = overwriteProfile(profilesRef.current, activeProfileId, filaments);
        persistAndCommit(updated);
    }, [activeProfileId, filaments, persistAndCommit]);

    const handleRenameProfile = useCallback(
        (name: string) => {
            if (!activeProfileId || !name.trim()) return;
            const updated = renameProfile(profilesRef.current, activeProfileId, name);
            persistAndCommit(updated, () => {
                setShowRenamePopover(false);
            });
        },
        [activeProfileId, persistAndCommit, setShowRenamePopover]
    );

    const handleLoadProfile = useCallback(
        (id: string) => {
            const profile = profiles.find((p) => p.id === id);
            if (!profile) return;
            setActiveProfileId(id);
            saveLastProfileId(id);
            setFilaments(profile.filaments.map((f) => ({ ...f })));
        },
        [profiles, setFilaments]
    );

    const handleDeleteProfile = useCallback(
        (id: string) => {
            const updated = deleteProfileFromList(profilesRef.current, id);
            persistAndCommit(updated, () => {
                if (activeProfileId === id) {
                    setActiveProfileId(null);
                    saveLastProfileId(null);
                }
            });
        },
        [activeProfileId, persistAndCommit]
    );

    const handleExportProfile = useCallback(async () => {
        const active = activeProfile;
        const profile = buildProfileExportSnapshot(active, filaments, isDirty);

        try {
            const saved = await saveBlobToFile(exportProfileBlob(profile), {
                defaultFileName: profileFileName(profile.name),
                extension: 'kfil',
                filterName: 'Filament profile',
            });
            if (!saved) return;
            setImportFeedback(null);
            if (active && isDirty) {
                setImportFeedback(
                    'Exported unsaved filament edits as a new profile without incompatible calibration evidence.'
                );
            }
        } catch (error) {
            console.error('Filament profile export failed', error);
            setImportFeedback('Could not export the filament profile. Please try saving again.');
        }
    }, [filaments, activeProfile, isDirty]);

    const mutateActiveAppearance = useCallback(
        <T,>(
            messages: {
                missing: string;
                dirty: string;
                storage: string;
                requireAppearance?: boolean;
                verifyFilaments?: string;
            },
            transform: (owner: AutoPaintProfile) => {
                appearance: AutoPaintProfile['appearance'];
                result: T;
            }
        ): T => {
            // Another tab may have replaced or removed the profile before React
            // renders the updated list. Never apply evidence to a stale snapshot.
            const owner = profilesRef.current.find((profile) => profile.id === activeProfileId);
            if (!activeProfile || !owner || (messages.requireAppearance && !owner.appearance)) {
                throw new Error(messages.missing);
            }
            if (isDirty) throw new Error(messages.dirty);
            if (!profileFilamentsEqual(owner.filaments, activeProfile.filaments)) {
                throw new Error(messages.verifyFilaments ?? messages.missing);
            }
            const { appearance, result } = transform(owner);
            const updated = profilesRef.current.map((profile) =>
                profile.id === activeProfileId
                    ? { ...profile, appearance, updatedAt: Date.now() }
                    : profile
            );
            if (!saveProfilesToStorage(updated)) throw new Error(messages.storage);
            setProfiles(updated);
            return result;
        },
        [activeProfile, activeProfileId, isDirty, setProfiles]
    );

    const handleRegisterPaletteProof = useCallback(
        (snapshot: FinalPrintableStackSnapshot, proof: PaletteProofSpec): PaletteProofRecord =>
            mutateActiveAppearance(
                {
                    missing: 'Save a named filament profile before tracking a Palette Proof',
                    dirty: 'Save or overwrite the edited filament profile before tracking a Palette Proof',
                    verifyFilaments: 'Palette Proof does not match the final printable stack',
                    storage: 'Not enough browser storage to retain this Palette Proof',
                },
                (owner) => {
                    const record = buildPaletteProofRecord(owner.filaments, snapshot, proof);
                    return {
                        appearance: upsertPaletteProofRecord(owner.appearance, record),
                        result: record,
                    };
                }
            ),
        [mutateActiveAppearance]
    );

    const handleSetPaletteTargetResponse = useCallback(
        (proofId: string, column: number, response: PaletteTargetResponse | null) =>
            mutateActiveAppearance(
                {
                    missing: 'Load the filament profile that owns this Palette Proof',
                    dirty: 'Save or revert filament edits before recording proof results',
                    storage: 'Could not persist Palette Proof results',
                },
                (owner) => ({
                    appearance: setPaletteTargetResponse(owner.appearance, proofId, column, response),
                    result: undefined,
                })
            ),
        [mutateActiveAppearance]
    );

    const handleCompletePaletteProofEvaluation = useCallback(
        (proofId: string) =>
            mutateActiveAppearance(
                {
                    missing: 'Load the filament profile that owns this Palette Proof',
                    dirty: 'Save or revert filament edits before completing proof results',
                    storage: 'Could not persist Palette Proof completion',
                    requireAppearance: true,
                },
                (owner) => ({
                    appearance: completePaletteProofEvaluation(owner.appearance!, proofId),
                    result: undefined,
                })
            ),
        [mutateActiveAppearance]
    );

    const handleReopenPaletteProofEvaluation = useCallback(
        (proofId: string) =>
            mutateActiveAppearance(
                {
                    missing: 'Load the filament profile that owns this Palette Proof',
                    dirty: 'Save or revert filament edits before editing proof results',
                    storage: 'Could not persist the reopened Palette Proof',
                    requireAppearance: true,
                },
                (owner) => ({
                    appearance: reopenPaletteProofEvaluation(owner.appearance!, proofId),
                    result: undefined,
                })
            ),
        [mutateActiveAppearance]
    );

    const handleDeletePaletteProof = useCallback(
        (proofId: string) =>
            mutateActiveAppearance(
                {
                    missing: 'Load the filament profile that owns this Palette Proof',
                    dirty: 'Save or revert filament edits before deleting this proof',
                    storage: 'Could not persist Palette Proof deletion',
                    requireAppearance: true,
                },
                (owner) => ({
                    appearance: deletePaletteProof(owner.appearance!, proofId),
                    result: undefined,
                })
            ),
        [mutateActiveAppearance]
    );

    const handleUpsertStackMatrixCalibration = useCallback(
        (record: StackMatrixCalibrationV1) =>
            mutateActiveAppearance(
                {
                    missing: 'Save a named filament profile before creating a Stack Matrix',
                    dirty: 'Save or overwrite the edited filament profile before creating a Stack Matrix',
                    verifyFilaments: 'Load the filament profile that owns this Stack Matrix',
                    storage: 'Not enough browser storage to retain this Stack Matrix',
                },
                (owner) => ({
                    appearance: upsertStackMatrixCalibration(owner.appearance, record),
                    result: undefined,
                })
            ),
        [mutateActiveAppearance]
    );

    const handleDeleteStackMatrixCalibration = useCallback(
        (matrixId: string) =>
            mutateActiveAppearance(
                {
                    missing: 'Load the filament profile that owns this Stack Matrix',
                    dirty: 'Save or revert filament edits before deleting this Stack Matrix',
                    storage: 'Could not persist Stack Matrix deletion',
                    requireAppearance: true,
                },
                (owner) => ({
                    appearance: deleteStackMatrixCalibration(owner.appearance!, matrixId),
                    result: undefined,
                })
            ),
        [mutateActiveAppearance]
    );

    const importText = useCallback(
        (content: string, fileName: string, selectExisting = false): boolean => {
            const text = content.replace(/^\uFEFF/, '');
            const isCSV = /\.(csv|tsv)$/i.test(fileName);
            const profileName = fileName.replace(/\.(csv|tsv)$/i, '') || 'HueForge Import';
            const incoming = isCSV ? parseHueForgeCSV(text, profileName) : parseProfileFile(text);
            if (!incoming) {
                setImportFeedback('Invalid profile file');
                return false;
            }
            const result = importProfiles(profilesRef.current, incoming);
            if (result.imported.length > 0) {
                if (!saveProfilesToStorage(result.profiles)) {
                    setImportFeedback(
                        'Import could not be saved. Existing profiles were left unchanged; free browser storage and try again.'
                    );
                    return false;
                }
                setProfiles(result.profiles);
            }

            // Build feedback message
            const parts: string[] = [];
            if (result.imported.length > 0) parts.push(`${result.imported.length} imported`);
            if (result.overwritten.length > 0)
                parts.push(`${result.overwritten.length} overwritten`);
            if (result.skipped.length > 0)
                parts.push(`${result.skipped.length} skipped (duplicates)`);
            if (result.renamed.length > 0) parts.push(`${result.renamed.length} renamed`);
            setImportFeedback(parts.join(', ') || 'No profiles found');

            // A later entry in a batch may overwrite the first accepted profile.
            // Select its final saved version, not the earlier resolved object.
            const firstId = (selectExisting ? result.resolved : result.imported)[0]?.id;
            const first = result.profiles.find((profile) => profile.id === firstId);
            if (first) {
                setActiveProfileId(first.id);
                saveLastProfileId(first.id);
                setFilaments(first.filaments.map((f) => ({ ...f })));
            }
            return result.resolved.length > 0;
        },
        [setProfiles, setFilaments]
    );

    /**
     * Save a profile downloaded from the community catalog as the user's own copy and select
     * it. Downloading the same profile again selects the copy already saved.
     */
    const importCommunityProfile = useCallback(
        (profile: AutoPaintProfile, estimated: boolean): boolean => {
            if (!importText(JSON.stringify(profile), `${profile.name}.kfil`, true)) return false;
            setImportFeedback(
                estimated
                    ? `Loaded ${profile.name} — hiding distances are estimated from color. Calibrate before printing.`
                    : `Downloaded ${profile.name} to your profiles.`
            );
            return true;
        },
        [importText]
    );

    const handleImportFile = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => importText(reader.result as string, file.name);
            reader.onerror = () => setImportFeedback('Invalid profile file');
            reader.readAsText(file);
            e.target.value = '';
        },
        [importText]
    );

    useEffect(
        () =>
            subscribeToProfileSaveFailures(() =>
                setImportFeedback(PROFILE_BACKGROUND_SAVE_FAILURE_MESSAGE)
            ),
        []
    );
    // Another tab's save must be the base for this panel's next save.
    useEffect(() => {
        const unsubscribe = subscribeToStoredProfileChanges(() => setProfiles(loadProfiles()));
        // A refresh may have landed between the first render and this subscription.
        const latest = loadProfiles();
        if (latest !== profilesRef.current) setProfiles(latest);
        return unsubscribe;
    }, [setProfiles]);
    useEffect(() => {
        if (profileStorageDegraded()) setImportFeedback(PROFILE_STORAGE_DEGRADED_MESSAGE);
    }, []);

    // Clear import feedback after a few seconds
    useEffect(() => {
        if (!importFeedback || PERSISTENT_FEEDBACK.has(importFeedback)) return;
        const timer = setTimeout(() => setImportFeedback(null), 4000);
        return () => clearTimeout(timer);
    }, [importFeedback]);

    useEffect(() => {
        if (!showRenamePopover) return;
        const active = activeProfileId ? profiles.find((p) => p.id === activeProfileId) : null;
        setRenameProfileName(active?.name ?? '');
    }, [activeProfileId, profiles, showRenamePopover]);

    // Prefill Save New with a "(copy)" name forked from the active profile.
    useEffect(() => {
        if (!showSaveNewPopover) return;
        const active = activeProfileId ? profiles.find((p) => p.id === activeProfileId) : null;
        setSaveProfileName(
            active
                ? deduplicateName(
                      `${active.name} (copy)`,
                      profiles.map((p) => p.name)
                  )
                : ''
        );
    }, [activeProfileId, profiles, showSaveNewPopover]);

    return {
        profiles,
        activeProfileId,
        appearance: isDirty ? undefined : activeProfile?.appearance,
        isDirty,
        showSaveNewPopover,
        setShowSaveNewPopover,
        saveProfileName,
        setSaveProfileName,
        showRenamePopover,
        setShowRenamePopover,
        renameProfileName,
        setRenameProfileName,
        importFeedback,
        importInputRef,
        initialFilaments: initialState.initialFilaments,
        handleSaveNewProfile,
        handleOverwriteProfile,
        handleRenameProfile,
        handleLoadProfile,
        handleDeleteProfile,
        handleExportProfile,
        handleImportFile,
        importText,
        importCommunityProfile,
        handleRegisterPaletteProof,
        handleSetPaletteTargetResponse,
        handleCompletePaletteProofEvaluation,
        handleReopenPaletteProofEvaluation,
        handleDeletePaletteProof,
        handleUpsertStackMatrixCalibration,
        handleDeleteStackMatrixCalibration,
    };
}

export type ProfileManagerState = ReturnType<typeof useProfileManager>;
