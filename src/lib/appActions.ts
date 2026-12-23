import { fold } from './docs/search.ts';

export type ActionGroup = 'project' | 'view' | 'tools' | 'goTo' | 'autoPaint' | 'help';

export type ActionNeed = 'image' | 'model' | 'view' | 'edit' | 'autoPaintModel' | 'results';

export interface AppAction {
    /** Translation key of its name, the same one the control itself uses. */
    label: string;
    /** What the name belongs to, a translation key shown before it: "Quick views: Top". */
    of?: string;
    group: ActionGroup;
    /** More translation keys it is found by. */
    keywords?: readonly string[];
    /** The workspace it lives in. */
    mode?: '2d' | '3d';
    /** Without it the action is listed, but cannot be chosen. A model or an edit needs an image. */
    needs?: ActionNeed;
    /** Controls to press first when the target is not on the page yet. */
    via?: readonly string[];
    /** A preview toolbar button, which can be in the toolbar's More tools menu instead. */
    inToolbar?: boolean;
    /** The collapsible card around the target, which is opened first. */
    card?: string;
    /**
     * CSS selector of the control, with `{key}` for a translated name. Without one, the action
     * goes to its card.
     */
    target?: string;
    /** The target is the button with this name, a translation key. */
    text?: string;
    /** Scroll to the target and focus it instead of pressing it. */
    show?: boolean;
    /** The target works although it is never drawn, such as a file field. */
    hidden?: boolean;
    keys?: string;
    /** `keys` go with Ctrl or Command. */
    command?: boolean;
}

const byId = (id: string) => `[data-testid="${id}"]`;
const preview = (key: string) => `workspace:previewActions.${key}`;
const SETTINGS_BUTTON = 'header button[aria-label="{common:settings.open}"]';
const AUTO_PAINT_TAB = '[role="tab"][id$="-trigger-autopaint"]';
const MANUAL_TAB = '[role="tab"][id$="-trigger-manual"]';

const HISTOGRAM = 'button[aria-label="{workspace:previewActions.histogram}"]';
const VIEW_MODEL = byId('preview-view-model');
const ZOOM_LEVEL = byId('canvas-zoom-value');

const imageTool = (key: string, testId: string, keys?: string): AppAction => ({
    label: preview(key),
    group: 'tools',
    mode: '2d',
    needs: 'image',
    inToolbar: true,
    target: byId(testId),
    keys,
});
const card = (label: string, id: string, mode: '2d' | '3d', needs?: ActionNeed): AppAction => ({
    label,
    group: 'goTo',
    mode,
    card: id,
    needs,
});
const autoPaintSetting = (label: string, testId: string): AppAction => ({
    label: `printing:${label}`,
    group: 'autoPaint',
    mode: '3d',
    via: [AUTO_PAINT_TAB],
    card: 'autopaint',
    target: byId(testId),
    show: true,
});
/** A control of the 3D view, which Results can cover. */
const modelControl = (key: string, testId: string, keys?: string): AppAction => ({
    label: `printing:threeDView.${key}`,
    group: 'view',
    mode: '3d',
    needs: 'model',
    via: [VIEW_MODEL],
    target: byId(testId),
    keys,
});
const projectItem = (key: string, needs?: ActionNeed, keys?: string): AppAction => ({
    label: `workspace:project.${key}`,
    group: 'project',
    needs,
    via: [byId('project-menu')],
    target: '[data-project-menu] button',
    text: `workspace:project.${key}`,
    keys,
    command: true,
});

/**
 * Everything the action search lists. Each one works through the control the app already has, so
 * it does exactly what a click there does, and stays unavailable when that control is.
 */
export const APP_ACTIONS: readonly AppAction[] = [
    projectItem('new'),
    projectItem('open', undefined, 'O'),
    projectItem('all'),
    projectItem('save', 'image', 'S'),
    {
        label: 'workspace:startScreen.chooseImage',
        group: 'project',
        target: byId('image-file-input'),
        hidden: true,
    },
    {
        label: preview('downloadImage'),
        group: 'project',
        mode: '2d',
        needs: 'image',
        keywords: [preview('downloadPng'), preview('copyImage')],
        inToolbar: true,
        target: 'button[aria-label="{workspace:previewActions.downloadImage}"]',
    },
    {
        label: 'printing:threeDControls.build3DModel',
        group: 'project',
        mode: '3d',
        needs: 'image',
        target: byId('build-3d-model'),
    },
    {
        label: preview('download3dModel'),
        group: 'project',
        keywords: [preview('downloadStl'), preview('download3mf'), preview('openInSlicer')],
        mode: '3d',
        needs: 'model',
        inToolbar: true,
        target: byId('download-3d-model'),
    },
    {
        label: preview('savePicture'),
        group: 'project',
        mode: '3d',
        needs: 'model',
        via: [VIEW_MODEL],
        inToolbar: true,
        target: byId('save-3d-picture'),
    },
    {
        label: 'workspace:modeTabs.image',
        group: 'view',
        keywords: ['workspace:modeTabs.2d'],
        mode: '2d',
    },
    {
        label: 'workspace:modeTabs.model',
        group: 'view',
        keywords: ['workspace:modeTabs.3d'],
        mode: '3d',
    },
    {
        label: 'printing:autoPaintResults.viewResults',
        group: 'view',
        mode: '3d',
        needs: 'results',
        target: byId('preview-view-results'),
    },
    {
        label: 'workspace:canvasPreview.fit',
        group: 'view',
        mode: '2d',
        needs: 'image',
        // The smallest phones have it in the zoom menu only.
        via: [ZOOM_LEVEL],
        target: `${byId('canvas-zoom-fit')}, ${byId('canvas-zoom-fit-item')}`,
        keys: '0',
    },
    {
        label: 'workspace:shortcuts.actualSize',
        group: 'view',
        mode: '2d',
        needs: 'image',
        via: [ZOOM_LEVEL],
        target: byId('canvas-zoom-100'),
        keys: '1',
    },
    {
        label: 'workspace:canvasPreview.pixelGrid',
        group: 'view',
        mode: '2d',
        needs: 'image',
        via: [ZOOM_LEVEL],
        target: byId('pixel-grid-switch'),
        show: true,
    },
    {
        // Of the image or the model, whichever shows.
        label: 'printing:threeDView.fullScreen',
        group: 'view',
        needs: 'view',
        via: [VIEW_MODEL],
        target: `${byId('full-screen-canvas')}, ${byId('full-screen-3d-view')}`,
    },
    {
        label: 'workspace:actionSearch.compareOriginal',
        group: 'view',
        mode: '2d',
        needs: 'edit',
        target: byId('canvas-compare'),
    },
    { ...imageTool('histogram', ''), group: 'view', target: HISTOGRAM },
    {
        ...imageTool('background', 'canvas-background-trigger'),
        group: 'view',
        keywords: ['checkerboard', 'white', 'black', 'plain'].map(preview),
    },
    {
        label: preview('3dPreviewView'),
        group: 'view',
        keywords: ['colorAccurate', 'shaded', 'transparent', 'wireframe'].map(preview),
        mode: '3d',
        needs: 'image',
        via: [VIEW_MODEL],
        inToolbar: true,
        target: byId('preview-render-mode-trigger'),
    },
    {
        label: preview('reliefHeight'),
        of: preview('3dPreviewView'),
        group: 'view',
        mode: '3d',
        needs: 'image',
        via: [VIEW_MODEL, byId('preview-render-mode-trigger')],
        inToolbar: true,
        target: '[data-testid^="relief-scale-"][aria-pressed="true"]',
        show: true,
    },
    {
        label: preview('previewColors'),
        group: 'view',
        keywords: ['blendedColors', 'filamentColors'].map(preview),
        mode: '3d',
        needs: 'autoPaintModel',
        via: [VIEW_MODEL],
        inToolbar: true,
        target: byId('preview-color-mode-trigger'),
    },
    ...(['tilted', 'top', 'front', 'bottom'] as const).map((view, index) => ({
        ...modelControl(`view.${view}`, `3d-view-${view}`, String(index + 1)),
        of: 'printing:threeDView.quickViews',
    })),
    modelControl('fitView', 'fit-3d-view', 'F'),
    modelControl('playLayers', 'layer-preview-play'),
    modelControl('singleLayer', 'layer-preview-single'),
    imageTool('brush', 'touchup-tool-brush', 'B'),
    imageTool('eraser', 'touchup-tool-eraser', 'E'),
    imageTool('fill', 'touchup-tool-fill', 'G'),
    imageTool('text', 'touchup-tool-text', 'T'),
    imageTool('pickColorFromImage', 'touchup-tool-picker', 'I'),
    {
        ...imageTool('crop', '', 'C'),
        target: 'button[aria-label="{workspace:previewActions.crop}"]',
    },
    {
        ...imageTool('rotateFlip', 'turn-image-menu'),
        keywords: ['rotateLeft', 'rotateRight', 'flipHorizontal', 'flipVertical'].map(preview),
    },
    imageTool('border', 'shape-edge-tool-border'),
    imageTool('roundEdges', 'shape-edge-tool-round-edges'),
    imageTool('measure', 'touchup-tool-measure', 'R'),
    imageTool('markImportantArea', 'touchup-tool-mark', 'M'),
    {
        ...imageTool('undo', '', 'Z'),
        mode: undefined,
        command: true,
        target: 'button[aria-label="{workspace:previewActions.undo}"]',
    },
    {
        ...imageTool('redo', ''),
        mode: undefined,
        target: 'button[aria-label="{workspace:previewActions.redo}"]',
    },
    { ...imageTool('', 'history-menu'), label: 'workspace:history.title' },
    {
        ...imageTool('removeImage', ''),
        target: 'button[aria-label="{workspace:previewActions.removeImage}"]',
    },
    {
        label: 'workspace:threshold.title',
        group: 'tools',
        mode: '2d',
        needs: 'image',
        card: 'tools',
        target: byId('threshold-open'),
    },
    {
        label: 'workspace:nozzlePreview.title',
        group: 'tools',
        mode: '2d',
        needs: 'image',
        card: 'tools',
        target: byId('nozzle-preview-open'),
    },
    card('workspace:adjustmentsPanel.adjustments', 'adjustments', '2d', 'image'),
    {
        ...card('workspace:adjustmentsPanel.group.style', 'adjustments', '2d', 'image'),
        keywords: ['blackAndWhite', 'highContrast', 'sepia', 'warm', 'cool', 'twoColors'].map(
            (id) => `workspace:adjustmentsPanel.style.${id}`
        ),
        target: '[role="group"][aria-label="{workspace:adjustmentsPanel.group.style}"] button',
        show: true,
    },
    card('workspace:imageResizePanel.resizeImage', 'resize-image', '2d', 'image'),
    card('workspace:deditherPanel.dedither', 'dedither', '2d', 'image'),
    card('workspace:controlsPanel.quantizationSettings', 'quantization', '2d'),
    {
        ...card('workspace:controlsPanel.compareAlgorithms', 'quantization', '2d', 'image'),
        group: 'tools',
        target: byId('compare-algorithms'),
    },
    card('workspace:swatchesPanel.imageColors', 'image-colors', '2d', 'image'),
    {
        ...card('workspace:swatchesPanel.mergeSeveral', 'image-colors', '2d', 'image'),
        group: 'tools',
        target: byId('swatch-merge-several'),
    },
    {
        ...card('workspace:colorCleanup.title', 'image-colors', '2d', 'image'),
        target: byId('color-cleanup'),
        show: true,
    },
    card('printing:printSettingsCard.3DPrintSettings', 'print-settings', '3d'),
    {
        ...card('printing:printProfile.choose', 'print-settings', '3d'),
        target: byId('print-profile-select'),
        show: true,
    },
    {
        ...card('printing:printSettingsCard.filamentSwaps', 'print-settings', '3d'),
        target: byId('print-filament-swaps'),
        show: true,
    },
    { ...card('printing:autoPaintTab.autoPaint', 'autopaint', '3d'), via: [AUTO_PAINT_TAB] },
    {
        ...card('printing:threeDControls.colorSliceHeights', 'color-slice-heights', '3d'),
        keywords: [
            'printing:threeDControls.manual',
            'printing:threeDControls.layersPerColor',
            'printing:threeDControls.sortColors',
        ],
        via: [MANUAL_TAB],
    },
    {
        ...card('printing:threeDControls.printInstructions', 'print-instructions', '3d', 'image'),
        keywords: [
            'printing:printInstructions.colorSwapPlan',
            'printing:printInstructions.filamentEstimate',
        ],
    },
    {
        label: 'printing:filamentLibrary.title',
        group: 'autoPaint',
        mode: '3d',
        via: [AUTO_PAINT_TAB, byId('autopaint-profile-menu')],
        card: 'autopaint',
        target: byId('open-filament-library'),
    },
    autoPaintSetting('autoPaintTab.maxHeight', 'autopaint-max-height'),
    autoPaintSetting('autoPaintTab.enhancedColorMatching', 'autopaint-enhanced-color-match'),
    {
        ...autoPaintSetting('autoPaintTab.detail', ''),
        keywords: ['Shading', 'Closest', 'Dithering', 'Separation'].map(
            (mode) => `printing:autoPaintTab.detail${mode}`
        ),
        target: '#auto-paint-detail',
    },
    autoPaintSetting('autoPaintTab.flatPaint', 'autopaint-flat-paint'),
    autoPaintSetting('autoPaintTab.regionStacks', 'autopaint-region-stacks'),
    autoPaintSetting('multiHead.mode', 'autopaint-multi-head-mode'),
    autoPaintSetting('autoPaintTab.baseLayer', 'autopaint-base-select'),
    autoPaintSetting('autoPaintTab.hiddenMaterial', 'autopaint-filler-select'),
    {
        label: 'common:settings.open',
        group: 'help',
        // Not an action of its own: some browsers cannot offer the folder.
        keywords: ['common:settings.folder'],
        target: SETTINGS_BUTTON,
    },
    {
        label: 'common:settings.theme',
        group: 'help',
        keywords: ['common:settings.dark', 'common:settings.light'],
        via: [SETTINGS_BUTTON],
        target: '[role="group"][aria-label="{common:settings.theme}"] [aria-pressed="true"]',
        show: true,
    },
    {
        label: 'common:language.title',
        group: 'help',
        via: [SETTINGS_BUTTON],
        target: `[role="dialog"] ${byId('app-language')}`,
        show: true,
    },
    {
        label: 'common:yourData.title',
        group: 'help',
        via: [SETTINGS_BUTTON],
        target: byId('delete-stored-data'),
        show: true,
    },
    {
        label: 'workspace:shortcuts.title',
        group: 'help',
        target: byId('shortcuts-menu'),
        hidden: true,
        keys: '?',
    },
];

/**
 * Actions whose name, group or keywords hold every search term. Names come first, those that
 * start with the search before the others; equal matches keep their order.
 */
export function searchActions<T extends { name: string; also: string }>(
    actions: readonly T[],
    terms: readonly string[]
): T[] {
    const scored = actions.flatMap((action, order) => {
        const name = fold(action.name).text;
        const also = fold(action.also).text;
        if (!terms.every((term) => name.includes(term) || also.includes(term))) return [];
        const score = terms.reduce((sum, term) => {
            const at = name.indexOf(term);
            if (at < 0) return sum;
            return sum + (at === 0 ? 3 : /\s|-/.test(name[at - 1]) ? 2 : 1);
        }, 0);
        return [{ action, score, order }];
    });
    return scored.sort((a, b) => b.score - a.score || a.order - b.order).map((s) => s.action);
}
