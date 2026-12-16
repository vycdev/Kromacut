import React from 'react';
import { FileUp, Globe, Upload } from 'lucide-react';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

/** The Import button of a profile or palette toolbar: a local file, or the community catalog. */
export function ImportMenu({
    title,
    fileLabel,
    communityLabel,
    onFile,
    onCommunity,
    className,
    testId,
}: {
    title: string;
    fileLabel: string;
    communityLabel: string;
    onFile: () => void;
    onCommunity: () => void;
    className?: string;
    testId?: string;
}) {
    const [open, setOpen] = React.useState(false);
    const choose = (action: () => void) => {
        setOpen(false);
        action();
    };
    const item =
        'flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none';
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className={className}
                    title={title}
                    aria-label={title}
                    data-testid={testId}
                >
                    <Upload className="h-4 w-4" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-52 p-1" align="end">
                <button type="button" className={item} onClick={() => choose(onFile)}>
                    <FileUp className="h-3.5 w-3.5 shrink-0" />
                    {fileLabel}
                </button>
                <button type="button" className={item} onClick={() => choose(onCommunity)}>
                    <Globe className="h-3.5 w-3.5 shrink-0" />
                    {communityLabel}
                </button>
            </PopoverContent>
        </Popover>
    );
}
