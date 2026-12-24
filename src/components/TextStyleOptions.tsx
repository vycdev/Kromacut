import { Bold } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { TEXT_FONTS, type TextFont, type TextStyle } from '../lib/textFonts';

/** Font and Bold of the Text tool. */
export function TextStyleOptions({
    value,
    onChange,
}: {
    value: TextStyle;
    onChange: (style: TextStyle) => void;
}) {
    const { t } = useTranslation('workspace');
    const names: Record<TextFont, string> = {
        sans: t('previewActions.fontSans'),
        serif: t('previewActions.fontSerif'),
        mono: t('previewActions.fontMono'),
        oxanium: 'Oxanium',
    };
    return (
        <div className="flex min-w-30 gap-2 @max-[17rem]:min-w-25 @max-[17rem]:gap-1">
            <Select
                value={value.font}
                onValueChange={(font) => onChange({ ...value, font: font as TextFont })}
            >
                <SelectTrigger
                    aria-label={t('previewActions.textFont')}
                    className="h-8 w-28 min-w-20 px-2 @max-[17rem]:min-w-16"
                    data-testid="touchup-text-font"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {(Object.keys(names) as TextFont[]).map((font) => (
                        <SelectItem
                            key={font}
                            value={font}
                            style={{ fontFamily: TEXT_FONTS[font] }}
                        >
                            {names[font]}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Button
                type="button"
                size="icon"
                variant={value.bold ? 'default' : 'outline'}
                className="h-8 w-8 shrink-0"
                title={t('previewActions.textBold')}
                aria-label={t('previewActions.textBold')}
                aria-pressed={value.bold}
                onClick={() => onChange({ ...value, bold: !value.bold })}
                data-testid="touchup-text-bold"
            >
                <Bold className="h-4 w-4" />
            </Button>
        </div>
    );
}
