import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { loadRecentColors } from '@/lib/recentColors';

/** One row with the colors last used in any picker; nothing until there are any. */
export function RecentColors({
    onPick,
    className,
}: {
    onPick: (hex: string) => void;
    className?: string;
}) {
    const { t } = useTranslation('common');
    // Read once, so the row stays put while a color is being chosen.
    const [colors] = useState(loadRecentColors);
    if (colors.length === 0) return null;
    return (
        <div className={cn('space-y-1.5', className)} data-testid="recent-colors">
            <span className="text-xs text-muted-foreground">{t('colorPicker.recent')}</span>
            <div className="grid grid-cols-8 gap-1.5 pr-1">
                {colors.map((hex) => (
                    <button
                        key={hex}
                        type="button"
                        title={hex}
                        aria-label={t('workspace:previewActions.useColor', { color: hex })}
                        onClick={() => onPick(hex)}
                        className="h-5 w-5 cursor-pointer rounded-full border border-border shadow-sm transition-transform hover:scale-110"
                        style={{ backgroundColor: hex }}
                    />
                ))}
            </div>
        </div>
    );
}
