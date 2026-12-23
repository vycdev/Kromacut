import { Box, ChartColumn, Columns2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PREVIEW_PANE_IDS, PREVIEW_TAB_IDS, type PreviewPaneView } from '../lib/previewPane';

interface PreviewPaneSwitchProps {
    value: PreviewPaneView;
    onChange: (view: PreviewPaneView) => void;
    /** The built model predates the latest Auto-paint result. */
    modelOutdated: boolean;
    /** Auto-paint has a result, or is working on one. */
    resultsAvailable: boolean;
    /** There are kept results to compare. */
    compareAvailable: boolean;
}

/** Switches the right pane between the 3D model, the Auto-paint Results report and, once a result
 * is kept, the comparison. On a pane
 * narrower than 32rem the tabs show only their icons, so the 3D toolbar fits beside them. */
export default function PreviewPaneSwitch({
    value,
    onChange,
    modelOutdated,
    resultsAvailable,
    compareAvailable,
}: PreviewPaneSwitchProps) {
    const { t } = useTranslation('printing');
    const outdatedHint = t('autoPaintResults.outdatedTabHint');
    return (
        <Tabs value={value} onValueChange={(next) => onChange(next as PreviewPaneView)}>
            <TabsList aria-label={t('autoPaintResults.viewSwitchLabel')}>
                <TabsTrigger
                    value="model"
                    id={PREVIEW_TAB_IDS.model}
                    data-testid="preview-view-model"
                    aria-controls={PREVIEW_PANE_IDS.model}
                    title={modelOutdated ? outdatedHint : t('autoPaintResults.viewModel')}
                    className="relative gap-1.5 max-[350px]:px-2"
                >
                    <Box className="h-3.5 w-3.5" aria-hidden />
                    <span className="@max-[32rem]:sr-only">{t('autoPaintResults.viewModel')}</span>
                    {modelOutdated && (
                        <>
                            <span
                                className="h-1.5 w-1.5 rounded-full bg-primary @max-[32rem]:absolute @max-[32rem]:right-1 @max-[32rem]:top-0.5"
                                data-testid="model-outdated-dot"
                                aria-hidden
                            />
                            <span className="sr-only">{outdatedHint}</span>
                        </>
                    )}
                </TabsTrigger>
                {resultsAvailable && (
                    <TabsTrigger
                        value="results"
                        id={PREVIEW_TAB_IDS.results}
                        data-testid="preview-view-results"
                        aria-controls={PREVIEW_PANE_IDS.results}
                        title={t('autoPaintResults.viewResults')}
                        className="gap-1.5 max-[350px]:px-2"
                    >
                        <ChartColumn className="h-3.5 w-3.5" aria-hidden />
                        <span className="@max-[32rem]:sr-only">
                            {t('autoPaintResults.viewResults')}
                        </span>
                    </TabsTrigger>
                )}
                {compareAvailable && (
                    <TabsTrigger
                        value="compare"
                        id={PREVIEW_TAB_IDS.compare}
                        data-testid="preview-view-compare"
                        aria-controls={PREVIEW_PANE_IDS.compare}
                        title={t('compare.title')}
                        className="gap-1.5 max-[350px]:px-2"
                    >
                        <Columns2 className="h-3.5 w-3.5" aria-hidden />
                        <span className="@max-[32rem]:sr-only">{t('compare.title')}</span>
                    </TabsTrigger>
                )}
            </TabsList>
        </Tabs>
    );
}
