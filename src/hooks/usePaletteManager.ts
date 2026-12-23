import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CustomPalette, MessageCode, RuntimeMessage } from '../types';
import type { MergedPalette } from '../types/workspace';
import type { Palette } from '../data/palettes';
import { ALL_BUILTIN_PALETTES, LEGACY_SUPPLIER_NAMES } from '../data/palettes';
import { SUPPLIER_PALETTE_PREFIX } from '../lib/reservedIds';
import { saveBlobToFile } from './saveBlobToFile';
import {
    loadCustomPalettes,
    saveCustomPalettes,
    createCustomPalette,
    updateCustomPalette,
    deleteCustomPalette as deleteFromList,
    importCustomPalettes,
    importSupplierPalette,
    keepCheckedPalettes,
    parseCustomPaletteFile,
    exportCustomPaletteBlob,
    customPaletteFileName,
    loadSelectedPaletteIds,
    saveSelectedPaletteIds,
    enabledColors,
    clonePalette,
} from '../lib/paletteManager';
import { samePaletteSelection } from '../lib/paletteSelection';
import { STORAGE_KEYS } from '../lib/storageKeys.ts';
import { messageCode } from '../lib/messageCode.ts';
import { importSummaryMessage } from '../lib/importSummary.ts';

/** Defined in src/types so components never import types from hooks. */
export type { MergedPalette };

/**
 * Convert a CustomPalette to the built-in Palette shape for the dropdown.
 * `colors`/`size` reflect only the enabled colors so chips, the color-count
 * target, and quantization stay in agreement; `totalColors` keeps the full
 * count for labels like "Name (5/8)".
 */
function toPalette(cp: CustomPalette): Palette & { custom: true; totalColors: number } {
    const disabled = new Set(cp.disabledColors ?? []);
    const enabled = enabledColors(cp);
    return {
        id: cp.id,
        label: cp.name,
        colors: enabled,
        size: enabled.length,
        custom: true,
        totalColors: cp.colors.length,
        // Downloaded supplier palettes stay grouped with their non-affiliation note.
        ...(cp.supplier ? { group: 'supplier' as const } : {}),
        ...(cp.colorNames ? { colorNames: cp.colorNames.filter((_, i) => !disabled.has(i)) } : {}),
    };
}

/** Built-in palette ids are reserved — imported files can never claim them. */
const RESERVED_PALETTE_IDS = new Set(ALL_BUILTIN_PALETTES.map((p) => p.id));

/** The palettes as stored now, with what another tab saved. */
const storedPalettes = () => loadCustomPalettes(RESERVED_PALETTE_IDS);

const INVALID_PALETTE_MESSAGE = messageCode('messages:palettes.invalid');
const IMPORT_SAVE_FAILED_MESSAGE = messageCode('messages:palettes.importSaveFailed');

export function usePaletteManager() {
    const [customPalettes, setCustomPalettes] = useState<CustomPalette[]>(storedPalettes);
    const [importFeedback, setImportFeedback] = useState<RuntimeMessage | null>(null);
    const importInputRef = useRef<HTMLInputElement>(null);

    // The checked palettes from localStorage; [] is Auto.
    const [selectedPaletteIds, setSelectedPaletteIdsState] =
        useState<string[]>(loadSelectedPaletteIds);

    const shown = useRef({ palettes: customPalettes, checked: selectedPaletteIds });
    useEffect(() => {
        shown.current = { palettes: customPalettes, checked: selectedPaletteIds };
    }, [customPalettes, selectedPaletteIds]);
    /** What every change starts from: the stored palettes, and checked ones another tab deleted. */
    const currentPalettes = useCallback(
        () => keepCheckedPalettes(storedPalettes(), shown.current.palettes, shown.current.checked),
        []
    );
    // Another tab saved its palettes.
    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            if (event.key === STORAGE_KEYS.palettes || event.key === null) {
                setCustomPalettes(currentPalettes());
            }
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, [currentPalettes]);
    // Keep an unavailable supplier checked until the user can download it or uncheck it.
    // These rows belong only to the picker. Never save an empty snapshot in the project or library.
    const missingSuppliers = useMemo(
        () =>
            selectedPaletteIds
                .filter(
                    (id) =>
                        id.startsWith(SUPPLIER_PALETTE_PREFIX) &&
                        !customPalettes.some((palette) => palette.id === id)
                )
                .map(
                    (id): MergedPalette => ({
                        id,
                        label: LEGACY_SUPPLIER_NAMES.get(id) ?? id,
                        group: 'supplier',
                        missing: true,
                        colors: [],
                        size: 0,
                    })
                ),
        [selectedPaletteIds, customPalettes]
    );
    // Edit, Clone, Export and Delete require exactly one available palette.
    const selectedPalette =
        selectedPaletteIds.length === 1 && !missingSuppliers.length
            ? selectedPaletteIds[0]
            : 'auto';

    const setSelectedPaletteIds = useCallback((ids: string[]) => {
        setSelectedPaletteIdsState(ids);
        saveSelectedPaletteIds(ids);
    }, []);

    /** Check only this palette ('auto' clears the selection). */
    const setSelectedPalette = useCallback(
        (id: string) => setSelectedPaletteIds(id === 'auto' ? [] : [id]),
        [setSelectedPaletteIds]
    );

    // Merge built-in + custom palettes for the dropdown
    const allPalettes: MergedPalette[] = useMemo(() => {
        const customs = customPalettes.map(toPalette);
        return [...ALL_BUILTIN_PALETTES, ...customs, ...missingSuppliers];
    }, [customPalettes, missingSuppliers]);

    const commitPalettes = useCallback(
        (
            updated: CustomPalette[],
            failure: MessageCode,
            feedback: RuntimeMessage | null = null
        ) => {
            if (!saveCustomPalettes(updated)) {
                setImportFeedback(failure);
                return false;
            }
            setCustomPalettes(updated);
            setImportFeedback(feedback);
            return true;
        },
        []
    );

    // ---- CRUD ----

    const handleCreatePalette = useCallback(
        (
            name: string,
            colors: string[],
            disabledColors?: number[],
            colorNames?: string[],
            /** select: false saves it without checking it, leaving the checked palettes as they are. */
            { select = true }: { select?: boolean } = {}
        ): boolean => {
            if (!name.trim() || colors.length === 0) return false;
            const newPal = createCustomPalette(name, colors, disabledColors, colorNames);
            if (
                !commitPalettes(
                    [...currentPalettes(), newPal],
                    messageCode('messages:palettes.newSaveFailed')
                )
            )
                return false;
            if (select) setSelectedPalette(newPal.id);
            return true;
        },
        [commitPalettes, currentPalettes, setSelectedPalette]
    );

    const handleUpdatePalette = useCallback(
        (
            id: string,
            patch: {
                name?: string;
                colors?: string[];
                disabledColors?: number[];
                colorNames?: string[];
            }
        ) => {
            commitPalettes(
                updateCustomPalette(currentPalettes(), id, patch),
                messageCode('messages:palettes.changesSaveFailed')
            );
        },
        [commitPalettes, currentPalettes]
    );

    /** `builtInName` is the name the app shows for a built-in palette; its copy starts from it. */
    const handleClonePalette = useCallback(
        (id: string, builtInName?: string) => {
            const cp = customPalettes.find((p) => p.id === id);
            const builtIn = cp ? undefined : ALL_BUILTIN_PALETTES.find((p) => p.id === id);
            const source = cp
                ? {
                      label: cp.name,
                      colors: cp.colors,
                      disabledColors: cp.disabledColors,
                      colorNames: cp.colorNames,
                  }
                : builtIn
                  ? {
                        label: builtInName ?? builtIn.label,
                        colors: builtIn.colors,
                        colorNames: builtIn.colorNames,
                    }
                  : undefined;
            if (!source || source.colors.length === 0) return;

            const current = currentPalettes();
            const clone = clonePalette(source, current);
            if (!clone) return;
            if (
                commitPalettes(
                    [...current, clone],
                    messageCode('messages:palettes.cloneSaveFailed'),
                    messageCode('messages:palettes.cloned', { name: clone.name })
                )
            ) {
                setSelectedPalette(clone.id);
            }
        },
        [customPalettes, commitPalettes, currentPalettes, setSelectedPalette]
    );

    const handleDeletePalette = useCallback(
        (id: string) => {
            if (
                commitPalettes(
                    deleteFromList(currentPalettes(), id),
                    messageCode('messages:palettes.deleteSaveFailed')
                ) &&
                selectedPaletteIds.includes(id)
            ) {
                setSelectedPaletteIds(selectedPaletteIds.filter((selected) => selected !== id));
            }
        },
        [selectedPaletteIds, commitPalettes, currentPalettes, setSelectedPaletteIds]
    );

    /** Save a palette downloaded from the community catalog and check it. */
    const importCommunityPalette = useCallback(
        (download: CustomPalette): boolean => {
            const result = importSupplierPalette(currentPalettes(), download, RESERVED_PALETTE_IDS);
            // A palette already listed is saved too, since another tab may have deleted it.
            const saved = result.resolved.length > 0 && saveCustomPalettes(result.palettes);
            if (result.imported.length > 0 && !saved) {
                setImportFeedback(IMPORT_SAVE_FAILED_MESSAGE);
                return false;
            }
            setCustomPalettes(result.palettes);
            const palette = result.resolved[0];
            if (!palette) return false;
            // Filling a gap in an open project must preserve its other checks and the user's default.
            if (!missingSuppliers.length) setSelectedPalette(palette.id);
            setImportFeedback(messageCode('messages:palettes.downloaded', { name: palette.name }));
            return true;
        },
        [currentPalettes, setSelectedPalette, missingSuppliers]
    );

    // ---- Import / Export ----

    const handleExportPalette = useCallback(
        async (id: string) => {
            const cp = customPalettes.find((p) => p.id === id);
            if (!cp) return;
            try {
                const saved = await saveBlobToFile(exportCustomPaletteBlob(cp), {
                    defaultFileName: customPaletteFileName(cp.name),
                    extension: 'kpal',
                    filterName: messageCode('messages:files.palette'),
                });
                if (saved) setImportFeedback(null);
            } catch (error) {
                console.error('Palette export failed', error);
                setImportFeedback(messageCode('messages:palettes.exportFailed'));
            }
        },
        [customPalettes]
    );

    // Opening a project bumps this. A palette file read that started earlier still imports,
    // but neither selects itself nor overwrites the palette the project selected.
    const selectionGeneration = useRef(0);
    const projectPaletteIds = useRef(new Set<string>());

    const importText = useCallback(
        (content: string, selectExisting = false, startedAt?: number): boolean => {
            const parsed = parseCustomPaletteFile(content.replace(/^\uFEFF/, ''));
            if (!parsed) {
                setImportFeedback(INVALID_PALETTE_MESSAGE);
                return false;
            }
            const stale = startedAt !== undefined && startedAt !== selectionGeneration.current;
            // A copy keeps the opened project's palette as it was saved.
            const incoming = stale
                ? parsed.map((palette) =>
                      projectPaletteIds.current.has(palette.id) ? { ...palette, id: '' } : palette
                  )
                : parsed;
            const result = importCustomPalettes(currentPalettes(), incoming, RESERVED_PALETTE_IDS);
            // A palette already listed is saved too, since another tab may have deleted it.
            const saved = result.resolved.length > 0 && saveCustomPalettes(result.palettes);
            if (result.imported.length > 0 && !saved) {
                setImportFeedback(IMPORT_SAVE_FAILED_MESSAGE);
                return false;
            }
            setCustomPalettes(result.palettes);

            setImportFeedback(importSummaryMessage(result, messageCode('messages:palettes.none')));

            // Auto-select the first imported palette
            const first = (selectExisting ? result.resolved : result.imported)[0];
            if (first && !stale && !missingSuppliers.some((p) => p.id === first.id)) {
                setSelectedPalette(first.id);
            }
            return result.resolved.length > 0;
        },
        [currentPalettes, setSelectedPalette, missingSuppliers]
    );

    const handleImportFile = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            const startedAt = selectionGeneration.current;
            reader.onload = () => importText(reader.result as string, false, startedAt);
            reader.onerror = () => setImportFeedback(INVALID_PALETTE_MESSAGE);
            reader.readAsText(file);
            e.target.value = '';
        },
        [importText]
    );

    /**
     * Checks a project's palettes. Built-in and supplier palettes are referenced by ID. A custom
     * palette comes from the project's snapshot, imported as a new copy unless an identical one is
     * already in the library, so library palettes are never overwritten; a supplier palette keeps its
     * catalog id when it is free (see importSupplierPalette). A custom palette with no
     * snapshot is kept only if the library still has it. The selection is not saved as the
     * default until the user changes it.
     */
    const restoreProjectPalettes = useCallback(
        (ids: string[], snapshots: CustomPalette[]) => {
            selectionGeneration.current++;
            const kept = new Set<string>();
            let palettes = currentPalettes();
            let changed = false;
            const checked: string[] = [];
            for (const id of ids) {
                if (RESERVED_PALETTE_IDS.has(id)) {
                    checked.push(id);
                    continue;
                }
                const snapshot = snapshots.find((palette) => palette.id === id);
                if (!snapshot) {
                    if (
                        id.startsWith(SUPPLIER_PALETTE_PREFIX) ||
                        palettes.some((existing) => existing.id === id)
                    ) {
                        checked.push(id);
                        kept.add(id);
                    }
                    continue;
                }
                const result = snapshot.supplier
                    ? importSupplierPalette(palettes, snapshot, RESERVED_PALETTE_IDS)
                    : importCustomPalettes(
                          palettes,
                          [{ ...snapshot, id: '' }],
                          RESERVED_PALETTE_IDS
                      );
                const selected = result.resolved[0];
                if (!selected) throw new Error('invalid');
                if (result.imported.length) {
                    palettes = result.palettes;
                    changed = true;
                }
                checked.push(selected.id);
                kept.add(selected.id);
            }
            if (changed && !saveCustomPalettes(palettes)) throw new Error('storage');
            setCustomPalettes(palettes);
            projectPaletteIds.current = kept;
            setSelectedPaletteIdsState([...new Set(checked)]);
        },
        [currentPalettes]
    );

    // Clear import feedback after a few seconds
    useEffect(() => {
        if (!importFeedback) return;
        const timer = setTimeout(() => setImportFeedback(null), 4000);
        return () => clearTimeout(timer);
    }, [importFeedback]);

    // Uncheck palettes that no longer exist, keeping the rest checked; none left is Auto.
    useEffect(() => {
        const available = selectedPaletteIds.filter((id) => allPalettes.some((p) => p.id === id));
        if (!samePaletteSelection(available, selectedPaletteIds)) {
            setSelectedPaletteIds(available);
        }
    }, [allPalettes, selectedPaletteIds, setSelectedPaletteIds]);

    return {
        customPalettes,
        allPalettes,
        missingSuppliers,
        selectedPalette,
        setSelectedPalette,
        selectedPaletteIds,
        setSelectedPaletteIds,
        restoreProjectPalettes,
        paletteSelectionGeneration: () => selectionGeneration.current,
        importFeedback,
        importInputRef,
        handleCreatePalette,
        handleUpdatePalette,
        handleClonePalette,
        handleDeletePalette,
        handleExportPalette,
        handleImportFile,
        importText,
        importCommunityPalette,
    };
}

export type PaletteManagerState = ReturnType<typeof usePaletteManager>;
