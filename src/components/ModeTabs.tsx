import { useTranslation } from 'react-i18next';
import React from 'react';

interface Props {
    mode: '2d' | '3d';
    onChange: (m: '2d' | '3d') => void;
}

// Same segmented look as the "3D model / Results" and "Auto-paint / Manual" switches.
const SEGMENT =
    'flex-1 h-8 rounded-md px-3 text-sm font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background';
const SEGMENT_ACTIVE = 'bg-background text-foreground shadow';
const SEGMENT_IDLE = 'text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground';

export const ModeTabs: React.FC<Props> = ({ mode, onChange }) => {
    const { t } = useTranslation('workspace');
    return (
        <div className="p-4 border-b border-border pr-[25px]">
            <div className="flex gap-1 rounded-lg bg-muted p-1">
                {(
                    [
                        ['2d', t('modeTabs.2d')],
                        ['3d', t('modeTabs.3d')],
                    ] as const
                ).map(([value, label]) => (
                    <button
                        key={value}
                        type="button"
                        className={`${SEGMENT} ${mode === value ? SEGMENT_ACTIVE : SEGMENT_IDLE}`}
                        onClick={() => onChange(value)}
                        aria-pressed={mode === value}
                    >
                        {label}
                    </button>
                ))}
            </div>
        </div>
    );
};
