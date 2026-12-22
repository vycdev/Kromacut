import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { SEGMENT_GROUP, segmentClass } from '@/components/ui/segmented';
import { UnitInput } from '@/components/ui/unit-input';
import { cn } from '@/lib/utils';
import type { FilamentSlicerSettings } from '../types';
import {
    FILAMENT_MATERIALS,
    FILAMENT_SLICER_VALUE_KEYS,
    FILAMENT_SLICER_VALUES,
    readSlicerValue,
    sanitizeFilamentSlicerSettings,
    type FilamentSlicerValue,
} from '../lib/filamentSlicerSettings';

const MODES = ['default', 'profile', 'values'] as const;
type Mode = (typeof MODES)[number];

const NO_MATERIAL = 'none';
/** A profile name as the slicers write it; not translated. */
const PROFILE_EXAMPLE = 'Generic PLA @System';

const modeOf = (settings: FilamentSlicerSettings | undefined): Mode =>
    !settings ? 'default' : settings.profile ? 'profile' : 'values';

/** An empty first-layer temperature prints like the other layers, so its field shows theirs. */
const FOLLOWS: Partial<Record<FilamentSlicerValue, FilamentSlicerValue>> = {
    nozzleTempFirst: 'nozzleTemp',
    bedTempFirst: 'bedTemp',
};

function ValueField({
    name,
    settings,
    onChange,
}: {
    name: FilamentSlicerValue;
    settings: FilamentSlicerSettings;
    onChange: (value: number | undefined) => void;
}) {
    const { t } = useTranslation('printing');
    const { range, step, unit } = FILAMENT_SLICER_VALUES[name];
    const [draft, setDraft] = useState<string | null>(null);
    const saved = settings[name];
    const followed = FOLLOWS[name] && settings[FOLLOWS[name]];
    const id = `library-slicer-${name}`;
    const commit = () => {
        if (draft === null) return;
        setDraft(null);
        const typed = parseFloat(draft);
        const value = Number.isNaN(typed)
            ? undefined
            : readSlicerValue(name, Math.min(range[1], Math.max(range[0], typed)));
        if (value !== saved) onChange(value);
    };
    return (
        <div className="min-w-0 space-y-1.5">
            <Label htmlFor={id} className="block truncate text-xs text-muted-foreground">
                {t(`filamentLibrary.slicer.${name}`)}
            </Label>
            <UnitInput
                id={id}
                unit={unit}
                min={range[0]}
                max={range[1]}
                step={step}
                value={draft ?? saved ?? ''}
                placeholder={followed?.toString() ?? '—'}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={commit}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                }}
                className={cn('h-9 text-sm', unit.length > 3 && 'pr-14!')}
            />
        </div>
    );
}

interface FilamentSlicerFieldsProps {
    settings: FilamentSlicerSettings | undefined;
    onChange: (settings: FilamentSlicerSettings | undefined) => void;
    /** Slicer profile names other filaments use, offered while typing. */
    profileNames: readonly string[];
}

/** The filament's optional slicer settings (#331): none, a slicer's own profile, or values. */
export function FilamentSlicerFields({
    settings,
    onChange,
    profileNames,
}: FilamentSlicerFieldsProps) {
    const { t } = useTranslation('printing');
    // An option without settings yet stays open here, and the saved ones apply until it has some.
    const [emptyMode, setEmptyMode] = useState<Mode | null>(null);
    const savedMode = modeOf(settings);
    const mode = emptyMode ?? savedMode;
    // What each option held last, so looking at another one loses nothing.
    const kept = useRef<Partial<Record<Mode, FilamentSlicerSettings>>>({});
    if (settings) kept.current[savedMode] = settings;
    const shown = mode === savedMode ? (settings ?? {}) : {};
    const [profileDraft, setProfileDraft] = useState<string | null>(null);
    // Settings from elsewhere, such as another tab, show as they are.
    useEffect(() => {
        if (settings) setEmptyMode(null);
    }, [settings]);

    const choose = (next: Mode) => {
        if (next === mode) return;
        setProfileDraft(null);
        const saved = next === savedMode ? settings : kept.current[next];
        setEmptyMode(saved || next === 'default' ? null : next);
        if (saved !== settings && (saved || next === 'default')) onChange(saved);
    };
    const change = (changes: FilamentSlicerSettings) => {
        const next = sanitizeFilamentSlicerSettings({ ...shown, ...changes });
        if (!next) delete kept.current[mode];
        setEmptyMode(next ? null : mode);
        onChange(next);
    };

    return (
        <section className="space-y-3.5 border-t border-border pt-4" data-testid="library-slicer">
            <div className="flex items-center gap-1">
                <h3 className="text-sm font-semibold">{t('filamentLibrary.slicer.title')}</h3>
                <InfoTip
                    label={t('autoPaintTab.aboutSetting', {
                        setting: t('filamentLibrary.slicer.title'),
                    })}
                >
                    {t('filamentLibrary.slicer.tip')}
                </InfoTip>
            </div>
            <div
                role="group"
                aria-label={t('filamentLibrary.slicer.title')}
                className={cn(SEGMENT_GROUP, 'flex')}
            >
                {MODES.map((option) => (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={mode === option}
                        onClick={() => choose(option)}
                        className={segmentClass(
                            mode === option,
                            'h-7 min-w-0 flex-1 cursor-pointer truncate px-2 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
                        )}
                    >
                        {t(`filamentLibrary.slicer.mode.${option}`)}
                    </button>
                ))}
            </div>
            {mode === 'profile' && (
                <div className="space-y-1.5">
                    <div className="flex h-5 items-center gap-1">
                        <Label
                            htmlFor="library-slicer-profile"
                            className="text-xs text-muted-foreground"
                        >
                            {t('filamentLibrary.slicer.profile')}
                        </Label>
                        <InfoTip
                            label={t('autoPaintTab.aboutSetting', {
                                setting: t('filamentLibrary.slicer.profile'),
                            })}
                        >
                            {t('filamentLibrary.slicer.profileTip')}
                        </InfoTip>
                    </div>
                    <Input
                        id="library-slicer-profile"
                        type="text"
                        list="library-slicer-profiles"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={PROFILE_EXAMPLE}
                        value={profileDraft ?? shown.profile ?? ''}
                        onChange={(event) => setProfileDraft(event.target.value)}
                        onBlur={() => {
                            if (profileDraft === null) return;
                            setProfileDraft(null);
                            if (profileDraft.trim() !== (shown.profile ?? '')) {
                                change({ profile: profileDraft });
                            }
                        }}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                        }}
                        className="h-9 text-sm"
                    />
                    <datalist id="library-slicer-profiles">
                        {profileNames.map((name) => (
                            <option key={name} value={name} />
                        ))}
                    </datalist>
                </div>
            )}
            {mode === 'values' && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="min-w-0 space-y-1.5">
                        <Label
                            htmlFor="library-slicer-material"
                            className="block truncate text-xs text-muted-foreground"
                        >
                            {t('filamentLibrary.slicer.material')}
                        </Label>
                        <Select
                            value={shown.material ?? NO_MATERIAL}
                            onValueChange={(material) =>
                                change({
                                    material: material === NO_MATERIAL ? undefined : material,
                                })
                            }
                        >
                            <SelectTrigger id="library-slicer-material" className="h-9 text-sm">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NO_MATERIAL}>—</SelectItem>
                                {FILAMENT_MATERIALS.map((material) => (
                                    <SelectItem key={material} value={material}>
                                        {material}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    {FILAMENT_SLICER_VALUE_KEYS.map((name) => (
                        <ValueField
                            key={name}
                            name={name}
                            settings={shown}
                            onChange={(value) => change({ [name]: value })}
                        />
                    ))}
                </div>
            )}
        </section>
    );
}
