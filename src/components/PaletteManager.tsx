import { useTranslation } from 'react-i18next';
import { translateMessage } from '../lib/runtimeMessages';
import React, { useCallback, useMemo, useState } from 'react';
import {
    LIBRARY_ACTION,
    LIBRARY_DELETE,
    LIBRARY_DIVIDER,
    LIBRARY_TOOLBAR,
} from '@/components/ui/library-toolbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CloudDownload, Copy, Download, Eye, EyeOff, Pencil, Plus, Trash2, X } from 'lucide-react';
import { CommunityLibraryDialog } from './CommunityLibraryDialog';
import { ImportMenu } from './ImportMenu';
import { communityPaletteFromFile, type CommunityPaletteEntry } from '../lib/communityCatalog';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { PaletteManagerState } from '@/hooks/usePaletteManager';
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { CornerClose } from '@/components/ui/corner-close';

interface PaletteManagerProps {
    paletteManager: PaletteManagerState;
    dialogOpen: boolean;
    onDialogOpenChange: (open: boolean) => void;
}

const isValidHex = (s: string) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s);
const normalizeHex = (s: string) =>
    /^#[0-9a-fA-F]{3}$/.test(s)
        ? `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase()
        : s.toUpperCase();

interface EditorColor {
    hex: string;
    enabled: boolean;
    name: string;
}

const ICON_BTN = 'h-7 w-7 text-muted-foreground hover:text-primary cursor-pointer flex-shrink-0';

export const PaletteManager: React.FC<PaletteManagerProps> = ({
    paletteManager,
    dialogOpen,
    onDialogOpenChange: setDialogOpen,
}) => {
    const {
        customPalettes,
        missingSuppliers,
        selectedPaletteIds,
        selectedPalette,
        importFeedback,
        importInputRef,
        handleCreatePalette: onCreatePalette,
        handleUpdatePalette: onUpdatePalette,
        handleClonePalette: onClonePalette,
        handleDeletePalette: onDeletePalette,
        handleExportPalette: onExportPalette,
        handleImportFile: onImportFile,
        importCommunityPalette,
    } = paletteManager;
    const [communityOpen, setCommunityOpen] = useState(false);
    const savedIds = useMemo(() => new Set(customPalettes.map((p) => p.id)), [customPalettes]);
    const handleCommunityDownload = useCallback(
        (entry: CommunityPaletteEntry, text: string) =>
            importCommunityPalette(communityPaletteFromFile(text, entry)),
        [importCommunityPalette]
    );
    const { t } = useTranslation('workspace');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editor, setEditor] = useState<{ name: string; colors: EditorColor[] }>({
        name: '',
        colors: [{ hex: '#FF0000', enabled: true, name: '' }],
    });

    const isCustomSelected = customPalettes.some((p) => p.id === selectedPalette);

    const openCreate = useCallback(() => {
        setEditingId(null);
        setEditor({ name: '', colors: [{ hex: '#FF0000', enabled: true, name: '' }] });
        setDialogOpen(true);
    }, [setDialogOpen]);

    const openEdit = useCallback(() => {
        const cp = customPalettes.find((p) => p.id === selectedPalette);
        if (!cp) return;
        const disabled = new Set(cp.disabledColors ?? []);
        setEditingId(cp.id);
        setEditor({
            name: cp.name,
            colors: cp.colors.map((hex, i) => ({
                hex,
                enabled: !disabled.has(i),
                name: cp.colorNames?.[i] ?? '',
            })),
        });
        setDialogOpen(true);
    }, [customPalettes, selectedPalette, setDialogOpen]);

    const handleSave = useCallback(() => {
        const trimmed = editor.name.trim();
        const validColors = editor.colors.filter((c) => isValidHex(c.hex));
        const colors = validColors.map((c) => normalizeHex(c.hex));
        const disabledColors = validColors.flatMap((c, i) => (c.enabled ? [] : [i]));
        const colorNames = validColors.map((c) => c.name.trim());
        if (!trimmed || colors.length === 0 || disabledColors.length >= colors.length) return;
        if (editingId) {
            onUpdatePalette(editingId, { name: trimmed, colors, disabledColors, colorNames });
        } else {
            onCreatePalette(trimmed, colors, disabledColors, colorNames);
        }
        setDialogOpen(false);
    }, [editor, editingId, onCreatePalette, onUpdatePalette, setDialogOpen]);

    const patchColor = useCallback((index: number, patch: Partial<EditorColor>) => {
        setEditor((prev) => ({
            ...prev,
            colors: prev.colors.map((c, i) => (i === index ? { ...c, ...patch } : c)),
        }));
    }, []);

    const validCount = editor.colors.filter((c) => isValidHex(c.hex)).length;
    const enabledValidCount = editor.colors.filter((c) => c.enabled && isValidHex(c.hex)).length;
    const disabledCount = editor.colors.filter((c) => !c.enabled).length;

    return (
        <>
            <div className={`${LIBRARY_TOOLBAR} mt-2`}>
                <Button
                    variant="ghost"
                    size="icon"
                    className={LIBRARY_ACTION}
                    title={t('paletteManager.createNewPalette')}
                    onClick={openCreate}
                >
                    <Plus className="w-4 h-4" />
                </Button>
                {isCustomSelected && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className={LIBRARY_ACTION}
                        title={t('paletteManager.editSelectedPalette')}
                        onClick={openEdit}
                    >
                        <Pencil className="w-4 h-4" />
                    </Button>
                )}
                <Button
                    variant="ghost"
                    size="icon"
                    className={LIBRARY_ACTION}
                    title={t('paletteManager.cloneSelectedPaletteIntoAnEditableCustomPalette')}
                    onClick={() => onClonePalette(selectedPalette)}
                    disabled={selectedPalette === 'auto'}
                >
                    <Copy className="w-4 h-4" />
                </Button>
                <input
                    ref={importInputRef}
                    type="file"
                    accept=".kpal,.json"
                    className="hidden"
                    data-testid="palette-import-input"
                    onChange={onImportFile}
                />
                <span aria-hidden className={LIBRARY_DIVIDER} />
                <ImportMenu
                    title={t('paletteManager.importPalette')}
                    fileLabel={t('paletteManager.importFromFile')}
                    communityLabel={t('paletteManager.importFromCommunity')}
                    onFile={() => importInputRef.current?.click()}
                    onCommunity={() => setCommunityOpen(true)}
                    className={LIBRARY_ACTION}
                    testId="palette-import"
                />
                <CommunityLibraryDialog
                    kind="palettes"
                    open={communityOpen}
                    onOpenChange={setCommunityOpen}
                    onDownload={handleCommunityDownload}
                    savedIds={savedIds}
                />
                {isCustomSelected && (
                    <>
                        <Button
                            variant="ghost"
                            size="icon"
                            className={LIBRARY_ACTION}
                            title={t('paletteManager.exportSelectedPaletteAsKpalFile')}
                            onClick={() => onExportPalette(selectedPalette)}
                        >
                            <Download className="w-4 h-4" />
                        </Button>
                        <span aria-hidden className={LIBRARY_DIVIDER} />
                        <Button
                            variant="ghost"
                            size="icon"
                            className={LIBRARY_DELETE}
                            title={t('paletteManager.deleteSelectedPalette')}
                            onClick={() => onDeletePalette(selectedPalette)}
                        >
                            <Trash2 className="w-4 h-4" />
                        </Button>
                    </>
                )}
            </div>

            {missingSuppliers.length > 0 && (
                <div
                    role="alert"
                    className="space-y-2 rounded-md border border-primary/20 bg-primary/5 p-3 text-xs"
                >
                    {selectedPaletteIds.length > 1 && (
                        <p className="font-medium wrap-anywhere">
                            {missingSuppliers.map((palette) => palette.label).join(', ')}
                        </p>
                    )}
                    <p>{t('paletteManager.missingSuppliers')}</p>
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-auto min-h-8 w-full whitespace-normal py-1 text-xs"
                        onClick={() => setCommunityOpen(true)}
                    >
                        <CloudDownload aria-hidden />
                        {t('paletteManager.importFromCommunity')}
                    </Button>
                </div>
            )}

            {importFeedback && (
                <div className="mt-1.5 px-2 py-1 rounded text-[10px] bg-muted text-muted-foreground border border-border/50">
                    {translateMessage(importFeedback)}
                </div>
            )}

            <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <AlertDialogContent className="max-w-md max-sm:px-3.5">
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {editingId
                                ? t('paletteManager.editPalette')
                                : t('paletteManager.createNewPalette2')}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {editingId
                                ? t('paletteManager.modifyThePaletteNameAndColors')
                                : t('paletteManager.defineANameAndAddColorsToYourNew')}
                        </AlertDialogDescription>
                    </AlertDialogHeader>

                    <div className="space-y-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="palette-name" className="text-xs font-medium">
                                {t('paletteManager.paletteName')}
                            </Label>
                            <Input
                                id="palette-name"
                                placeholder={t('paletteManager.myPalette')}
                                value={editor.name}
                                onChange={(e) =>
                                    setEditor((prev) => ({ ...prev, name: e.target.value }))
                                }
                                className="h-8 text-sm"
                                autoFocus
                            />
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <Label className="text-xs font-medium">
                                    {disabledCount > 0
                                        ? t('paletteManager.colorsWithDisabled', {
                                              count: validCount,
                                              disabled: disabledCount,
                                          })
                                        : t('paletteManager.colorCount', { count: validCount })}
                                </Label>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 text-xs gap-1 cursor-pointer"
                                    onClick={() =>
                                        setEditor((prev) => ({
                                            ...prev,
                                            colors: [
                                                ...prev.colors,
                                                { hex: '#000000', enabled: true, name: '' },
                                            ],
                                        }))
                                    }
                                >
                                    <Plus className="w-3 h-3" />
                                    {t('paletteManager.add')}
                                </Button>
                            </div>
                            <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                                {editor.colors.map(({ hex: color, enabled, name }, index) => (
                                    <div key={index} className="flex items-center gap-1 sm:gap-2">
                                        <Popover>
                                            <PopoverTrigger asChild>
                                                <button
                                                    type="button"
                                                    className={`w-8 h-8 rounded-full border-2 border-border shadow-sm flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-transform hover:scale-105 cursor-pointer ${
                                                        enabled ? '' : 'opacity-50'
                                                    }`}
                                                    style={{
                                                        backgroundColor: isValidHex(color)
                                                            ? color
                                                            : '#000000',
                                                    }}
                                                    title={t('paletteManager.pickColor')}
                                                />
                                            </PopoverTrigger>
                                            <PopoverContent className="w-auto p-3" align="start">
                                                <HexColorPickerBody
                                                    title={t('paletteManager.pickColor2')}
                                                    color={color.toLowerCase()}
                                                    pickerColor={
                                                        isValidHex(color) ? color : '#000000'
                                                    }
                                                    onPickerChange={(c) =>
                                                        patchColor(index, { hex: c.toUpperCase() })
                                                    }
                                                    onHexChange={(hex) =>
                                                        patchColor(index, { hex })
                                                    }
                                                    hexLabel={t('paletteManager.hex')}
                                                />
                                            </PopoverContent>
                                        </Popover>
                                        <Input
                                            value={color.toLowerCase()}
                                            onChange={(e) =>
                                                patchColor(index, { hex: e.target.value })
                                            }
                                            placeholder="#RRGGBB"
                                            className={`h-8 text-xs font-mono w-24 flex-shrink-0 max-sm:w-18 max-sm:px-1.5 ${
                                                color && !isValidHex(color)
                                                    ? 'border-destructive'
                                                    : ''
                                            } ${enabled ? '' : 'opacity-50'}`}
                                        />
                                        <Input
                                            value={name}
                                            onChange={(e) =>
                                                patchColor(index, { name: e.target.value })
                                            }
                                            placeholder={t('paletteManager.nameOptional')}
                                            title={t(
                                                'paletteManager.optionalColorNameEGPumpkinOrange'
                                            )}
                                            className={`h-8 text-xs flex-1 min-w-0 max-sm:px-1.5 ${
                                                enabled ? '' : 'opacity-50'
                                            }`}
                                        />
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className={ICON_BTN}
                                            aria-pressed={!enabled}
                                            aria-label={t(
                                                enabled
                                                    ? 'paletteManager.disableColorNumber'
                                                    : 'paletteManager.enableColorNumber',
                                                { number: index + 1 }
                                            )}
                                            title={t(
                                                enabled
                                                    ? 'paletteManager.disableColorKeptInPaletteExcludedFromQuantization'
                                                    : 'paletteManager.enableColor'
                                            )}
                                            onClick={() => patchColor(index, { enabled: !enabled })}
                                            disabled={
                                                enabled &&
                                                isValidHex(color) &&
                                                enabledValidCount <= 1
                                            }
                                        >
                                            {enabled ? (
                                                <Eye className="w-3.5 h-3.5" />
                                            ) : (
                                                <EyeOff className="w-3.5 h-3.5" />
                                            )}
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7 text-muted-foreground hover:text-destructive cursor-pointer flex-shrink-0"
                                            onClick={() =>
                                                setEditor((prev) => ({
                                                    ...prev,
                                                    colors: prev.colors.filter(
                                                        (_, i) => i !== index
                                                    ),
                                                }))
                                            }
                                            disabled={editor.colors.length <= 1}
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    <AlertDialogFooter>
                        <AlertDialogCancel className="cursor-pointer">
                            {t('paletteManager.cancel')}
                        </AlertDialogCancel>
                        <Button
                            onClick={handleSave}
                            disabled={!editor.name.trim() || enabledValidCount === 0}
                            className="cursor-pointer"
                        >
                            {editingId
                                ? t('paletteManager.saveChanges')
                                : t('paletteManager.createPalette')}
                        </Button>
                    </AlertDialogFooter>
                    <CornerClose onClick={() => setDialogOpen(false)} />
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};
