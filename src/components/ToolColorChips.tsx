import { useTranslation } from 'react-i18next';

/** The image's most used colors as one-click picks for the active tool. */
export function ToolColorChips({
    colors,
    value,
    onChange,
}: {
    colors: string[];
    value: string;
    onChange: (hex: string) => void;
}) {
    const { t } = useTranslation('workspace');
    if (colors.length === 0) return null;
    // Under the other options where they do not all fit in one row.
    return (
        <div className="order-last flex basis-full items-center gap-1.5 @min-[34rem]:order-none @min-[34rem]:mr-1 @min-[34rem]:basis-auto">
            {colors.map((hex) => (
                <button
                    key={hex}
                    type="button"
                    title={hex}
                    aria-label={t('previewActions.useColor', { color: hex })}
                    aria-pressed={value.toLowerCase() === hex}
                    onClick={() => onChange(hex)}
                    className={`h-6 w-6 shrink-0 rounded-md border border-border shadow-sm cursor-pointer transition-transform hover:scale-110 max-sm:h-8 max-sm:w-8 ${
                        value.toLowerCase() === hex
                            ? 'ring-2 ring-ring ring-offset-1 ring-offset-background'
                            : ''
                    }`}
                    style={{ backgroundColor: hex }}
                    data-testid="touchup-image-color"
                />
            ))}
        </div>
    );
}
