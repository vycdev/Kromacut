import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
    HexColorPicker as BaseHexColorPicker,
    RgbaColorPicker as BaseRgbaColorPicker,
} from 'react-colorful';
import { Input } from '@/components/ui/input';
import { RecentColors } from '@/components/ui/recent-colors';
import { useRememberPickedColor } from '@/hooks/useRememberPickedColor';

/**
 * react-colorful 5 exposes no labels for its internal sliders. Keep its proven
 * pointer/keyboard behavior and adapt only accessibility attributes inside this
 * instance. The observer also covers hue changes that do not change a gray RGB
 * value; watching only the parent's color prop would miss those updates.
 */
function LocalizedPicker({ children }: { children: ReactNode }) {
    const container = useRef<HTMLDivElement>(null);
    const { t } = useTranslation('common');
    useLayoutEffect(() => {
        const root = container.current;
        if (!root) return;
        const set = (element: Element | null, attribute: string, value: string) => {
            if (element && element.getAttribute(attribute) !== value)
                element.setAttribute(attribute, value);
        };
        const sync = () => {
            set(
                root.querySelector('.react-colorful__hue [role="slider"]'),
                'aria-label',
                t('colorPicker.hue')
            );
            set(
                root.querySelector('.react-colorful__alpha [role="slider"]'),
                'aria-label',
                t('colorPicker.alpha')
            );
            const saturation = root.querySelector('.react-colorful__saturation [role="slider"]');
            set(saturation, 'aria-label', t('colorPicker.color'));
            const pointer = saturation?.querySelector<HTMLElement>('.react-colorful__pointer');
            if (pointer) {
                const saturationValue = Math.round(Number.parseFloat(pointer.style.left));
                const brightness = Math.round(100 - Number.parseFloat(pointer.style.top));
                if (Number.isFinite(saturationValue) && Number.isFinite(brightness)) {
                    set(
                        saturation,
                        'aria-valuetext',
                        t('colorPicker.saturationBrightness', {
                            saturation: saturationValue,
                            brightness,
                        })
                    );
                }
            }
        };
        sync();
        const observer = new MutationObserver(sync);
        observer.observe(root, {
            subtree: true,
            attributes: true,
            attributeFilter: ['aria-label', 'aria-valuetext', 'style'],
        });
        return () => observer.disconnect();
    }, [t]);
    return (
        <div ref={container} className="contents">
            {children}
        </div>
    );
}

export function HexColorPicker(props: ComponentProps<typeof BaseHexColorPicker>) {
    return (
        <LocalizedPicker>
            <BaseHexColorPicker {...props} />
        </LocalizedPicker>
    );
}

export function RgbaColorPicker(props: ComponentProps<typeof BaseRgbaColorPicker>) {
    return (
        <LocalizedPicker>
            <BaseRgbaColorPicker {...props} />
        </LocalizedPicker>
    );
}

/** Shared body for hex color picker popovers, with optional image-palette chips. */
export function HexColorPickerBody({
    title,
    color,
    pickerColor = color,
    onPickerChange,
    onHexChange,
    hexLabel,
    hexTestId,
    paletteColors,
    paletteLabel,
    paletteChipLabel,
}: {
    title: string;
    color: string;
    pickerColor?: string;
    onPickerChange: (hex: string) => void;
    onHexChange: (hex: string) => void;
    hexLabel: string;
    hexTestId?: string;
    paletteColors?: readonly string[];
    paletteLabel?: string;
    paletteChipLabel?: (hex: string) => string;
}) {
    useRememberPickedColor(color);
    return (
        <div className="space-y-3">
            <h4 className="font-medium text-sm">{title}</h4>
            <HexColorPicker color={pickerColor} onChange={onPickerChange} />
            {paletteColors && paletteColors.length > 0 && (
                <div className="space-y-1.5">
                    {paletteLabel && (
                        <span className="text-xs text-muted-foreground">{paletteLabel}</span>
                    )}
                    <div className="grid grid-cols-8 gap-1.5 max-h-24 overflow-y-auto pr-1">
                        {paletteColors.map((hex) => (
                            <button
                                key={hex}
                                type="button"
                                title={hex}
                                aria-label={paletteChipLabel ? paletteChipLabel(hex) : hex}
                                onClick={() => onPickerChange(hex)}
                                className="w-5 h-5 rounded-full border border-border shadow-sm cursor-pointer transition-transform hover:scale-110"
                                style={{ backgroundColor: hex }}
                            />
                        ))}
                    </div>
                </div>
            )}
            <RecentColors onPick={onPickerChange} />
            <div className="flex gap-2 items-center">
                <span className="text-xs text-muted-foreground">{hexLabel}</span>
                <Input
                    value={color}
                    onChange={(e) => onHexChange(e.target.value)}
                    className="h-7 text-xs font-mono"
                    data-testid={hexTestId}
                />
            </div>
        </div>
    );
}
