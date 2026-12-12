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
import { persistProfilesBeforeCommit } from '../lib/profilePersistence';
import {
    profileStorageDegraded,
    subscribeToProfileSaveFailures,
    subscribeToStoredProfileChanges,
} from '../lib/profileStorage';
import { SNAPMAKER_U1, TEMPLATE_PROFILES, isTemplateProfileId } from '../data/supplierFilaments';
import { loadSnapmakerAppearance } from '../data/snapmakerU1';

/** Built-in template profile ids are reserved — imported files can never claim them. */
const RESERVED_PROFILE_IDS = new Set(TEMPLATE_PROFILES.map((p) => p.id));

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
        // Templates are selectable too, so the selection survives reloads
        const activeProfile = lastId
            ? [...loadedProfiles, ...TEMPLATE_PROFILES].find((p) => p.id === lastId)
            : null;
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
    // (templates included, so the badge nudges toward Save New after tweaking one)
    const isDirty = useMemo(() => {
        if (!activeProfileId) return false;
        const active = [...profiles, ...TEMPLATE_PROFILES].find((p) => p.id === activeProfileId);
        if (!active) return false;
        return !profileFilamentsEqual(active.filaments, filaments);
    }, [activeProfileId, profiles, filaments]);
    const activeProfile = useMemo(
        () => profiles.find((profile) => profile.id === activeProfileId),
        [activeProfileId, profiles]
    );
    // Only saved profiles own editable calibration records. A selected template
    // can supply prediction data without becoming a target for proof/matrix edits.
    const [snapmaker, setSnapmaker] = useState<AutoPaintProfile | null>();
    const wantsSnapmaker = activeProfileId === SNAPMAKER_U1.id;
    useEffect(() => {
        if (!wantsSnapmaker || snapmaker !== undefined) return;
        let current = true;
        loadSnapmakerAppearance().then(
            (appearance) => {
                if (current) setSnapmaker({ ...SNAPMAKER_U1, appearance });
            },
            () => {
                if (current) setSnapmaker(null);
            }
        );
        return () => {
            current = false;
        };
    }, [wantsSnapmaker, snapmaker]);
    const template = wantsSnapmaker
        ? snapmaker
        : TEMPLATE_PROFILES.find((p) => p.id === activeProfileId);
    const templateLoading = wantsSnapmaker && !isDirty && snapmaker === undefined;
    const templateFailed = wantsSnapmaker && !isDirty && snapmaker === null;
    // An unchanged copy must never silently drop its measurements.
    const templateUnavailable = templateLoading || templateFailed;
    // Saves build on the latest stored list, which a refresh from another tab can
    // update before React renders it; the rendered `profiles` may still be older.
    const latestActiveProfile = useCallback(
        () => profilesRef.current.find((profile) => profile.id === activeProfileId),
        [activeProfileId]
    );

    // Save New: always creates a new profile
    const handleSaveNewProfile = useCallback(
        (name: string) => {
            if (!name.trim() || templateUnavailable) return;
            const newProfile = createProfile(name, filaments, template ?? undefined);
            const updated = [...profilesRef.current, newProfile];
            if (
                !persistProfilesBeforeCommit(
                    updated,
                    saveProfilesToStorage,
                    (persistedProfiles) => {
                        setProfiles(persistedProfiles);
                        setActiveProfileId(newProfile.id);
                        saveLastProfileId(newProfile.id);
                        setShowSaveNewPopover(false);
                        setSaveProfileName('');
                        setImportFeedback(null);
                    }
                )
            ) {
                setImportFeedback(PROFILE_STORAGE_FAILURE_MESSAGE);
            }
        },
        [filaments, setProfiles, setShowSaveNewPopover, template, templateUnavailable]
    );

    // Save (overwrite): updates existing profile in-place (templates are read-only)
    const handleOverwriteProfile = useCallback(() => {
        if (!activeProfileId || isTemplateProfileId(activeProfileId)) return;
        const updated = overwriteProfile(profilesRef.current, activeProfileId, filaments);
        if (
            !persistProfilesBeforeCommit(updated, saveProfilesToStorage, (persistedProfiles) => {
                setProfiles(persistedProfiles);
                setImportFeedback(null);
            })
        ) {
            setImportFeedback(PROFILE_STORAGE_FAILURE_MESSAGE);
        }
    }, [activeProfileId, filaments, setProfiles]);

    const handleRenameProfile = useCallback(
        (name: string) => {
            if (!activeProfileId || isTemplateProfileId(activeProfileId) || !name.trim()) return;
            const updated = renameProfile(profilesRef.current, activeProfileId, name);
            if (
                !persistProfilesBeforeCommit(
                    updated,
                    saveProfilesToStorage,
                    (persistedProfiles) => {
                        setProfiles(persistedProfiles);
                        setShowRenamePopover(false);
                        setImportFeedback(null);
                    }
                )
            ) {
                setImportFeedback(PROFILE_STORAGE_FAILURE_MESSAGE);
            }
        },
        [activeProfileId, setProfiles, setShowRenamePopover]
    );

    const handleLoadProfile = useCallback(
        (id: string) => {
            const profile = [...profiles, ...TEMPLATE_PROFILES].find((p) => p.id === id);
            if (!profile) return;
            setActiveProfileId(id);
            saveLastProfileId(id);
            setFilaments(profile.filaments.map((f) => ({ ...f })));
            if (id === SNAPMAKER_U1.id) {
                if (snapmaker === null) setSnapmaker(undefined);
                setImportFeedback((message) =>
                    message && PERSISTENT_FEEDBACK.has(message) ? message : null
                );
            } else if (isTemplateProfileId(id)) {
                setImportFeedback(
                    `Loaded ${profile.name} — hiding distances are estimated from color. Calibrate before printing.`
                );
            }
        },
        [profiles, setFilaments, snapmaker]
    );

    const handleDeleteProfile = useCallback(
        (id: string) => {
            if (isTemplateProfileId(id)) return;
            const updated = deleteProfileFromList(profilesRef.current, id);
            if (
                !persistProfilesBeforeCommit(
                    updated,
                    saveProfilesToStorage,
                    (persistedProfiles) => {
                        setProfiles(persistedProfiles);
                        if (activeProfileId === id) {
                            setActiveProfileId(null);
                            saveLastProfileId(null);
                        }
                        setImportFeedback(null);
                    }
                )
            ) {
                setImportFeedback(PROFILE_STORAGE_FAILURE_MESSAGE);
            }
        },
        [activeProfileId, setProfiles]
    );

    const handleExportProfile = useCallback(async () => {
        if (templateUnavailable) return;
        const active = activeProfile ?? template ?? undefined;
        const profile = buildProfileExportSnapshot(active, filaments, isDirty);

        try {
            const saved = await saveBlobToFile(exportProfileBlob(profile), {
                defaultFileName: profileFileName(profile.name),
                extension: 'kfil',
                filterName: 'Filament profile',
            });
            if (!saved) return;
            setImportFeedback(null);
            if (active && !isTemplateProfileId(active.id) && isDirty) {
                setImportFeedback(
                    'Exported unsaved filament edits as a new profile without incompatible calibration evidence.'
                );
            }
        } catch (error) {
            console.error('Filament profile export failed', error);
            setImportFeedback('Could not export the filament profile. Please try saving again.');
        }
    }, [filaments, activeProfile, template, templateUnavailable, isDirty]);

    const handleRegisterPaletteProof = useCallback(
        (snapshot: FinalPrintableStackSnapshot, proof: PaletteProofSpec): PaletteProofRecord => {
            if (!activeProfileId || !activeProfile) {
                throw new Error('Save a named filament profile before tracking a Palette Proof');
            }
            if (isDirty) {
                throw new Error(
                    'Save or overwrite the edited filament profile before tracking a Palette Proof'
                );
            }
            // Export can finish after its dialog closes and another profile is imported.
            // Keep the captured owner, but merge into its latest saved data and list.
            const owner = profilesRef.current.find((profile) => profile.id === activeProfileId);
            if (!owner) {
                throw new Error('Save a named filament profile before tracking a Palette Proof');
            }
            if (!profileFilamentsEqual(owner.filaments, activeProfile.filaments)) {
                throw new Error('Palette Proof does not match the final printable stack');
            }
            const record = buildPaletteProofRecord(owner.filaments, snapshot, proof);
            const updated = profilesRef.current.map((profile) =>
                profile.id === activeProfileId
                    ? {
                          ...profile,
                          appearance: upsertPaletteProofRecord(profile.appearance, record),
                          updatedAt: Date.now(),
                      }
                    : profile
            );
            if (!saveProfilesToStorage(updated)) {
                throw new Error('Not enough browser storage to retain this Palette Proof');
            }
            setProfiles(updated);
            return record;
        },
        [activeProfile, activeProfileId, isDirty, setProfiles]
    );

    const handleSetPaletteTargetResponse = useCallback(
        (proofId: string, column: number, response: PaletteTargetResponse | null) => {
            if (!activeProfileId || !activeProfile) {
                throw new Error('Load the filament profile that owns this Palette Proof');
            }
            if (isDirty) {
                throw new Error('Save or revert filament edits before recording proof results');
            }
            const appearance = setPaletteTargetResponse(
                latestActiveProfile()?.appearance ?? activeProfile.appearance,
                proofId,
                column,
                response
            );
            const updated = profilesRef.current.map((profile) =>
                profile.id === activeProfileId
                    ? { ...profile, appearance, updatedAt: Date.now() }
                    : profile
            );
            if (!saveProfilesToStorage(updated)) {
                throw new Error('Could not persist Palette Proof results');
            }
            setProfiles(updated);
        },
        [activeProfile, activeProfileId, isDirty, latestActiveProfile, setProfiles]
    );

    const handleCompletePaletteProofEvaluation = useCallback(
        (proofId: string) => {
            if (!activeProfileId || !activeProfile?.appearance) {
                throw new Error('Load the filament profile that owns this Palette Proof');
            }
            if (isDirty) {
                throw new Error('Save or revert filament edits before completing proof results');
            }
            const appearance = completePaletteProofEvaluation(
                latestActiveProfile()?.appearance ?? activeProfile.appearance,
                proofId
            );
            const updated = profilesRef.current.map((profile) =>
                profile.id === activeProfileId
                    ? { ...profile, appearance, updatedAt: Date.now() }
                    : profile
            );
            if (!saveProfilesToStorage(updated)) {
                throw new Error('Could not persist Palette Proof completion');
            }
            setProfiles(updated);
        },
        [activeProfile, activeProfileId, isDirty, latestActiveProfile, setProfiles]
    );

    const handleReopenPaletteProofEvaluation = useCallback(
        (proofId: string) => {
            if (!activeProfileId || !activeProfile?.appearance) {
                throw new Error('Load the filament profile that owns this Palette Proof');
            }
            if (isDirty) {
                throw new Error('Save or revert filament edits before editing proof results');
            }
            const appearance = reopenPaletteProofEvaluation(
                latestActiveProfile()?.appearance ?? activeProfile.appearance,
                proofId
            );
            const updated = profilesRef.current.map((profile) =>
                profile.id === activeProfileId
                    ? { ...profile, appearance, updatedAt: Date.now() }
                    : profile
            );
            if (!saveProfilesToStorage(updated)) {
                throw new Error('Could not persist the reopened Palette Proof');
            }
            setProfiles(updated);
        },
        [activeProfile, activeProfileId, isDirty, latestActiveProfile, setProfiles]
    );

    const handleDeletePaletteProof = useCallback(
        (proofId: string) => {
            if (!activeProfileId || !activeProfile?.appearance) {
                throw new Error('Load the filament profile that owns this Palette Proof');
            }
            if (isDirty) {
                throw new Error('Save or revert filament edits before deleting this proof');
            }
            const appearance = deletePaletteProof(
                latestActiveProfile()?.appearance ?? activeProfile.appearance,
                proofId
            );
            const updated = profilesRef.current.map((profile) =>
                profile.id === activeProfileId
                    ? { ...profile, appearance, updatedAt: Date.now() }
                    : profile
            );
            if (!saveProfilesToStorage(updated)) {
                throw new Error('Could not persist Palette Proof deletion');
            }
            setProfiles(updated);
        },
        [activeProfile, activeProfileId, isDirty, latestActiveProfile, setProfiles]
    );

    const handleUpsertStackMatrixCalibration = useCallback(
        (record: StackMatrixCalibrationV1) => {
            if (!activeProfileId || !activeProfile) {
                throw new Error('Save a named filament profile before creating a Stack Matrix');
            }
            if (isDirty) {
                throw new Error(
                    'Save or overwrite the edited filament profile before creating a Stack Matrix'
                );
            }
            // Export finishes after its worker and file save: merge into the latest
            // saved list, which another tab or import may have changed meanwhile.
            const owner = profilesRef.current.find((profile) => profile.id === activeProfileId);
            if (!owner || !profileFilamentsEqual(owner.filaments, activeProfile.filaments)) {
                throw new Error('Load the filament profile that owns this Stack Matrix');
            }
            const appearance = upsertStackMatrixCalibration(owner.appearance, record);
            const updated = profilesRef.current.map((profile) =>
                profile.id === activeProfileId
                    ? { ...profile, appearance, updatedAt: Date.now() }
                    : profile
            );
            if (!saveProfilesToStorage(updated)) {
                throw new Error('Not enough browser storage to retain this Stack Matrix');
            }
            setProfiles(updated);
        },
        [activeProfile, activeProfileId, isDirty, setProfiles]
    );

    const handleDeleteStackMatrixCalibration = useCallback(
        (matrixId: string) => {
            if (!activeProfileId || !activeProfile?.appearance) {
                throw new Error('Load the filament profile that owns this Stack Matrix');
            }
            if (isDirty) {
                throw new Error('Save or revert filament edits before deleting this Stack Matrix');
            }
            const appearance = deleteStackMatrixCalibration(
                latestActiveProfile()?.appearance ?? activeProfile.appearance,
                matrixId
            );
            const updated = profilesRef.current.map((profile) =>
                profile.id === activeProfileId
                    ? { ...profile, appearance, updatedAt: Date.now() }
                    : profile
            );
            if (!saveProfilesToStorage(updated)) {
                throw new Error('Could not persist Stack Matrix deletion');
            }
            setProfiles(updated);
        },
        [activeProfile, activeProfileId, isDirty, latestActiveProfile, setProfiles]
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
            const result = importProfiles(profilesRef.current, incoming, RESERVED_PROFILE_IDS);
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

    // Prefill Save New with a "(copy)" name forked from the active profile or
    // template, so saving a tweaked template is a two-click operation.
    useEffect(() => {
        if (!showSaveNewPopover) return;
        const active = activeProfileId
            ? [...profiles, ...TEMPLATE_PROFILES].find((p) => p.id === activeProfileId)
            : null;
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
        appearance: isDirty ? undefined : (activeProfile ?? template)?.appearance,
        templateLoading,
        templateFailed,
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
        handleRegisterPaletteProof,
        handleSetPaletteTargetResponse,
        handleCompletePaletteProofEvaluation,
        handleReopenPaletteProofEvaluation,
        handleDeletePaletteProof,
        handleUpsertStackMatrixCalibration,
        handleDeleteStackMatrixCalibration,
    };
}
