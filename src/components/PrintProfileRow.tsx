import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Download, FilePlus, FileUp, Pencil, Trash2 } from 'lucide-react';
import { ActionMenu, ActionMenuItem } from '@/components/ui/action-menu';
import { Button } from '@/components/ui/button';
import { MenuSeparator } from '@/components/ui/menu-item';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useBuildSettings } from '../hooks/useBuildSettings';
import { usePrintProfiles } from '../hooks/usePrintProfiles';
import { NEW_PRINT_PROFILE_SETTINGS } from '../lib/printProfile';
import { profileFitsHeads } from '../lib/printProfileSlicerSettings';
import { translateMessage } from '../lib/runtimeMessages';
import { PrintProfileDialog, type PrintProfileDraft } from './PrintProfileDialog';

/** Radix selects cannot hold an empty value. */
const NONE = 'none';

/** Chooses, saves and edits the print profile (#330) an exported 3MF carries. */
export function PrintProfileRow() {
    const { t } = useTranslation('printing');
    const { settings } = useBuildSettings();
    const profiles = usePrintProfiles();
    const { active, dirty } = profiles;
    const [editing, setEditing] = useState<{ draft: PrintProfileDraft; id?: string } | null>(null);
    const importRef = useRef<HTMLInputElement>(null);

    const startNew = () =>
        setEditing({
            draft: {
                name: '',
                settings: {
                    ...NEW_PRINT_PROFILE_SETTINGS,
                    layerHeight: settings.layerHeight,
                    ...(settings.slicerFirstLayerHeight > 0
                        ? { firstLayerHeight: settings.slicerFirstLayerHeight }
                        : {}),
                },
            },
        });
    const heads =
        settings.paintMode === 'autopaint' && settings.multiHeadMode ? settings.multiHeadCount : 0;
    // An opened project can bring a profile that is not saved here.
    const options =
        active && !profiles.profiles.some(({ id }) => id === active.id)
            ? [...profiles.profiles, active]
            : profiles.profiles;

    return (
        <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
                <Select
                    value={active?.id ?? NONE}
                    onValueChange={(id) => profiles.select(id === NONE ? null : id)}
                >
                    <SelectTrigger
                        aria-label={t('printProfile.choose')}
                        data-testid="print-profile-select"
                        className="h-9 min-w-0 flex-1 [&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0"
                    >
                        {/* An opened project keeps its own copy, whose name can differ. */}
                        <SelectValue>{active?.name ?? t('printProfile.noProfile')}</SelectValue>
                    </SelectTrigger>
                    <SelectContent className="max-w-[calc(100vw-2rem)]">
                        <SelectItem value={NONE}>{t('printProfile.noProfile')}</SelectItem>
                        {options.map(({ id, name }) => (
                            <SelectItem key={id} value={id}>
                                {name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Button
                    variant="outline"
                    className="h-9 shrink-0 border-input bg-transparent px-3 shadow-sm hover:border-input"
                    data-testid="print-profile-save"
                    title={t(active ? 'printProfile.saveChanges' : 'printProfile.saveNew')}
                    disabled={!!active && !dirty}
                    onClick={() => (active ? profiles.saveActive() : startNew())}
                >
                    {t('printProfile.save')}
                </Button>
                <ActionMenu
                    label={t('printProfile.more')}
                    testId="print-profile-menu"
                    className="h-9 w-9 border-input bg-transparent shadow-sm hover:border-input"
                >
                    <ActionMenuItem
                        icon={<Pencil aria-hidden />}
                        disabled={!active}
                        testId="print-profile-edit"
                        onSelect={() =>
                            active &&
                            setEditing({
                                id: active.id,
                                draft: { name: active.name, settings: active.settings },
                            })
                        }
                    >
                        {t('printProfile.edit')}
                    </ActionMenuItem>
                    <ActionMenuItem
                        icon={<FilePlus aria-hidden />}
                        testId="print-profile-new"
                        onSelect={startNew}
                    >
                        {t('printProfile.new')}
                    </ActionMenuItem>
                    <ActionMenuItem
                        icon={<Copy aria-hidden />}
                        disabled={!active}
                        onSelect={profiles.duplicate}
                    >
                        {t('printProfile.duplicate')}
                    </ActionMenuItem>
                    <MenuSeparator />
                    <ActionMenuItem
                        icon={<FileUp aria-hidden />}
                        onSelect={() => importRef.current?.click()}
                    >
                        {t('printProfile.import')}
                    </ActionMenuItem>
                    <ActionMenuItem
                        icon={<Download aria-hidden />}
                        disabled={!active}
                        testId="print-profile-export"
                        onSelect={() => void profiles.exportActive()}
                    >
                        {t('printProfile.export')}
                    </ActionMenuItem>
                    <MenuSeparator />
                    <ActionMenuItem
                        icon={<Trash2 aria-hidden />}
                        destructive
                        disabled={!active}
                        testId="print-profile-delete"
                        onSelect={profiles.remove}
                    >
                        {t('printProfile.delete')}
                    </ActionMenuItem>
                </ActionMenu>
                <input
                    ref={importRef}
                    type="file"
                    accept=".kprint,.json"
                    className="hidden"
                    data-testid="print-profile-import-input"
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file) void profiles.importFile(file);
                    }}
                />
            </div>
            {profiles.error && (
                <p role="alert" className="text-xs text-destructive">
                    {translateMessage(profiles.error)}
                </p>
            )}
            {active && !profileFitsHeads(active.settings, heads) && (
                <p
                    className="text-xs text-amber-600 dark:text-amber-400"
                    data-testid="print-profile-heads"
                >
                    {t('printProfile.tooFewNozzles')}
                </p>
            )}
            {editing && (
                <PrintProfileDialog
                    initial={editing.draft}
                    isNew={!editing.id}
                    onSave={({ name, settings: next }) =>
                        editing.id
                            ? profiles.save({ id: editing.id, name, settings: next })
                            : profiles.create(name, next)
                    }
                    onClose={() => setEditing(null)}
                />
            )}
        </div>
    );
}
