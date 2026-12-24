import { useTranslation } from 'react-i18next';
import { Box, Image } from 'lucide-react';
import React from 'react';

interface Props {
    mode: '2d' | '3d';
    onChange: (m: '2d' | '3d') => void;
}

// Same segmented look as the "3D model / Results" and "Auto-paint / Manual" switches.
const SEGMENT =
    'flex flex-1 h-8 min-w-0 items-center justify-center gap-2 rounded-md px-2 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background';
const SEGMENT_ACTIVE = 'bg-background text-foreground shadow';
const SEGMENT_IDLE = 'text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground';

export const ModeTabs: React.FC<Props> = ({ mode, onChange }) => {
    const { t } = useTranslation('workspace');
    return (
        <div className="flex gap-1 rounded-lg bg-muted p-1">
            {(
                [
                    ['2d', t('modeTabs.2d'), t('modeTabs.image'), Image],
                    ['3d', t('modeTabs.3d'), t('modeTabs.model'), Box],
                ] as const
            ).map(([value, short, label, Icon]) => (
                <button
                    key={value}
                    type="button"
                    className={`${SEGMENT} ${mode === value ? SEGMENT_ACTIVE : SEGMENT_IDLE}`}
                    onClick={() => onChange(value)}
                    aria-pressed={mode === value}
                    aria-label={label}
                >
                    <Icon className="h-4 w-4 shrink-0 max-sm:hidden" aria-hidden />
                    <span className="sm:hidden">{short}</span>
                    <span className="truncate max-sm:hidden">{label}</span>
                </button>
            ))}
        </div>
    );
};
