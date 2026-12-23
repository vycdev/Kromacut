import { useTranslation } from 'react-i18next';
import { useRef, useState } from 'react';
import {
    Download,
    Ellipsis,
    FilePlus,
    FileUp,
    Globe,
    Library,
    Pencil,
    Trash2,
    type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    MenuItem,
    MenuSeparator,
    focusMenuItem,
    handleMenuKeyDown,
} from '@/components/ui/menu-item';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { ProfileManagerState } from '../hooks/useProfileManager';

/** Height, corners and border shared with the profile menu beside these buttons. */
const PROFILE_BUTTON = 'h-8 shrink-0 border-input bg-card shadow-sm hover:border-input';

/** Save, and a ⋯ menu with the profile's other actions. */
export function ProfileActions({
    profileManager,
    canExport,
    onOpenCommunity,
    onOpenLibrary,
}: {
    profileManager: ProfileManagerState;
    canExport: boolean;
    onOpenCommunity: () => void;
    onOpenLibrary: () => void;
}) {
    const { t } = useTranslation('printing');
    const {
        activeProfileId,
        isDirty,
        showSaveNewPopover,
        setShowSaveNewPopover,
        saveProfileName,
        setSaveProfileName,
        showRenamePopover,
        setShowRenamePopover,
        renameProfileName,
        setRenameProfileName,
        importInputRef,
        handleSaveNewProfile,
        handleOverwriteProfile,
        handleRenameProfile,
        handleDeleteProfile,
        handleExportProfile,
        handleImportFile,
    } = profileManager;
    const [menuOpen, setMenuOpen] = useState(false);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    // The name form opens once the menu has closed, so it keeps the focus.
    const pendingRef = useRef<(() => void) | null>(null);
    const focusLastRef = useRef(false);
    const clickedOutsideRef = useRef(false);

    const run = (action: () => void) => {
        setMenuOpen(false);
        action();
    };
    const runAfterClose = (action: () => void) => {
        pendingRef.current = action;
        setMenuOpen(false);
    };

    const naming = showRenamePopover
        ? {
              title: t('autoPaintTab.renameProfile'),
              value: renameProfileName,
              onChange: setRenameProfileName,
              onSubmit: () => handleRenameProfile(renameProfileName),
              submitLabel: t('autoPaintTab.rename'),
          }
        : {
              title: t('autoPaintTab.saveNewProfile'),
              value: saveProfileName,
              onChange: setSaveProfileName,
              onSubmit: () => handleSaveNewProfile(saveProfileName),
              submitLabel: t('autoPaintTab.save'),
          };

    const item = (Icon: LucideIcon) => <Icon aria-hidden />;

    return (
        <>
            <Button
                variant="outline"
                size="sm"
                className={PROFILE_BUTTON}
                title={t(
                    activeProfileId
                        ? 'autoPaintTab.saveChangesToCurrentProfile'
                        : 'autoPaintTab.saveAsNewProfile'
                )}
                data-testid="autopaint-profile-save"
                disabled={activeProfileId ? !isDirty : !canExport}
                // Filaments that belong to no profile yet need a name first.
                onClick={
                    activeProfileId ? handleOverwriteProfile : () => setShowSaveNewPopover(true)
                }
            >
                {t('autoPaintTab.save')}
            </Button>
            <Popover
                open={showSaveNewPopover || showRenamePopover}
                onOpenChange={(open) => {
                    if (open) return;
                    setShowSaveNewPopover(false);
                    setShowRenamePopover(false);
                }}
            >
                <PopoverAnchor asChild>
                    <div className="shrink-0">
                        <Popover
                            open={menuOpen}
                            onOpenChange={(open) => {
                                if (open) pendingRef.current = null;
                                setMenuOpen(open);
                            }}
                        >
                            <PopoverTrigger asChild>
                                <Button
                                    ref={triggerRef}
                                    variant="outline"
                                    size="icon"
                                    className={`${PROFILE_BUTTON} w-8`}
                                    aria-haspopup="menu"
                                    aria-label={t('autoPaintTab.moreProfileActions')}
                                    title={t('autoPaintTab.moreProfileActions')}
                                    data-testid="autopaint-profile-menu"
                                    onKeyDown={(event) => {
                                        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
                                            return;
                                        event.preventDefault();
                                        focusLastRef.current = event.key === 'ArrowUp';
                                        pendingRef.current = null;
                                        setMenuOpen(true);
                                    }}
                                >
                                    <Ellipsis aria-hidden />
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent
                                role="menu"
                                aria-label={t('autoPaintTab.moreProfileActions')}
                                align="end"
                                className="w-60 p-1"
                                onOpenAutoFocus={(event) => {
                                    event.preventDefault();
                                    focusMenuItem(listRef.current, focusLastRef.current ? -1 : 0);
                                    focusLastRef.current = false;
                                }}
                                onCloseAutoFocus={(event) => {
                                    const action = pendingRef.current;
                                    pendingRef.current = null;
                                    if (!action || !triggerRef.current) return;
                                    event.preventDefault();
                                    triggerRef.current.focus();
                                    action();
                                }}
                                onKeyDown={(event) =>
                                    handleMenuKeyDown(event, listRef.current, () =>
                                        setMenuOpen(false)
                                    )
                                }
                            >
                                <div ref={listRef} className="flex flex-col">
                                    <MenuItem
                                        icon={item(FilePlus)}
                                        onSelect={() =>
                                            runAfterClose(() => setShowSaveNewPopover(true))
                                        }
                                    >
                                        {t('autoPaintTab.saveAsNewProfile')}
                                    </MenuItem>
                                    <MenuItem
                                        icon={item(Pencil)}
                                        disabled={!activeProfileId}
                                        onSelect={() =>
                                            runAfterClose(() => setShowRenamePopover(true))
                                        }
                                    >
                                        {t('autoPaintTab.renameProfile')}
                                    </MenuItem>
                                    <MenuSeparator />
                                    <MenuItem
                                        icon={item(Library)}
                                        onSelect={() => runAfterClose(onOpenLibrary)}
                                        testId="open-filament-library"
                                    >
                                        {t('filamentLibrary.open')}
                                    </MenuItem>
                                    <MenuSeparator />
                                    <div role="group" aria-labelledby="autopaint-import-label">
                                        <div
                                            id="autopaint-import-label"
                                            className="px-2 pb-0.5 pt-1 text-xs text-muted-foreground"
                                        >
                                            {t('autoPaintTab.importProfile')}
                                        </div>
                                        <MenuItem
                                            icon={item(FileUp)}
                                            onSelect={() =>
                                                run(() => importInputRef.current?.click())
                                            }
                                        >
                                            {t('autoPaintTab.importFromFile')}
                                        </MenuItem>
                                        <MenuItem
                                            icon={item(Globe)}
                                            onSelect={() => runAfterClose(onOpenCommunity)}
                                        >
                                            {t('autoPaintTab.importFromCommunity')}
                                        </MenuItem>
                                    </div>
                                    <MenuSeparator />
                                    <MenuItem
                                        icon={item(Download)}
                                        disabled={!canExport}
                                        onSelect={() => run(() => void handleExportProfile())}
                                    >
                                        {t('autoPaintTab.exportProfile')}
                                    </MenuItem>
                                    <MenuSeparator />
                                    <MenuItem
                                        icon={item(Trash2)}
                                        destructive
                                        disabled={!activeProfileId}
                                        onSelect={() =>
                                            run(
                                                () =>
                                                    activeProfileId &&
                                                    handleDeleteProfile(activeProfileId)
                                            )
                                        }
                                    >
                                        {t('autoPaintTab.deleteProfile')}
                                    </MenuItem>
                                </div>
                            </PopoverContent>
                        </Popover>
                    </div>
                </PopoverAnchor>
                <PopoverContent
                    className="w-64 p-3"
                    align="end"
                    onOpenAutoFocus={() => {
                        clickedOutsideRef.current = false;
                    }}
                    onInteractOutside={() => {
                        clickedOutsideRef.current = true;
                    }}
                    onCloseAutoFocus={(event) => {
                        // This form has no trigger of its own.
                        event.preventDefault();
                        if (!clickedOutsideRef.current) triggerRef.current?.focus();
                    }}
                >
                    <div className="space-y-2">
                        <h4 className="text-xs font-semibold">{naming.title}</h4>
                        <Input
                            placeholder={t('autoPaintTab.profileName')}
                            aria-label={naming.title}
                            value={naming.value}
                            onChange={(event) => naming.onChange(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') naming.onSubmit();
                            }}
                            className="h-8 text-xs"
                        />
                        <Button
                            size="sm"
                            onClick={naming.onSubmit}
                            disabled={!naming.value.trim()}
                            className="w-full h-7 text-xs cursor-pointer"
                        >
                            {naming.submitLabel}
                        </Button>
                    </div>
                </PopoverContent>
            </Popover>
            <input
                ref={importInputRef}
                type="file"
                accept=".kfil,.kapp,.json,.csv,.tsv"
                data-testid="autopaint-profile-import-input"
                className="hidden"
                onChange={handleImportFile}
            />
        </>
    );
}
