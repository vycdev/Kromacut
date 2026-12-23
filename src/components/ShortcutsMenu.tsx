import { Fragment, useEffect, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TOOL_KEYS } from '../hooks/useCanvasShortcuts';
import { FIT_MODEL_KEY, VIEW_KEYS } from '../hooks/useModelShortcuts';
import { isOverlayOpen, isTyping } from '../hooks/shortcutContext';
import { isApplePlatform } from '../lib/utils';

/** The ? button and the ? key: every keyboard shortcut in one list. */
export function ShortcutsMenu() {
    const { t } = useTranslation('workspace');
    const [open, setOpen] = useState(false);
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== '?' || event.defaultPrevented || event.isComposing) return;
            if (event.ctrlKey || event.metaKey || isTyping(event) || isOverlayOpen()) return;
            event.preventDefault();
            setOpen(true);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const apple = isApplePlatform();
    const command = apple ? '⌘' : 'Ctrl';
    type Rows = Array<[label: string, keys: string[]]>;
    const columns: Rows[] = [
        [
            [t('actionSearch.title'), [command, 'K']],
            [t('previewActions.undo'), [command, 'Z']],
            [t('previewActions.redo'), apple ? ['⇧', command, 'Z'] : [command, 'Y']],
            [t('project.save'), [command, 'S']],
            [t('project.open'), [command, 'O']],
            [t('shortcuts.paste'), [command, 'V']],
            [t('canvasPreview.zoom'), ['+', '-']],
            [t('shortcuts.actualSize'), ['1']],
            [t('shortcuts.fit'), ['0']],
            [t('shortcuts.moveImage'), [t('shortcuts.space')]],
        ],
        [
            [t('previewActions.brush'), [TOOL_KEYS.brush]],
            [t('previewActions.eraser'), [TOOL_KEYS.eraser]],
            [t('shortcuts.straightLine'), [apple ? '⇧' : 'Shift', t('shortcuts.click')]],
            [t('previewActions.fill'), [TOOL_KEYS.fill]],
            [t('previewActions.text'), [TOOL_KEYS.text]],
            [t('shortcuts.pickColor'), [TOOL_KEYS.picker]],
            [t('previewActions.measure'), [TOOL_KEYS.measure]],
            [t('previewActions.crop'), [TOOL_KEYS.crop]],
            [t('previewActions.markImportantArea'), [TOOL_KEYS.mark]],
            [t('shortcuts.toolSize'), ['[', ']']],
            [t('shortcuts.title'), ['?']],
        ],
    ];
    const modelColumns: Rows[] = [
        [
            [t('printing:threeDView.playLayers'), [t('shortcuts.space')]],
            [t('printing:threeDView.previousLayer'), ['←']],
            [t('printing:threeDView.nextLayer'), ['→']],
        ],
        [
            [t('printing:threeDView.quickViews'), Object.values(VIEW_KEYS)],
            [t('printing:threeDView.fitView'), [FIT_MODEL_KEY]],
        ],
    ];

    return (
        <Popover open={open} onOpenChange={setOpen}>
            {/* Phones have no room for the button, but a connected keyboard still has the ? key. */}
            <PopoverAnchor asChild>
                <span className="inline-flex h-8">
                    <PopoverTrigger asChild>
                        <Button
                            size="icon"
                            variant="ghost"
                            title={t('shortcuts.title')}
                            aria-label={t('shortcuts.title')}
                            aria-keyshortcuts="?"
                            data-testid="shortcuts-menu"
                            className="h-8 w-8 bg-transparent data-[state=open]:bg-accent max-sm:hidden"
                        >
                            <CircleHelp className="w-4 h-4" />
                        </Button>
                    </PopoverTrigger>
                </span>
            </PopoverAnchor>
            <PopoverContent
                align="end"
                sideOffset={12}
                collisionPadding={16}
                aria-label={t('shortcuts.title')}
                className="max-h-[var(--radix-popover-content-available-height)] w-[min(35rem,calc(100vw-2rem))] overflow-y-auto p-5 shadow-xl"
            >
                <h2 className="mb-3 text-sm font-semibold">{t('shortcuts.title')}</h2>
                <div className="grid gap-x-9 sm:grid-cols-2">
                    {[...columns, ...modelColumns].map((rows, index) => (
                        <Fragment key={index}>
                            {index === columns.length && (
                                <h3 className="mb-1 mt-3 border-t border-border pt-4 text-sm font-semibold sm:col-span-2">
                                    {t('modeTabs.model')}
                                </h3>
                            )}
                            <dl>
                                {rows.map(([label, keys]) => (
                                    <div
                                        key={label}
                                        className="flex min-h-8 items-center justify-between gap-3 text-sm"
                                    >
                                        <dt className="min-w-0">{label}</dt>
                                        <dd className="flex shrink-0 gap-1">
                                            {keys.map((key) => (
                                                <kbd
                                                    key={key}
                                                    className="inline-flex h-5 min-w-6 items-center justify-center rounded border border-border bg-muted/50 px-1.5 font-sans text-xs font-semibold"
                                                >
                                                    {key}
                                                </kbd>
                                            ))}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </Fragment>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    );
}
