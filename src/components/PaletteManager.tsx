import { useTranslation } from 'react-i18next';
import { translateMessage } from '../lib/runtimeMessages';
import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import { LIBRARY_ACTION, LIBRARY_DIVIDER, LIBRARY_TOOLBAR } from '@/components/ui/library-toolbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    CloudDownload,
    ClipboardPaste,
    Copy,
    Download,
    Ellipsis,
    Eye,
    EyeOff,
    GripVertical,
    ImageIcon,
    Pencil,
    Plus,
    Trash2,
    X,
} from 'lucide-react';
import { CommunityLibraryDialog } from './CommunityLibraryDialog';
import { ImportMenu } from './ImportMenu';
import { communityPaletteFromFile, type CommunityPaletteEntry } from '../lib/communityCatalog';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { cn } from '@/lib/utils';
import { MAX_IMPORTED_PALETTE_COLORS } from '@/lib/paletteManager';
import { paletteDisplayName } from '@/lib/paletteNames';
import { parsePaletteText } from '@/lib/paletteText';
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
import {
    Sortable,
    SortableContent,
    SortableItem,
    SortableItemHandle,
} from '@/components/ui/sortable';

interface PaletteManagerProps {
    /** The Palette field, shown in one row with the buttons. */
    picker: React.ReactNode;
    /** The image's colors, most used first; [] without an image. */
    imageColors: string[];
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
    /** Keeps a row itself while colors move around it. */
    id: string;
    hex: string;
    enabled: boolean;
    name: string;
}

/** The buttons share the Palette field's height. */
const ACTION = cn(LIBRARY_ACTION, 'h-7');
const MORE_ITEM =
    'flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none';
/** "From image" takes every color of a reduced image; an unreduced photo has thousands. */
const MAX_IMAGE_PALETTE_COLORS = 256;
const NEW_COLOR: EditorColor = { id: 'new', hex: '#FF0000', enabled: true, name: '' };

let lastColorId = 0;
const newColorId = () => String(++lastColorId);

const ICON_BTN = 'h-7 w-7 text-muted-foreground hover:text-primary cursor-pointer flex-shrink-0';

export const PaletteManager: React.FC<PaletteManagerProps> = ({
    picker,
    imageColors,
    paletteManager,
    dialogOpen,
    onDialogOpenChange: setDialogOpen,
}) => {
    const {
        allPalettes,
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
    const imageColorsNoteId = useId();
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editor, setEditor] = useState<{ name: string; colors: EditorColor[] }>({
        name: '',
        colors: [NEW_COLOR],
    });

    // Edit, Export and Delete need a saved palette; they sit behind ⋯ so the row keeps its width.
    const [moreOpen, setMoreOpen] = useState(false);
    const moreButtonRef = useRef<HTMLButtonElement>(null);
    const createButtonRef = useRef<HTMLButtonElement>(null);
    const runMore = (action: () => void) => {
        setMoreOpen(false);
        action();
    };

    const isCustomSelected = customPalettes.some((p) => p.id === selectedPalette);

    const openCreate = useCallback(() => {
        setEditingId(null);
        setPasteNote(null);
        setEditor({ name: '', colors: [NEW_COLOR] });
        setDialogOpen(true);
    }, [setDialogOpen]);

    const openEdit = useCallback(() => {
        const cp = customPalettes.find((p) => p.id === selectedPalette);
        if (!cp) return;
        const disabled = new Set(cp.disabledColors ?? []);
        setEditingId(cp.id);
        setPasteNote(null);
        setEditor({
            name: cp.name,
            colors: cp.colors.map((hex, i) => ({
                id: newColorId(),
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

    // Adds the colors the palette doesn't have yet, in place of the untouched first row.
    const addColors = (hexes: string[]) => {
        const kept =
            editor.colors.length === 1 && editor.colors[0] === NEW_COLOR ? [] : editor.colors;
        const present = new Set(kept.map((c) => normalizeHex(c.hex)));
        const added = hexes
            .map(normalizeHex)
            .filter((hex) => !present.has(hex))
            .map((hex) => ({ id: newColorId(), hex, enabled: true, name: '' }));
        // A larger palette could not be imported again, nor kept in a project.
        if (kept.length + added.length > MAX_IMPORTED_PALETTE_COLORS) {
            setPasteNote('pasteTooMany');
            return;
        }
        setPasteNote(null);
        setEditor((prev) => ({ ...prev, colors: [...kept, ...added] }));
    };
    // Set when Paste found no colors or too many, or the browser kept the clipboard to itself.
    const [pasteNote, setPasteNote] = useState<'pasteNothing' | 'pasteTooMany' | null>(null);
    const pasteColors = (text: string) => {
        const colors = parsePaletteText(text);
        if (colors.length > 0) addColors(colors);
        else setPasteNote('pasteNothing');
    };
    const pasteFromClipboard = async () => {
        let text = '';
        try {
            text = await navigator.clipboard.readText();
        } catch {
            // Refused or unavailable: the note says to paste with the keyboard or a long press.
        }
        pasteColors(text);
    };
    const reorderColors = (ids: string[]) =>
        setEditor((prev) => ({
            ...prev,
            colors: ids.flatMap((id) => prev.colors.find((c) => c.id === id) ?? []),
        }));
    const colorList = useRef<HTMLDivElement>(null);
    const tooManyImageColors = imageColors.length > MAX_IMAGE_PALETTE_COLORS;

    const validCount = editor.colors.filter((c) => isValidHex(c.hex)).length;
    const enabledValidCount = editor.colors.filter((c) => c.enabled && isValidHex(c.hex)).length;
    const disabledCount = editor.colors.filter((c) => !c.enabled).length;

    return (
        <>
            <div className="@container">
                <div className="flex flex-col gap-2 @min-[16.5rem]:flex-row">
                    <div className="min-w-0 @min-[16.5rem]:flex-1">{picker}</div>
                    <div className={cn(LIBRARY_TOOLBAR, 'h-9 shrink-0 flex-nowrap')}>
                        <Button
                            variant="ghost"
                            size="icon"
                            ref={createButtonRef}
                            className={ACTION}
                            title={t('paletteManager.createNewPalette')}
                            onClick={openCreate}
                        >
                            <Plus className="w-4 h-4" />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            className={ACTION}
                            title={t(
                                'paletteManager.cloneSelectedPaletteIntoAnEditableCustomPalette'
                            )}
                            onClick={() => {
                                const palette = allPalettes.find((p) => p.id === selectedPalette);
                                onClonePalette(
                                    selectedPalette,
                                    palette && paletteDisplayName(palette, t)
                                );
                            }}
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
                            className={ACTION}
                            testId="palette-import"
                        />
                        {isCustomSelected && (
                            <Popover open={moreOpen} onOpenChange={setMoreOpen}>
                                <PopoverTrigger asChild>
                                    <Button
                                        ref={moreButtonRef}
                                        variant="ghost"
                                        size="icon"
                                        className={ACTION}
                                        title={t('paletteManager.moreActions')}
                                        aria-label={t('paletteManager.moreActions')}
                                        data-testid="palette-more"
                                    >
                                        <Ellipsis className="w-4 h-4" />
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-52 p-1" align="end">
                                    <button
                                        type="button"
                                        className={MORE_ITEM}
                                        onClick={() => runMore(openEdit)}
                                    >
                                        <Pencil className="h-3.5 w-3.5 shrink-0" />
                                        {t('paletteManager.editPalette')}
                                    </button>
                                    <button
                                        type="button"
                                        className={MORE_ITEM}
                                        onClick={() =>
                                            runMore(() => onExportPalette(selectedPalette))
                                        }
                                    >
                                        <Download className="h-3.5 w-3.5 shrink-0" />
                                        {t('paletteManager.exportKpal')}
                                    </button>
                                    <button
                                        type="button"
                                        className={cn(
                                            MORE_ITEM,
                                            'text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:bg-destructive/10'
                                        )}
                                        onClick={() =>
                                            runMore(() => onDeletePalette(selectedPalette))
                                        }
                                    >
                                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                        {t('paletteManager.deletePalette')}
                                    </button>
                                </PopoverContent>
                            </Popover>
                        )}
                    </div>
                </div>
                <CommunityLibraryDialog
                    kind="palettes"
                    open={communityOpen}
                    onOpenChange={setCommunityOpen}
                    onDownload={handleCommunityDownload}
                    savedIds={savedIds}
                />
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
                <AlertDialogContent
                    className="max-w-md max-sm:px-3.5"
                    onPaste={(event) => {
                        // Several colors pasted into any field, even the name, are a palette.
                        const text = event.clipboardData.getData('text');
                        if (parsePaletteText(text).length < 2) return;
                        event.preventDefault();
                        pasteColors(text);
                    }}
                    onEscapeKeyDown={(event) => {
                        // Escape while moving a color puts it back; the dialog stays.
                        if (colorList.current?.querySelector('[data-dragging]')) {
                            event.preventDefault();
                        }
                    }}
                    onCloseAutoFocus={(event) => {
                        // The menu item that opened Edit is gone by now, so go back to ⋯.
                        event.preventDefault();
                        const opener = editingId ? moreButtonRef.current : null;
                        (opener ?? createButtonRef.current)?.focus();
                    }}
                >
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
                            <div className="flex min-h-7 flex-wrap items-center gap-1.5">
                                <Label className="text-xs font-medium">
                                    {disabledCount > 0
                                        ? t('paletteManager.colorsWithDisabled', {
                                              count: validCount,
                                              disabled: disabledCount,
                                          })
                                        : t('paletteManager.colorCount', { count: validCount })}
                                </Label>
                                <div className="ml-auto flex flex-wrap justify-end gap-1.5">
                                    {!editingId && imageColors.length > 0 && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-7 px-2.5 text-xs gap-1 cursor-pointer"
                                            disabled={tooManyImageColors}
                                            aria-describedby={
                                                tooManyImageColors ? imageColorsNoteId : undefined
                                            }
                                            onClick={() => addColors(imageColors)}
                                            data-testid="palette-from-image"
                                        >
                                            <ImageIcon className="w-3 h-3" />
                                            {t('paletteManager.fromImage')}
                                        </Button>
                                    )}
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-7 px-2.5 text-xs gap-1 cursor-pointer"
                                        title={t('paletteManager.pasteTitle')}
                                        onClick={() => void pasteFromClipboard()}
                                        data-testid="palette-paste"
                                    >
                                        <ClipboardPaste className="w-3 h-3" />
                                        {t('paletteManager.paste')}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 px-2.5 text-xs gap-1 cursor-pointer"
                                        disabled={
                                            editor.colors.length >= MAX_IMPORTED_PALETTE_COLORS
                                        }
                                        onClick={() =>
                                            setEditor((prev) => ({
                                                ...prev,
                                                colors: [
                                                    ...prev.colors,
                                                    {
                                                        id: newColorId(),
                                                        hex: '#000000',
                                                        enabled: true,
                                                        name: '',
                                                    },
                                                ],
                                            }))
                                        }
                                    >
                                        <Plus className="w-3 h-3" />
                                        {t('paletteManager.add')}
                                    </Button>
                                </div>
                            </div>
                            {!editingId && tooManyImageColors && (
                                <p id={imageColorsNoteId} className="text-xs text-muted-foreground">
                                    {t('paletteManager.fromImageTooMany', {
                                        max: MAX_IMAGE_PALETTE_COLORS,
                                    })}
                                </p>
                            )}
                            {pasteNote && (
                                <p
                                    role="status"
                                    className="text-xs text-muted-foreground"
                                    data-testid="palette-paste-note"
                                >
                                    {t(`paletteManager.${pasteNote}`, {
                                        max: MAX_IMPORTED_PALETTE_COLORS,
                                    })}
                                </p>
                            )}
                            <div ref={colorList} className="max-h-52 overflow-y-auto pr-1">
                                <Sortable
                                    value={editor.colors.map((c) => c.id)}
                                    onValueChange={reorderColors}
                                    itemName={(id) =>
                                        editor.colors.find((c) => c.id === id)?.hex.toLowerCase() ??
                                        id
                                    }
                                >
                                    <SortableContent className="space-y-1.5">
                                        {editor.colors.map(
                                            ({ id, hex: color, enabled, name }, index) => (
                                                <SortableItem
                                                    key={id}
                                                    value={id}
                                                    className="flex items-center gap-1 rounded-md sm:gap-2 data-dragging:relative data-dragging:z-10 data-dragging:bg-accent data-dragging:opacity-100"
                                                >
                                                    <SortableItemHandle
                                                        asChild
                                                        disabled={editor.colors.length <= 1}
                                                    >
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-5 shrink-0 touch-none text-muted-foreground hover:text-primary"
                                                            aria-label={t(
                                                                'paletteManager.reorderColorNumber',
                                                                { number: index + 1 }
                                                            )}
                                                            title={t(
                                                                'paletteManager.dragToReorder'
                                                            )}
                                                        >
                                                            <GripVertical className="h-4 w-4" />
                                                        </Button>
                                                    </SortableItemHandle>
                                                    <Popover>
                                                        <PopoverTrigger asChild>
                                                            <button
                                                                type="button"
                                                                className={`w-8 h-8 rounded-full border-2 border-border shadow-sm flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-transform hover:scale-105 cursor-pointer ${
                                                                    enabled ? '' : 'opacity-50'
                                                                }`}
                                                                style={{
                                                                    backgroundColor: isValidHex(
                                                                        color
                                                                    )
                                                                        ? color
                                                                        : '#000000',
                                                                }}
                                                                title={t(
                                                                    'paletteManager.pickColor'
                                                                )}
                                                            />
                                                        </PopoverTrigger>
                                                        <PopoverContent
                                                            className="w-auto p-3"
                                                            align="start"
                                                        >
                                                            <HexColorPickerBody
                                                                title={t(
                                                                    'paletteManager.pickColor2'
                                                                )}
                                                                color={color.toLowerCase()}
                                                                pickerColor={
                                                                    isValidHex(color)
                                                                        ? color
                                                                        : '#000000'
                                                                }
                                                                onPickerChange={(c) =>
                                                                    patchColor(index, {
                                                                        hex: c.toUpperCase(),
                                                                    })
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
                                                            patchColor(index, {
                                                                hex: e.target.value,
                                                            })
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
                                                            patchColor(index, {
                                                                name: e.target.value,
                                                            })
                                                        }
                                                        placeholder={t(
                                                            'paletteManager.nameOptional'
                                                        )}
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
                                                        onClick={() =>
                                                            patchColor(index, { enabled: !enabled })
                                                        }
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
                                                </SortableItem>
                                            )
                                        )}
                                    </SortableContent>
                                </Sortable>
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
