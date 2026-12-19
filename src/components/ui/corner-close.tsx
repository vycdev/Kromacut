import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

type CornerCloseProps =
    /** Inside a Radix Dialog: closes it like its Close button. */
    | { kind: 'dialog'; onClick?: never; disabled?: boolean }
    /**
     * Anywhere else: runs onClick. An AlertDialog passes its own close handler, because its
     * Cancel primitive would take the dialog's first focus from the footer Cancel button.
     */
    | { kind?: undefined; onClick: () => void; disabled?: boolean };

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
    return kind === 'dialog' ? (
        <DialogPrimitive.Close asChild>{button}</DialogPrimitive.Close>
    ) : (
        button
    );
}
