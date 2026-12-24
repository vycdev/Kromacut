import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useReducer,
    useRef,
    useState,
} from 'react';
import type { BuildSettings, Filament } from '../types';
import {
    BUILD_SETTING_KEYS,
    STORED_BUILD_SETTING_KEYS,
    buildSettingsReducer,
    createBuildSettings,
    detailModeOf,
    detailModeSettings,
    type DetailMode,
} from '../lib/buildSettings';
import {
    loadAutoPaintPersisted,
    pickAutoPaintPersisted,
    sameAutoPaintPersisted,
    saveAutoPaintPersisted,
    type AutoPaintPersisted,
} from '../lib/autoPaintStorage';
import {
    loadPrintSettingsFromStorage,
    savePrintSettingsToStorage,
} from '../lib/printSettingsStorage';

type Setters = {
    [K in keyof BuildSettings as `set${Capitalize<K>}`]: (value: BuildSettings[K]) => void;
};

/** Stable functions that change the build settings. */
export interface BuildSettingsActions extends Setters {
    /** Sets several fields, with the panel's exclusions (`applyBuildSettingsChange`). */
    change: (changes: Partial<BuildSettings>) => void;
    /** The last profile's filaments, when 3D first opens without a saved working list. */
    loadStartupFilaments: (filaments: Filament[]) => void;
    /** The working filaments after a library edit another tab made and saved. */
    followLibrary: (filaments: Filament[]) => void;
    addFilamentWithProps: (props: Omit<Filament, 'id'>) => void;
    updateFilament: (id: string, updates: Partial<Omit<Filament, 'id'>>) => void;
    /** Removing the filler or base filament sets it back to Auto or None. */
    removeFilament: (id: string) => void;
    resetPrintSettings: () => void;
    /** Every setting at once, from an opened project. */
    replace: (settings: BuildSettings) => void;
}

/** The settings kept with the print settings instead of the Auto-paint ones. */
const PRINT_KEYS = [
    'layerHeight',
    'slicerFirstLayerHeight',
    'pixelSize',
    'smoothMeshingStrength',
    'filamentSwaps',
    'printProfile',
] as const;

export interface BuildSettingsStore {
    settings: BuildSettings;
    actions: BuildSettingsActions;
    /**
     * Whether the working filaments belong to a saved or in-session workspace, so the last
     * profile must not replace them (`shouldApplyInitialProfileFilaments`). Set by saved
     * settings, an opened project, and the 3D controls once they mount.
     */
    hasWorkingStateRef: { current: boolean };
    /** What `loadStartupFilaments` loaded: like saved settings, not a change the user made. */
    startupFilaments: Filament[] | null;
    /** Off while a project is open, whose settings leave the saved ones alone. */
    persistAutoPaint: boolean;
    /** The last change could not be saved: storage is full or blocked. The next change retries. */
    saveFailed: boolean;
}

export interface UseBuildSettingsStoreOptions {
    /** Save Auto-paint settings to local storage; off while a project is open. */
    persistAutoPaint: boolean;
    /** Save print settings to local storage; off until the 3D controls mount and while a project is open. */
    persistPrintSettings: boolean;
    /** Start from these settings instead of the saved ones (tests and previews). */
    initialSettings?: BuildSettings;
}

const newFilamentId = () => Math.random().toString(36).substring(2, 9);

const capitalize = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

/**
 * The one owner of the build settings, for `App`. Loads saved settings before the first render, so
 * saving never runs with defaults first, and saves them back as they change. Components read and
 * change them through `useBuildSettings`.
 */
export function useBuildSettingsStore({
    persistAutoPaint,
    persistPrintSettings,
    initialSettings,
}: UseBuildSettingsStoreOptions): BuildSettingsStore {
    const [initial] = useState(() => {
        if (initialSettings) return { saved: initialSettings, settings: initialSettings };
        const saved = loadAutoPaintPersisted();
        return {
            saved,
            settings: createBuildSettings(saved, loadPrintSettingsFromStorage()),
        };
    });
    const [settings, dispatch] = useReducer(buildSettingsReducer, initial.settings);
    const hasWorkingStateRef = useRef(initial.saved !== null);
    const [startupFilaments, setStartupFilaments] = useState<Filament[] | null>(null);
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    // Turning enhanced matching off clears the Detail choice, and the panel then hides it. Turning
    // it back on in the same session brings it back; otherwise it starts with Keep shading.
    const detailBeforeOffRef = useRef<DetailMode>('shading');

    const startupFilamentsRef = useRef<Filament[] | null>(null);
    const followedRef = useRef<Filament[] | null>(null);

    const actions = useMemo<BuildSettingsActions>(() => {
        const change = (changes: Partial<BuildSettings>) => dispatch({ type: 'change', changes });
        const setters = Object.fromEntries(
            BUILD_SETTING_KEYS.map((key) => [
                `set${capitalize(key)}`,
                (value: unknown) => change({ [key]: value }),
            ])
        ) as unknown as Setters;
        return {
            ...setters,
            change,
            setEnhancedColorMatch: (enhancedColorMatch) => {
                if (enhancedColorMatch === settingsRef.current.enhancedColorMatch) return;
                if (enhancedColorMatch) {
                    // A project can have dithering or separation on without enhanced matching.
                    const current = detailModeOf(settingsRef.current);
                    const detail = current === 'closest' ? detailBeforeOffRef.current : current;
                    change({ enhancedColorMatch, ...detailModeSettings(detail) });
                    return;
                }
                detailBeforeOffRef.current = detailModeOf(settingsRef.current);
                change({ enhancedColorMatch });
            },
            setFilaments: (filaments) => dispatch({ type: 'setFilaments', filaments }),
            loadStartupFilaments: (filaments) => {
                startupFilamentsRef.current = filaments;
                setStartupFilaments(filaments);
                dispatch({ type: 'setFilaments', filaments });
            },
            followLibrary: (filaments) => {
                followedRef.current = filaments;
                dispatch({ type: 'setFilaments', filaments });
            },
            addFilamentWithProps: (props) =>
                dispatch({ type: 'addFilament', filament: { id: newFilamentId(), ...props } }),
            updateFilament: (id, updates) => dispatch({ type: 'updateFilament', id, updates }),
            removeFilament: (id) => dispatch({ type: 'removeFilament', id }),
            resetPrintSettings: () => dispatch({ type: 'resetPrintSettings' }),
            replace: (next) => {
                hasWorkingStateRef.current = true;
                detailBeforeOffRef.current = 'shading';
                dispatch({ type: 'replace', settings: next });
            },
        };
    }, []);

    const [autoPaintSaveFailed, setAutoPaintSaveFailed] = useState(false);
    const [printSaveFailed, setPrintSaveFailed] = useState(false);
    /**
     * Whether any of `keys` changed since the page loaded. The settings it started with are saved
     * again on load, and failing that loses nothing. Neither do filaments that a profile or the
     * library also keeps.
     */
    const changedSinceLoad = useCallback(
        (keys: readonly (keyof BuildSettings)[]) => {
            const current = settingsRef.current;
            const kept = [startupFilamentsRef.current, followedRef.current];
            return keys.some(
                (key) =>
                    current[key] !== initial.settings[key] &&
                    !(key === 'filaments' && kept.includes(current.filaments))
            );
        },
        [initial]
    );

    // Avoid serializing filament profiles when nothing saved has changed. After a failed save the
    // two differ, and the next change tries again.
    const storedAutoPaintRef = useRef<AutoPaintPersisted | null>(null);
    const lastAutoPaintRef = useRef<AutoPaintPersisted | null>(null);
    useEffect(() => {
        if (!persistAutoPaint) {
            storedAutoPaintRef.current = lastAutoPaintRef.current = null;
            setAutoPaintSaveFailed(false);
            return;
        }
        const stored = storedAutoPaintRef.current;
        if (stored && sameAutoPaintPersisted(stored, settings)) {
            lastAutoPaintRef.current = stored;
            setAutoPaintSaveFailed(false);
            return;
        }
        const previous = lastAutoPaintRef.current;
        const saved = pickAutoPaintPersisted(settings);
        // The tab that edited the library saved the edit. This tab's settings can be older than
        // the stored ones, so following along must not replace them.
        const { filaments } = settings;
        lastAutoPaintRef.current = saved;
        if (
            previous &&
            filaments === followedRef.current &&
            filaments !== previous.filaments &&
            sameAutoPaintPersisted({ ...previous, filaments }, settings)
        ) {
            if (stored === previous) storedAutoPaintRef.current = saved;
            return;
        }
        const succeeded = saveAutoPaintPersisted(saved);
        if (succeeded) storedAutoPaintRef.current = saved;
        const lost = stored
            ? filaments !== startupFilamentsRef.current ||
              !sameAutoPaintPersisted({ ...stored, filaments }, settings)
            : changedSinceLoad(STORED_BUILD_SETTING_KEYS);
        setAutoPaintSaveFailed(!succeeded && lost);
    }, [persistAutoPaint, settings, changedSinceLoad]);

    const storedPrintRef = useRef<BuildSettings | null>(null);
    useEffect(() => {
        if (!persistPrintSettings) {
            storedPrintRef.current = null;
            setPrintSaveFailed(false);
            return;
        }
        const stored = storedPrintRef.current;
        if (stored && PRINT_KEYS.every((key) => stored[key] === settings[key])) {
            setPrintSaveFailed(false);
            return;
        }
        const {
            layerHeight,
            slicerFirstLayerHeight,
            pixelSize,
            smoothMeshingStrength,
            filamentSwaps,
            printProfile,
        } = settings;
        const succeeded = savePrintSettingsToStorage({
            layerHeight,
            slicerFirstLayerHeight,
            pixelSize,
            smoothMeshingStrength,
            filamentSwaps,
            printProfile,
        });
        if (succeeded) storedPrintRef.current = settings;
        setPrintSaveFailed(!succeeded && (stored !== null || changedSinceLoad(PRINT_KEYS)));
    }, [persistPrintSettings, settings, changedSinceLoad]);

    const saveFailed = autoPaintSaveFailed || printSaveFailed;
    return useMemo(
        () => ({
            settings,
            actions,
            hasWorkingStateRef,
            startupFilaments,
            persistAutoPaint,
            saveFailed,
        }),
        [settings, actions, startupFilaments, persistAutoPaint, saveFailed]
    );
}

export const BuildSettingsContext = createContext<BuildSettingsStore | null>(null);

/** The build settings store `App` provides. */
export function useBuildSettings(): BuildSettingsStore {
    const store = useContext(BuildSettingsContext);
    if (!store) throw new Error('useBuildSettings needs a BuildSettingsContext provider');
    return store;
}
