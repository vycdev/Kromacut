import { Box, ChartColumn } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PREVIEW_PANE_IDS, type PreviewPaneView } from '../lib/previewPane';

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
            className="flex h-16 flex-shrink-0 items-center border-b border-border bg-background px-4"
            data-testid="preview-view-switch"
        >
            <Tabs value={value} onValueChange={(next) => onChange(next as PreviewPaneView)}>
                <TabsList aria-label={t('autoPaintResults.viewSwitchLabel')}>
                    <TabsTrigger
                        value="model"
                        data-testid="preview-view-model"
                        aria-controls={PREVIEW_PANE_IDS.model}
                        title={modelOutdated ? outdatedHint : undefined}
                        className="gap-1.5"
                    >
                        <Box className="h-3.5 w-3.5" aria-hidden />
                        {t('autoPaintResults.viewModel')}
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
                        data-testid="preview-view-results"
                        aria-controls={PREVIEW_PANE_IDS.results}
                        className="gap-1.5"
                    >
                        <ChartColumn className="h-3.5 w-3.5" aria-hidden />
                        {t('autoPaintResults.viewResults')}
                    </TabsTrigger>
                </TabsList>
            </Tabs>
        </div>
    );
}
