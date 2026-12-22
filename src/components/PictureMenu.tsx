import { useId, useState } from 'react';
import { Camera } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { loadPictureOptions, savePictureOptions, type PictureOptions } from '../lib/pictureOptions';

/** The camera button: what a picture of the 3D view should show, and saving it. */
export function PictureMenu({
    onSave,
    disabled,
    className,
}: {
    onSave: (options: PictureOptions) => Promise<void>;
    disabled: boolean;
    className: string;
}) {
    const { t } = useTranslation('workspace');
    const id = useId();
    const [open, setOpen] = useState(false);
    const [options, setOptions] = useState(loadPictureOptions);
    const rows: Array<[keyof PictureOptions, string]> = [
        ['transparent', t('previewActions.pictureTransparent')],
        ['bed', t('previewActions.pictureBed')],
        ['sizes', t('previewActions.pictureSizes')],
        ['double', t('previewActions.pictureDouble')],
    ];
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    size="icon"
                    title={t('previewActions.savePicture')}
                    aria-label={t('previewActions.savePicture')}
                    disabled={disabled}
                    data-testid="save-3d-picture"
                    className={className}
                >
                    <Camera className="w-4 h-4" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                aria-label={t('previewActions.savePicture')}
                className="w-auto min-w-56 p-3"
            >
                {rows.map(([key, label]) => (
                    <div key={key} className="flex h-9 items-center justify-between gap-4">
                        <Label
                            htmlFor={`${id}-${key}`}
                            className="flex-1 cursor-pointer font-normal"
                        >
                            {label}
                        </Label>
                        <Switch
                            id={`${id}-${key}`}
                            checked={options[key]}
                            onCheckedChange={(checked) => {
                                const next = { ...options, [key]: checked };
                                setOptions(next);
                                savePictureOptions(next);
                            }}
                            data-testid={`picture-${key}`}
                        />
                    </div>
                ))}
                <Button
                    onClick={() => {
                        setOpen(false);
                        void onSave(options);
                    }}
                    data-testid="save-picture-file"
                    className="mt-2 w-full"
                >
                    {t('previewActions.pictureSave')}
                </Button>
            </PopoverContent>
        </Popover>
    );
}
