import { useEffect, useMemo, useRef, useState } from 'react';
import * as Slider from '@radix-ui/react-slider';
import { useTranslation } from 'react-i18next';
import { evenThresholds, orderedThresholdBands } from '../lib/thresholds';
import { toHex6 } from '../lib/colorUtils';
import { decodeImage } from '../lib/decodeImage';

import {
    releaseThresholdPreview,
    useThresholdPreview,
    type ThresholdRenderer,
} from '../hooks/useThresholdPreview';
import { useImageEditGuard } from '../hooks/useImageEditGuard';

interface Props {
    disabled: boolean;
    imageSrc: string | null;
    imageLoading: boolean;
    currentColors: string[];
    getSnapshot: (signal: AbortSignal) => Promise<Blob | null>;
    palettes: { id: string; label: string; colors: string[] }[];
    render: ThresholdRenderer;
    onApply: (image: Blob) => boolean;
}

function ThresholdNumberInput({
    label,
    min,
    max,
    value,
    onChange,
}: {
    label: string;
    min: number;
    max: number;
    value: number;
    onChange: (value: number) => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <input
            type="number"
            aria-label={label}
            className="w-20 rounded border bg-background p-1"
            min={min}
            max={max}
            value={draft ?? value}
            onBlur={() => setDraft(null)}
            onChange={(event) => {
                const input = event.currentTarget;
                setDraft(input.value);
                const next = input.valueAsNumber;
                if (Number.isInteger(next) && next >= min && next <= max && next !== value) {
                    onChange(next);
                }
            }}
        />
    );
}

export default function ThresholdPanel({
    imageSrc,
    imageLoading,
    disabled,
    palettes,
    currentColors,
    getSnapshot,
    render,
    onApply,
}: Props) {
    const { t } = useTranslation('workspace');
    const [open, setOpen] = useState(false);
    const [paletteColors, setColors] = useState(['#000000', '#888888', '#ffffff']);
    const bands = useMemo(() => orderedThresholdBands(paletteColors), [paletteColors]);
    const colors = useMemo(() => bands.map((b) => b.color), [bands]);
    const [thresholds, setThresholds] = useState(evenThresholds(3));
    const [source, setSource] = useState<HTMLCanvasElement | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const [original, setOriginal] = useState(false);
    const canvas = useRef<HTMLCanvasElement>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    const fullImage = useRef<{ src: string; blob: Blob } | null>(null);
    const applying = useRef<AbortController | null>(null);
    const blocked = disabled || imageLoading;
    const beginEdit = useImageEditGuard(imageSrc, blocked || !open);
    const settings = useMemo(() => ({ boundaries: thresholds, colors }), [thresholds, colors]);
    const { frame, error: previewError } = useThresholdPreview(
        open && !blocked ? source : null,
        settings,
        render
    );
    const captureImage = useRef(getSnapshot);
    captureImage.current = getSnapshot;
    const buttonStyle = 'rounded border px-3 py-2 hover:bg-muted disabled:opacity-40';

    useEffect(() => {
        setSource(null);
        setBusy(false);
        if (!open || !imageSrc || disabled) {
            if (disabled || !imageSrc) setOpen(false);
            return;
        }
        if (dialog.current && !dialog.current.open) dialog.current.showModal();
        // A queued touch-up can replace the source while the dialog is preparing its preview.
        if (imageLoading) return;
        const current = beginEdit();
        const controller = new AbortController();
        setError(false);
        void (async () => {
            try {
                // Allow a pending slider blur to publish its final value.
                await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
                if (controller.signal.aborted) return;
                const image = await captureImage.current(controller.signal);
                if (!current?.() || controller.signal.aborted) return;
                if (!image) throw new Error('No image for threshold preview');
                const url = URL.createObjectURL(image);
                try {
                    const decoded = await decodeImage(url);
                    if (!current() || controller.signal.aborted) return;
                    if (!decoded) throw new Error('Cannot prepare the threshold preview');
                    const scale = Math.min(
                        1,
                        800 / Math.max(decoded.naturalWidth, decoded.naturalHeight)
                    );
                    const thumbnail = document.createElement('canvas');
                    thumbnail.width = Math.max(1, Math.round(decoded.naturalWidth * scale));
                    thumbnail.height = Math.max(1, Math.round(decoded.naturalHeight * scale));
                    const ctx = thumbnail.getContext('2d');
                    if (!ctx) throw new Error('Cannot create the threshold preview');
                    ctx.imageSmoothingEnabled = false;
                    ctx.drawImage(decoded, 0, 0, thumbnail.width, thumbnail.height);
                    fullImage.current = { src: imageSrc, blob: image };
                    setSource(thumbnail);
                } finally {
                    URL.revokeObjectURL(url);
                }
            } catch {
                if (current?.() && !controller.signal.aborted) setError(true);
            }
        })();

        return () => {
            controller.abort();
            applying.current?.abort();
            applying.current = null;
            fullImage.current = null;
        };
    }, [open, imageSrc, imageLoading, disabled, beginEdit]);

    useEffect(() => {
        const image = original ? source : frame;
        const c = canvas.current;
        if (!open || !image || !c) return;
        c.width = image.width;
        c.height = image.height;
        c.getContext('2d')?.drawImage(image, 0, 0);
    }, [open, source, frame, original]);

    function close() {
        applying.current?.abort();
        setOpen(false);
    }

    function changeCount(count: number) {
        setColors((prev) =>
            Array.from(
                { length: count },
                (_, i) =>
                    prev[i] ??
                    '#' +
                        Math.round((255 * i) / (count - 1))
                            .toString(16)
                            .padStart(2, '0')
                            .repeat(3)
            )
        );
        setThresholds(evenThresholds(count));
    }
    function changeThreshold(index: number, value: number) {
        setThresholds((prev) => prev.map((threshold, i) => (i === index ? value : threshold)));
    }
    async function apply() {
        const snapshot = fullImage.current;
        const current = beginEdit();
        if (!snapshot || snapshot.src !== imageSrc || applying.current || !current) return;
        const controller = new AbortController();
        applying.current = controller;
        setBusy(true);
        setError(false);
        try {
            const result = await render(snapshot.blob, settings, 'png', controller.signal);
            if (!(result instanceof Blob)) {
                releaseThresholdPreview(result);
                throw new Error('Invalid threshold image');
            }
            if (current() && !controller.signal.aborted && onApply(result)) close();
        } catch {
            if (current() && !controller.signal.aborted) setError(true);
        } finally {
            if (applying.current === controller) {
                applying.current = null;
                setBusy(false);
            }
        }
    }
    return (
        <section className="rounded border p-3 space-y-2">
            <h3 className="font-semibold">{t('threshold.title')}</h3>
            <p className="text-sm text-muted-foreground">{t('threshold.summary')}</p>
            <button
                className={buttonStyle}
                disabled={!imageSrc || blocked}
                onClick={() => {
                    if (blocked) return;
                    const current = [
                        ...new Set(
                            currentColors
                                .filter((color) => /^#[0-9a-f]{6}$/i.test(color))
                                .map((color) => color.toUpperCase())
                        ),
                    ].slice(0, 64);
                    if (current.length === 1) current.push(current[0]);
                    if (current.length >= 2) {
                        setColors(current);
                        if (thresholds.length !== current.length - 1)
                            setThresholds(evenThresholds(current.length));
                    }
                    setOriginal(false);
                    setOpen(true);
                }}
            >
                {t('threshold.open')}
            </button>
            {open && (
                <dialog
                    ref={dialog}
                    aria-label={t('threshold.title')}
                    onCancel={(e) => {
                        e.preventDefault();
                        close();
                    }}
                    className="fixed inset-0 m-auto w-[min(1100px,95vw)] max-h-[95vh] overflow-auto bg-card text-foreground border rounded-xl p-5 shadow-xl backdrop:bg-black/70"
                >
                    <h2 className="text-xl font-semibold">{t('threshold.title')}</h2>
                    <p className="text-sm my-2">{t('threshold.help')}</p>
                    <fieldset
                        disabled={busy || blocked}
                        className="grid md:grid-cols-[1fr_300px] gap-6"
                    >
                        <div className="min-w-0">
                            <div className="bg-muted flex justify-center items-center h-[min(52vh,550px)]">
                                <canvas
                                    ref={canvas}
                                    data-testid="threshold-preview"
                                    style={{
                                        maxWidth: '100%',
                                        maxHeight: '100%',
                                        objectFit: 'contain',
                                    }}
                                />
                            </div>
                            <label className="flex gap-2 mt-3">
                                <input
                                    type="checkbox"
                                    checked={original}
                                    onChange={(e) => setOriginal(e.target.checked)}
                                />
                                {t('threshold.original')}
                            </label>
                            <div className="mt-6 px-3 pb-7">
                                <Slider.Root
                                    min={1}
                                    max={255}
                                    step={1}
                                    minStepsBetweenThumbs={1}
                                    value={thresholds}
                                    onValueChange={setThresholds}
                                    className="relative flex items-center w-full h-10 touch-none select-none"
                                >
                                    <Slider.Track
                                        className="relative grow h-5 rounded border"
                                        style={{
                                            background: 'linear-gradient(to right, #000, #fff)',
                                        }}
                                    />
                                    {thresholds.map((value, i) => (
                                        <Slider.Thumb
                                            key={i}
                                            aria-label={t('threshold.boundary', { n: i + 1 })}
                                            className="block relative w-5 h-10 cursor-ew-resize focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                                        >
                                            <span
                                                style={{
                                                    position: 'absolute',
                                                    top: 20,
                                                    left: 0,
                                                    width: 20,
                                                    height: 17,
                                                    filter: 'drop-shadow(0 0 1px white) drop-shadow(0 1px 1px black)',
                                                }}
                                            >
                                                <span
                                                    data-testid="threshold-marker"
                                                    style={{
                                                        display: 'block',
                                                        width: '100%',
                                                        height: '100%',
                                                        clipPath:
                                                            'polygon(50% 0, 100% 100%, 0 100%)',
                                                        background: `linear-gradient(to right, ${colors[i]} 50%, ${colors[i + 1]} 50%)`,
                                                    }}
                                                />
                                            </span>
                                            <span className="absolute top-9 left-1/2 -translate-x-1/2 text-xs font-mono">
                                                {value}
                                            </span>
                                        </Slider.Thumb>
                                    ))}
                                </Slider.Root>
                            </div>
                        </div>
                        <div className="space-y-3 max-h-[65vh] overflow-auto">
                            <label className="block space-y-1">
                                {t('threshold.cached')}
                                <select
                                    aria-label={t('threshold.cached')}
                                    value=""
                                    className="w-full border rounded p-2 bg-background"
                                    onChange={(e) => {
                                        const palette = palettes.find(
                                            (p) => p.id === e.target.value
                                        );
                                        if (
                                            !palette ||
                                            palette.colors.length < 2 ||
                                            palette.colors.length > 64
                                        )
                                            return;
                                        const normalized = palette.colors.map(toHex6);
                                        if (!normalized.every((color): color is string => !!color))
                                            return;
                                        setColors(normalized);
                                        if (palette.colors.length !== colors.length)
                                            setThresholds(evenThresholds(palette.colors.length));
                                    }}
                                >
                                    <option value="">{t('threshold.chooseCached')}</option>
                                    {palettes
                                        .filter(
                                            (p) => p.colors.length >= 2 && p.colors.length <= 64
                                        )
                                        .map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.label}
                                            </option>
                                        ))}
                                </select>
                            </label>
                            <label className="flex items-center justify-between">
                                {t('threshold.count')}
                                <ThresholdNumberInput
                                    label={t('threshold.count')}
                                    min={2}
                                    max={64}
                                    value={colors.length}
                                    onChange={changeCount}
                                />
                            </label>
                            <button
                                className={buttonStyle}
                                onClick={() => setThresholds(evenThresholds(colors.length))}
                            >
                                {t('threshold.reset')}
                            </button>
                            {colors.map((color, i) => (
                                <div key={bands[i].id} className="border rounded p-2 space-y-2">
                                    <label className="flex items-center gap-2">
                                        <input
                                            type="color"
                                            aria-label={t('threshold.color', { n: i + 1 })}
                                            value={color}
                                            onChange={(e) =>
                                                setColors((prev) =>
                                                    prev.map((c, n) =>
                                                        n === bands[i].id ? e.target.value : c
                                                    )
                                                )
                                            }
                                        />
                                        <span>{t('threshold.color', { n: i + 1 })}</span>
                                        <span className="text-xs ml-auto">
                                            {i ? thresholds[i - 1] : 0}–
                                            {i < thresholds.length ? thresholds[i] - 1 : 255}
                                        </span>
                                    </label>
                                    {i < thresholds.length && (
                                        <label className="flex justify-between items-center text-sm">
                                            {t('threshold.boundary', { n: i + 1 })}
                                            <ThresholdNumberInput
                                                label={t('threshold.value', { n: i + 1 })}
                                                min={i ? thresholds[i - 1] + 1 : 1}
                                                max={
                                                    i + 1 < thresholds.length
                                                        ? thresholds[i + 1] - 1
                                                        : 255
                                                }
                                                value={thresholds[i]}
                                                onChange={(value) => changeThreshold(i, value)}
                                            />
                                        </label>
                                    )}
                                </div>
                            ))}
                        </div>
                    </fieldset>
                    {(error || previewError) && <p role="alert">{t('threshold.error')}</p>}
                    <div className="flex justify-end gap-3 mt-4">
                        <button className={buttonStyle} onClick={close}>
                            {t('threshold.cancel')}
                        </button>
                        <button
                            className={buttonStyle}
                            disabled={!source || busy || blocked}
                            onClick={apply}
                        >
                            {t(busy ? 'threshold.applying' : 'threshold.apply')}
                        </button>
                    </div>
                </dialog>
            )}
        </section>
    );
}
