import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

interface CornerCloseProps {
    /**
     * Which dialog it closes: an AlertDialog closes like its Cancel button, a Dialog like
     * its Close; a plain one (a native <dialog>) only runs onClick.
     */
    kind: 'alert' | 'dialog' | 'plain';
    onClick?: () => void;
    disabled?: boolean;
}

/**
 * The ✕ in a dialog's top-right corner. It comes last in the dialog so the first focus
 * stays where it was, and closes the dialog the same way as its Cancel or Close button.
 */
export function CornerClose({ kind, onClick, disabled }: CornerCloseProps) {
    const { t } = useTranslation('common');
    const label = t('dialog.close');
    const button = (
        <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
            data-testid="dialog-corner-close"
            className="absolute right-3 top-3 h-8 w-8 bg-transparent"
        >
            <X className="h-4 w-4" />
        </Button>
    );
    if (kind === 'alert')
        return <AlertDialogPrimitive.Cancel asChild>{button}</AlertDialogPrimitive.Cancel>;
    if (kind === 'dialog') return <DialogPrimitive.Close asChild>{button}</DialogPrimitive.Close>;
    return button;
}
