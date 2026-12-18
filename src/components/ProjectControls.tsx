import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderOpen, Save } from 'lucide-react';
import { decodeProject, type ProjectFile } from '../lib/projectFile';
import { CornerClose } from '@/components/ui/corner-close';
import { Button } from './ui/button';
import { Input } from './ui/input';
interface Props {
    disabled: boolean;
    canSave: boolean;
    name: string;
    onNameChange: (name: string) => void;
    /** Saves to a file the user picks; false when they cancel. */
    onSave: () => Promise<boolean>;
    onRestore: (project: ProjectFile) => Promise<void>;
}
export default function ProjectControls({
    disabled,
    canSave,
    name,
    onNameChange,
    onSave,
    onRestore,
}: Props) {
    const { t } = useTranslation('workspace');
    const [busy, setBusy] = useState(false);
    const running = useRef(false);
    const [status, setStatus] = useState<string | null>(null);
    const [pending, setPending] = useState<ProjectFile | null>(null);
    const input = useRef<HTMLInputElement>(null),
        dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        if (pending) dialog.current?.showModal();
    }, [pending]);
    // Opening names the likely cause; saving keeps the general message.
    const error = (e: unknown, fallback: 'error' | 'openError' = 'error') =>
        setStatus(
            e instanceof Error && ['version', 'tooLarge', 'imageTooLarge'].includes(e.message)
                ? e.message
                : fallback
        );
    async function save() {
        if (running.current || disabled || !canSave) return;
        running.current = true;
        setBusy(true);
        setStatus(null);
        try {
            if (await onSave()) setStatus('saved');
        } catch (e) {
            error(e);
        } finally {
            running.current = false;
            setBusy(false);
        }
    }
    async function open(file: File) {
        if (running.current || disabled) return;
        running.current = true;
        setBusy(true);
        setStatus(null);
        try {
            setPending(await decodeProject(file));
        } catch (e) {
            console.warn('Project could not be opened', e);
            error(e, 'openError');
        } finally {
            running.current = false;
            setBusy(false);
        }
    }
    async function restore() {
        if (!pending || running.current || disabled) return;
        running.current = true;
        setBusy(true);
        setStatus(null);
        try {
            await onRestore(pending);
            setPending(null);
            setStatus('opened');
        } catch (e) {
            console.warn('Project could not be opened', e);
            setPending(null);
            error(e, 'openError');
        } finally {
            running.current = false;
            setBusy(false);
        }
    }
    const failed =
        !busy &&
        (status === 'error' ||
            status === 'openError' ||
            status === 'imageTooLarge' ||
            status === 'tooLarge' ||
            status === 'version');
    return (
        <section className="border-b p-3 space-y-2" aria-label={t('project.title')}>
            {/* One row: the name, then Save and Open as icon buttons named by their tooltips. */}
            <div className="flex items-center gap-1.5">
                <Input
                    aria-label={t('project.name')}
                    placeholder={t('project.name')}
                    className="h-8 min-w-0 flex-1"
                    value={name}
                    maxLength={256}
                    disabled={busy || disabled}
                    onChange={(e) => onNameChange(e.target.value)}
                />
                <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    aria-label={t('project.save')}
                    title={t('project.save')}
                    data-testid="project-save"
                    disabled={busy || disabled || !canSave}
                    onClick={save}
                >
                    <Save aria-hidden />
                </Button>
                <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    aria-label={t('project.open')}
                    title={t('project.open')}
                    data-testid="project-open"
                    disabled={busy || disabled}
                    onClick={() => input.current?.click()}
                >
                    <FolderOpen aria-hidden />
                </Button>
                <input
                    ref={input}
                    type="file"
                    accept=".kproj"
                    data-testid="project-file-input"
                    className="hidden"
                    disabled={busy || disabled}
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file && !busy && !disabled) void open(file);
                    }}
                />
            </div>
            {(busy || status) && (
                <p
                    role={failed ? 'alert' : 'status'}
                    className={`text-xs ${failed ? 'text-destructive' : 'text-muted-foreground'}`}
                >
                    {t(`project.${busy ? 'busy' : status}`)}
                </p>
            )}
            {pending && (
                <dialog
                    ref={dialog}
                    aria-label={t('project.open')}
                    onCancel={(e) => {
                        e.preventDefault();
                        if (!busy) setPending(null);
                    }}
                    className="fixed inset-0 m-auto grid h-fit w-[min(32rem,calc(100vw-2rem))] gap-4 rounded-lg border bg-background p-6 text-foreground shadow-lg backdrop:bg-background/70 backdrop:backdrop-blur-sm"
                >
                    <div className="flex flex-col space-y-2 text-center sm:text-left">
                        <h2 className="text-lg font-semibold">
                            {t('project.openTitle', { name: pending.state.name })}
                        </h2>
                        <p className="text-sm text-muted-foreground">{t('project.replace')}</p>
                    </div>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <Button variant="outline" disabled={busy} onClick={() => setPending(null)}>
                            {t('project.cancel')}
                        </Button>
                        <Button disabled={busy || disabled} onClick={restore}>
                            {t('project.open')}
                        </Button>
                    </div>
                    <CornerClose disabled={busy} onClick={() => setPending(null)} />
                </dialog>
            )}
        </section>
    );
}
