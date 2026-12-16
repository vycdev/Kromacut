import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CustomPalette } from '../types';
import type { Palette } from '../data/palettes';
import { ALL_BUILTIN_PALETTES } from '../data/palettes';
import { saveBlobToFile } from './saveBlobToFile';
import {
    loadCustomPalettes,
    saveCustomPalettes,
    createCustomPalette,
    updateCustomPalette,
    deleteCustomPalette as deleteFromList,
    importCustomPalettes,
    parseCustomPaletteFile,
    exportCustomPaletteBlob,
    customPaletteFileName,
    loadSelectedPaletteIds,
    saveSelectedPaletteIds,
    enabledColors,
    clonePalette,
} from '../lib/paletteManager';
import { samePaletteSelection } from '../lib/paletteSelection';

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

export type MergedPalette = Palette & { custom?: boolean; totalColors?: number };

/** Built-in palette ids are reserved — imported files can never claim them. */
const RESERVED_PALETTE_IDS = new Set(ALL_BUILTIN_PALETTES.map((p) => p.id));

const paletteStorageFailure = (action: string) =>
    `${action} could not be saved. Existing palettes were left unchanged; free browser storage and try again.`;

export function usePaletteManager() {
    const [customPalettes, setCustomPalettesState] = useState<CustomPalette[]>(() =>
        loadCustomPalettes(RESERVED_PALETTE_IDS)
    );
    const customPalettesRef = useRef(customPalettes);
    // Successful writes update the import snapshot synchronously, before React renders.
    // A delayed FileReader must merge with every palette saved since its read began.
    const setCustomPalettes = useCallback((updated: CustomPalette[]) => {
        customPalettesRef.current = updated;
        setCustomPalettesState(updated);
    }, []);
    const [importFeedback, setImportFeedback] = useState<string | null>(null);
    const importInputRef = useRef<HTMLInputElement>(null);

    // The checked palettes from localStorage; [] is Auto.
    const [selectedPaletteIds, setSelectedPaletteIdsState] =
        useState<string[]>(loadSelectedPaletteIds);
    // The palette that Edit, Clone, Export and Delete act on: the only checked palette, or 'auto'
    // when none or several are checked.
    const selectedPalette = selectedPaletteIds.length === 1 ? selectedPaletteIds[0] : 'auto';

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
        return [...ALL_BUILTIN_PALETTES, ...customs];
    }, [customPalettes]);

    const commitPalettes = useCallback(
        (updated: CustomPalette[], failureSubject: string, feedback: string | null = null) => {
            if (!saveCustomPalettes(updated)) {
                setImportFeedback(paletteStorageFailure(failureSubject));
                return false;
            }
            setCustomPalettes(updated);
            setImportFeedback(feedback);
            return true;
        },
        [setCustomPalettes]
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
            if (!commitPalettes([...customPalettes, newPal], 'The new palette')) return false;
            if (select) setSelectedPalette(newPal.id);
            return true;
        },
        [customPalettes, commitPalettes, setSelectedPalette]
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
            commitPalettes(updateCustomPalette(customPalettes, id, patch), 'Palette changes');
        },
        [customPalettes, commitPalettes]
    );

    const handleClonePalette = useCallback(
        (id: string) => {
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
                        label: builtIn.label,
                        colors: builtIn.colors,
                        colorNames: builtIn.colorNames,
                    }
                  : undefined;
            if (!source || source.colors.length === 0) return;

            const clone = clonePalette(source, customPalettes);
            if (!clone) return;
            if (
                commitPalettes(
                    [...customPalettes, clone],
                    'The cloned palette',
                    `Cloned as "${clone.name}"`
                )
            ) {
                setSelectedPalette(clone.id);
            }
        },
        [customPalettes, commitPalettes, setSelectedPalette]
    );

    const handleDeletePalette = useCallback(
        (id: string) => {
            if (
                commitPalettes(deleteFromList(customPalettes, id), 'Palette deletion') &&
                selectedPaletteIds.includes(id)
            ) {
                setSelectedPaletteIds(selectedPaletteIds.filter((selected) => selected !== id));
            }
        },
        [customPalettes, selectedPaletteIds, commitPalettes, setSelectedPaletteIds]
    );

    /**
     * Save a palette downloaded from the community catalog and check it. It keeps its catalog
     * id unless the user already has a different palette under that id (an edited earlier
     * download), which is never overwritten: the download is then saved as a copy.
     */
    const importCommunityPalette = useCallback(
        (palette: CustomPalette): boolean => {
            const taken = customPalettesRef.current.some((saved) => saved.id === palette.id);
            const result = importCustomPalettes(
                customPalettesRef.current,
                [taken ? { ...palette, id: '' } : palette],
                RESERVED_PALETTE_IDS
            );
            if (result.imported.length > 0) {
                if (!saveCustomPalettes(result.palettes)) {
                    setImportFeedback(paletteStorageFailure('The palette import'));
                    return false;
                }
                setCustomPalettes(result.palettes);
            }
            const saved = result.resolved[0];
            if (!saved) return false;
            setSelectedPalette(saved.id);
            setImportFeedback(`Downloaded ${saved.name} to your palettes.`);
            return true;
        },
        [setCustomPalettes, setSelectedPalette]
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
                    filterName: 'Color palette',
                });
                if (saved) setImportFeedback(null);
            } catch (error) {
                console.error('Palette export failed', error);
                setImportFeedback('Could not export the palette. Please try saving again.');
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
                setImportFeedback('Invalid palette file');
                return false;
            }
            const stale = startedAt !== undefined && startedAt !== selectionGeneration.current;
            // A copy keeps the opened project's palette as it was saved.
            const incoming = stale
                ? parsed.map((palette) =>
                      projectPaletteIds.current.has(palette.id) ? { ...palette, id: '' } : palette
                  )
                : parsed;
            const result = importCustomPalettes(
                customPalettesRef.current,
                incoming,
                RESERVED_PALETTE_IDS
            );
            if (result.imported.length > 0) {
                if (!saveCustomPalettes(result.palettes)) {
                    setImportFeedback(paletteStorageFailure('The palette import'));
                    return false;
                }
                setCustomPalettes(result.palettes);
            }

            const parts: string[] = [];
            if (result.imported.length > 0) parts.push(`${result.imported.length} imported`);
            if (result.overwritten.length > 0)
                parts.push(`${result.overwritten.length} overwritten`);
            if (result.skipped.length > 0)
                parts.push(`${result.skipped.length} skipped (duplicates)`);
            if (result.renamed.length > 0) parts.push(`${result.renamed.length} renamed`);
            setImportFeedback(parts.join(', ') || 'No palettes found');

            // Auto-select the first imported palette
            const first = (selectExisting ? result.resolved : result.imported)[0];
            if (first && !stale) {
                setSelectedPalette(first.id);
            }
            return result.resolved.length > 0;
        },
        [setCustomPalettes, setSelectedPalette]
    );

    const handleImportFile = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            const startedAt = selectionGeneration.current;
            reader.onload = () => importText(reader.result as string, false, startedAt);
            reader.onerror = () => setImportFeedback('Invalid palette file');
            reader.readAsText(file);
            e.target.value = '';
        },
        [importText]
    );

    /**
     * Checks a project's palettes. Built-in and supplier palettes are referenced by ID. A custom
     * palette comes from the project's snapshot, imported as a new copy unless an identical one is
     * already in the library, so library palettes are never overwritten. A custom palette with no
     * snapshot is kept only if the library still has it. The selection is not saved as the
     * default until the user changes it.
     */
    const restoreProjectPalettes = useCallback(
        (ids: string[], snapshots: CustomPalette[]) => {
            selectionGeneration.current++;
            const kept = new Set<string>();
            let palettes = customPalettesRef.current;
            let changed = false;
            const checked: string[] = [];
            for (const id of ids) {
                if (RESERVED_PALETTE_IDS.has(id)) {
                    checked.push(id);
                    continue;
                }
                const snapshot = snapshots.find((palette) => palette.id === id);
                if (!snapshot) {
                    if (palettes.some((existing) => existing.id === id)) {
                        checked.push(id);
                        kept.add(id);
                    }
                    continue;
                }
                const result = importCustomPalettes(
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
            if (changed) setCustomPalettes(palettes);
            projectPaletteIds.current = kept;
            setSelectedPaletteIdsState([...new Set(checked)]);
        },
        [setCustomPalettes]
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
