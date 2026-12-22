import { fold } from './docs/search.ts';

export type ActionGroup = 'project' | 'view' | 'tools' | 'goTo' | 'autoPaint' | 'help';

export interface AppAction {
    /** Translation key of its name, the same one the control itself uses. */
    label: string;
    group: ActionGroup;
    /** More translation keys it is found by. */
    keywords?: readonly string[];
    /** The workspace it lives in. */
    mode?: '2d' | '3d';
    needsImage?: boolean;
    /** Controls to press first when the target is not on the page yet. */
    via?: readonly string[];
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

const imageTool = (key: string, testId: string, keys?: string): AppAction => ({
    label: preview(key),
    group: 'tools',
    mode: '2d',
    needsImage: true,
    target: byId(testId),
    keys,
});
const card = (label: string, id: string, mode: '2d' | '3d', needsImage = false): AppAction => ({
    label,
    group: 'goTo',
    mode,
    card: id,
    needsImage,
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
const projectItem = (key: string, needsImage = false, keys?: string): AppAction => ({
    label: `workspace:project.${key}`,
    group: 'project',
    needsImage,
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
    projectItem('open', false, 'O'),
    projectItem('all'),
    projectItem('save', true, 'S'),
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
        needsImage: true,
        target: 'button[aria-label="{workspace:previewActions.downloadImage}"]',
    },
    {
        label: 'printing:threeDControls.build3DModel',
        group: 'project',
        mode: '3d',
        needsImage: true,
        target: byId('build-3d-model'),
    },
    {
        label: preview('download3dModel'),
        group: 'project',
        keywords: [preview('downloadStl'), preview('download3mf'), preview('openInSlicer')],
        mode: '3d',
        needsImage: true,
        target: byId('download-3d-model'),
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
        needsImage: true,
        target: byId('preview-view-results'),
    },
    {
        label: 'workspace:canvasPreview.fit',
        group: 'view',
        mode: '2d',
        needsImage: true,
        target: byId('canvas-zoom-fit'),
        keys: '0',
    },
    {
        label: preview('3dPreviewView'),
        group: 'view',
        keywords: ['colorAccurate', 'shaded', 'transparent', 'wireframe'].map(preview),
        mode: '3d',
        needsImage: true,
        via: [byId('preview-view-model')],
        target: byId('preview-render-mode-trigger'),
    },
    {
        label: preview('previewColors'),
        group: 'view',
        keywords: ['blendedColors', 'filamentColors'].map(preview),
        mode: '3d',
        needsImage: true,
        via: [byId('preview-view-model')],
        target: byId('preview-color-mode-trigger'),
    },
    imageTool('brush', 'touchup-tool-brush', 'B'),
    imageTool('eraser', 'touchup-tool-eraser', 'E'),
    imageTool('fill', 'touchup-tool-fill', 'G'),
    imageTool('text', 'touchup-tool-text', 'T'),
    imageTool('pickColorFromImage', 'touchup-tool-picker', 'I'),
    {
        ...imageTool('crop', '', 'C'),
        target: 'button[aria-label="{workspace:previewActions.crop}"]',
    },
    imageTool('border', 'shape-edge-tool-border'),
    imageTool('roundEdges', 'shape-edge-tool-round-edges'),
    {
        label: 'workspace:threshold.title',
        group: 'tools',
        mode: '2d',
        needsImage: true,
        card: 'tools',
        target: byId('threshold-open'),
    },
    {
        label: 'workspace:nozzlePreview.title',
        group: 'tools',
        mode: '2d',
        needsImage: true,
        card: 'tools',
        target: byId('nozzle-preview-open'),
    },
    card('workspace:adjustmentsPanel.adjustments', 'adjustments', '2d', true),
    {
        ...card('workspace:adjustmentsPanel.group.style', 'adjustments', '2d', true),
        keywords: ['blackAndWhite', 'highContrast', 'sepia', 'warm', 'cool', 'twoColors'].map(
            (id) => `workspace:adjustmentsPanel.style.${id}`
        ),
        target: '[role="group"][aria-label="{workspace:adjustmentsPanel.group.style}"] button',
        show: true,
    },
    card('workspace:imageResizePanel.resizeImage', 'resize-image', '2d', true),
    card('workspace:deditherPanel.dedither', 'dedither', '2d', true),
    card('workspace:controlsPanel.quantizationSettings', 'quantization', '2d'),
    card('workspace:swatchesPanel.imageColors', 'image-colors', '2d', true),
    {
        ...card('workspace:colorCleanup.title', 'image-colors', '2d', true),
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
        keywords: ['printing:threeDControls.manual'],
        via: [MANUAL_TAB],
    },
    card('printing:threeDControls.printInstructions', 'print-instructions', '3d', true),
    autoPaintSetting('autoPaintTab.maxHeight', 'autopaint-max-height'),
    autoPaintSetting('autoPaintTab.enhancedColorMatching', 'autopaint-enhanced-color-match'),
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
