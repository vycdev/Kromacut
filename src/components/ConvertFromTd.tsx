import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/input';
import { FRONTLIT_TD_SCALE } from '../lib/calibration';
import { clampHd } from '../lib/hdField';

/** Popover contents that turn a conventional backlit Transmission Distance into an HD. */
export function ConvertFromTd({ onConvert }: { onConvert: (hd: number) => void }) {
    const { t } = useTranslation('printing');
    const [draft, setDraft] = useState('');
    const convert = () => {
        const td = parseFloat(draft);
        if (isNaN(td) || td <= 0) return;
        onConvert(clampHd(Math.round(td * FRONTLIT_TD_SCALE * 100) / 100));
    };
    return (
        <div className="space-y-2">
            <h4 className="text-sm font-medium">{t('filamentRow.convertFromTD')}</h4>
            <p className="text-[11px] text-muted-foreground">
                {t('filamentRow.enterAConventionalTransmissionDistanceSpoolSheetOrLithophane')}
            </p>
            <div className="flex gap-2">
                <NumberInput
                    min={0.1}
                    max={20}
                    step={0.1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            convert();
                        }
                    }}
                    placeholder={t('filamentRow.eG40')}
                    aria-label={t('filamentRow.convertFromTD')}
                    className="h-8 text-sm"
                />
                <Button size="sm" className="h-8" onClick={convert}>
                    {t('filamentRow.convert')}
                </Button>
            </div>
        </div>
    );
}
