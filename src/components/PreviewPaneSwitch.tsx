import { Box, ChartColumn } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PREVIEW_PANE_IDS, PREVIEW_TAB_IDS, type PreviewPaneView } from '../lib/previewPane';

interface PreviewPaneSwitchProps {
    value: PreviewPaneView;
    onChange: (view: PreviewPaneView) => void;
    /** The built model predates the latest Auto-paint result. */
    modelOutdated: boolean;
}

/** Switches the right pane between the 3D model and the Auto-paint Results report. */
export default function PreviewPaneSwitch({
    value,
    onChange,
    modelOutdated,
}: PreviewPaneSwitchProps) {
    const { t } = useTranslation('printing');
    const outdatedHint = t('autoPaintResults.outdatedTabHint');
    return (
        <div
            // The preview toolbar floats over the bar's right end; keep the tabs clear of it,
            // and show icon-only tabs (labels stay for screen readers) when the pane is narrow.
            className="@container flex h-16 flex-shrink-0 items-center border-b border-border bg-background pl-4 pr-72"
            data-testid="preview-view-switch"
        >
            <Tabs value={value} onValueChange={(next) => onChange(next as PreviewPaneView)}>
                <TabsList aria-label={t('autoPaintResults.viewSwitchLabel')}>
                    <TabsTrigger
                        value="model"
                        id={PREVIEW_TAB_IDS.model}
                        data-testid="preview-view-model"
                        aria-controls={PREVIEW_PANE_IDS.model}
                        title={modelOutdated ? outdatedHint : undefined}
                        className="gap-1.5"
                    >
                        <Box className="h-3.5 w-3.5" aria-hidden />
                        <span className="@max-[20rem]:sr-only">
                            {t('autoPaintResults.viewModel')}
                        </span>
                        {modelOutdated && (
                            <>
                                <span
                                    className="h-1.5 w-1.5 rounded-full bg-primary"
                                    data-testid="model-outdated-dot"
                                    aria-hidden
                                />
                                <span className="sr-only">{outdatedHint}</span>
                            </>
                        )}
                    </TabsTrigger>
                    <TabsTrigger
                        value="results"
                        id={PREVIEW_TAB_IDS.results}
                        data-testid="preview-view-results"
                        aria-controls={PREVIEW_PANE_IDS.results}
                        className="gap-1.5"
                    >
                        <ChartColumn className="h-3.5 w-3.5" aria-hidden />
                        <span className="@max-[20rem]:sr-only">
                            {t('autoPaintResults.viewResults')}
                        </span>
                    </TabsTrigger>
                </TabsList>
            </Tabs>
        </div>
    );
}
