import React from 'react';
import { useTranslation } from 'react-i18next';
import type { LucideIcon } from 'lucide-react';
import { CollapsibleCard } from '@/components/CollapsibleCard';
import { Button } from '@/components/ui/button';

/** The optional 2D tools that open in their own window, one row each. */
export const ToolsCard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { t } = useTranslation('workspace');
    return (
        <CollapsibleCard id="tools" title={t('toolsCard.title')}>
            <div className="divide-y divide-border/50 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
                {children}
            </div>
        </CollapsibleCard>
    );
};

interface ToolRowProps {
    icon: LucideIcon;
    title: string;
    description: string;
    /** Takes focus back when the tool's window closes and Open is disabled. */
    rowRef?: React.Ref<HTMLDivElement>;
    buttonRef: React.Ref<HTMLButtonElement>;
    disabled: boolean;
    onOpen: () => void;
    testId: string;
}

export const ToolRow: React.FC<ToolRowProps> = ({
    icon: Icon,
    title,
    description,
    rowRef,
    buttonRef,
    disabled,
    onOpen,
    testId,
}) => {
    const { t } = useTranslation('workspace');
    return (
        <div ref={rowRef} tabIndex={-1} className="flex items-center gap-3 py-3 outline-none">
            <Icon className="size-4.5 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0 flex-1 space-y-0.5">
                <h4 className="text-sm font-medium text-foreground">{title}</h4>
                <p className="text-xs text-muted-foreground">{description}</p>
            </div>
            <Button
                ref={buttonRef}
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={onOpen}
                aria-label={t('toolsCard.openTool', { tool: title })}
                data-testid={testId}
            >
                {t('toolsCard.open')}
            </Button>
        </div>
    );
};
