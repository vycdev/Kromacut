import { Trans, useTranslation } from 'react-i18next';
import { isTauri } from '@tauri-apps/api/core';
import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { NamedColor } from '@/components/NamedColor';
import type { DownloadSteps } from '@/lib/downloadSteps';
import { swapFilamentName } from '@/lib/swapPlan';
import { escapeXmlAttribute } from '@/lib/xml';
import type { Filament } from '@/types';

/** More layers than this read better as a count. */
const MAX_LISTED_LAYERS = 6;

export interface DownloadNoteContent {
    fileName: string;
    steps: DownloadSteps;
    /** The built model's Auto-paint filaments, for the start color's name. */
    filaments?: readonly Filament[];
}

/** Shown after a 3MF download: what to do with the file. */
export function DownloadNote({
    note,
    onClose,
    onShowInstructions,
}: {
    note: DownloadNoteContent | null;
    onClose: () => void;
    onShowInstructions: () => void;
}) {
    return (
        // Always mounted, so screen readers announce the note when it appears.
        <div role="status" className="empty:sr-only">
            {note && (
                <NoteCard note={note} onClose={onClose} onShowInstructions={onShowInstructions} />
            )}
        </div>
    );
}

function NoteCard({
    note: { fileName, steps, filaments },
    onClose,
    onShowInstructions,
}: {
    note: DownloadNoteContent;
    onClose: () => void;
    onShowInstructions: () => void;
}) {
    const { t, i18n } = useTranslation('printing');
    const strong = <strong className="font-semibold" />;
    const swapLayers = steps.kind === 'assign' ? [] : steps.swapLayers;
    return (
        <section
            aria-labelledby="download-note-title"
            data-testid="download-note"
            className="pointer-events-auto w-[min(24rem,calc(100vw-2rem))] motion-safe:animate-in motion-safe:slide-in-from-bottom-5"
        >
            <Card className="bg-popover p-4 text-sm shadow-2xl shadow-black/30">
                <div className="flex items-center gap-2">
                    <Check className="size-[18px] shrink-0 text-primary" aria-hidden />
                    <h4
                        id="download-note-title"
                        className="min-w-0 flex-1 truncate font-semibold"
                        title={fileName}
                    >
                        {t('downloadSteps.title', { file: fileName })}
                    </h4>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="-my-1.5 -mr-2 size-8 shrink-0 bg-transparent text-muted-foreground"
                        aria-label={t('printableFeaturePreview.close')}
                        onClick={onClose}
                    >
                        <X aria-hidden />
                    </Button>
                </div>
                <ol className="mt-2.5 list-decimal space-y-1 pl-5 leading-snug">
                    <li>
                        {isTauri()
                            ? t('downloadSteps.openDesktop', {
                                  action: t('workspace:previewActions.openInSlicer'),
                              })
                            : t('downloadSteps.open')}
                    </li>
                    {steps.kind === 'assign' && <li>{t('downloadSteps.assign')}</li>}
                    {steps.kind === 'heads' && <li>{t('downloadSteps.loadHeads')}</li>}
                    {steps.kind === 'swaps' && steps.startColor && (
                        <li>
                            <Trans
                                ns="printing"
                                i18nKey="downloadSteps.start"
                                values={{
                                    // Escaped, so a name such as "White <1>" is not read as a tag.
                                    color: escapeXmlAttribute(
                                        swapFilamentName(
                                            {
                                                swatch: { hex: steps.startColor, a: 255 },
                                                filamentId: steps.startFilamentId,
                                            },
                                            filaments
                                        )
                                    ),
                                }}
                                shouldUnescape
                                components={{ color: <NamedColor hex={steps.startColor} /> }}
                            />
                            <span
                                aria-hidden
                                className="ml-1.5 inline-block size-3 rounded-sm border border-border align-middle"
                                style={{ backgroundColor: steps.startColor }}
                            />
                        </li>
                    )}
                    {swapLayers.length > MAX_LISTED_LAYERS ? (
                        <li>{t('downloadSteps.swapCount', { count: swapLayers.length })}</li>
                    ) : (
                        swapLayers.length > 0 && (
                            <li>
                                <Trans
                                    ns="printing"
                                    i18nKey="downloadSteps.swapAt"
                                    count={swapLayers.length}
                                    values={{
                                        layers: new Intl.ListFormat(i18n.resolvedLanguage, {
                                            type: 'conjunction',
                                        }).format(swapLayers.map(String)),
                                    }}
                                    components={{ layers: strong }}
                                />
                            </li>
                        )
                    )}
                </ol>
                <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" onClick={onShowInstructions}>
                        {t('downloadSteps.seeInstructions')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={onClose}>
                        {t('printableFeaturePreview.close')}
                    </Button>
                </div>
            </Card>
        </section>
    );
}
