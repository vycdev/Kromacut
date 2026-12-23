/**
 * Every browser-storage key Kromacut uses, in one place, for the app and its tests. The keys are a
 * user-data boundary: earlier releases wrote them, so a key is never renamed without a migration.
 * That is also why three styles are in use (`kromacut.`, `kromacut:`, and the bare `theme`).
 *
 * This module imports nothing, so end-to-end specs can import it too.
 */
export const STORAGE_KEYS = {
    /** Auto-paint settings and the working filament list (`autoPaintStorage.ts`). */
    autoPaint: 'kromacut.autopaint.v1',
    /** Saved filament profiles, until they move to IndexedDB (`profileStorage.ts`). */
    autoPaintProfiles: 'kromacut.autopaint.profiles',
    autoPaintProfilesInIndexedDb: 'kromacut.autopaint.profilesInIndexedDB',
    autoPaintProfilesSource: 'kromacut.autopaint.profiles.source',
    autoPaintLastProfileId: 'kromacut.autopaint.lastProfileId',
    /** Filaments opened projects brought that are not in the library (`projectFilaments.ts`). */
    autoPaintProjectFilaments: 'kromacut.autopaint.projectFilaments.v1',
    /** Custom palettes and the checked palettes (`paletteManager.ts`). */
    palettes: 'kromacut.palettes',
    palettesUnreadable: 'kromacut.palettes.unreadable',
    palettesLastId: 'kromacut.palettes.lastId',
    palettesSelected: 'kromacut.palettes.selected',
    palettesSelectedIds: 'kromacut.palettes.selectedIds',
    /** Layer heights, pixel size and smoothing (`printSettingsStorage.ts`). */
    printSettings: 'kromacut:3d-print-settings',
    /** Saved print profiles (`printProfileStorage.ts`). */
    printProfiles: 'kromacut.printProfiles.v1',
    printProfilesUnreadable: 'kromacut.printProfiles.unreadable',
    cameraMode: 'kromacut:3d-camera-mode',
    previewRenderMode: 'kromacut:3d-preview-mode',
    previewColorMode: 'kromacut:3d-preview-color-mode',
    desktopSlicer: 'kromacut:desktop-slicer',
    autoPaintDiagnostics: 'kromacut:desktop-auto-paint-diagnostics',
    experimentalWasm: 'kromacut:experimental-wasm',
    notificationsEnabled: 'kromacut:notifications-enabled',
    updateCheckOnStartup: 'kromacut:update-check-on-startup',
    starPromptShown: 'kromacut:github-star-prompt-shown',
    hasLaunched: 'kromacut.has-launched.v1',
    /**
     * `languagePreferences.ts` keeps its own copy: that file is an input to the translated diagram
     * measurements (`scripts/diagram-inputs.mjs`), so editing it means measuring them again. A unit
     * test keeps the two equal.
     */
    language: 'kromacut.language.v1',
    imageColorsView: 'kromacut.ui.imageColors.v1',
    collapsedGroups: 'kromacut.ui.collapsedGroups.v1',
    resizeMode: 'kromacut.ui.resizeMode.v1',
    borderTool: 'kromacut.ui.borderTool.v1',
    roundEdgesTool: 'kromacut.ui.roundEdgesTool.v1',
    /** The colors last picked for the Two colors style (`imageStyles.ts`). */
    twoColorStyle: 'kromacut.ui.twoColorStyle.v1',
    /** Whether the 2D view draws lines between pixels when zoomed in. */
    pixelGrid: 'kromacut.ui.pixelGrid.v1',
    /** What shows behind the 2D image, once chosen (`canvasBackground.ts`). */
    canvasBackground: 'kromacut.ui.canvasBackground.v1',
    /** How tall the picture is on phones, once set by hand (`phonePreviewHeight.ts`). */
    phonePreviewHeight: 'kromacut.ui.phonePreviewHeight.v1',
    /** Whether the 2D view shows the image's histogram. */
    histogram: 'kromacut.ui.histogram.v1',
    /** Order of the Colors list in Results. */
    resultsColorSort: 'kromacut.ui.resultsColorSort.v1',
    /** Order of the Projects page (`projectSort.ts`). */
    projectSort: 'kromacut.ui.projectSort.v1',
    /** Whether the 2D image shows beside the 3D model. */
    modelImage: 'kromacut.ui.modelImage.v1',
    /** How fast Play layers runs. */
    playSpeed: 'kromacut.ui.playSpeed.v1',
    /** What a saved picture of the 3D view shows. */
    pictureOptions: 'kromacut.ui.pictureOptions.v1',
    /** The colors last used in any color picker (`recentColors.ts`). */
    recentColors: 'kromacut.ui.recentColors.v1',
    /** Set in this tab's sessionStorage while a deletion of all data finishes (`storedData.ts`). */
    deleteStoredData: 'kromacut.deleteStoredData',
    theme: 'theme',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];
