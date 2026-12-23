/** Right-pane views in 3D mode: the built model, the Auto-paint Results report or kept results. */
export type PreviewPaneView = 'model' | 'results' | 'compare';

/** Element ids of the right-pane panels, referenced by the view switch's tabs. */
export const PREVIEW_PANE_IDS: Record<PreviewPaneView, string> = {
    model: 'preview-pane-model',
    results: 'preview-pane-results',
    compare: 'preview-pane-compare',
};

/** Element ids of the view switch's tabs, which label the panels. */
export const PREVIEW_TAB_IDS: Record<PreviewPaneView, string> = {
    model: 'preview-tab-model',
    results: 'preview-tab-results',
    compare: 'preview-tab-compare',
};

/** Element id of the color separation breakdown in the Results report's Details section. */
export const RESULTS_SEPARATION_ID = 'autopaint-results-color-separation';
