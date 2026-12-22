import { useRef, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
    DEFAULT_PREVIEW_LIGHT,
    getPreviewLight,
    previewLightAngles,
    resetPreviewLight,
    setPreviewLight,
    subscribePreviewLight,
} from '../lib/previewLight';

const KEY_STEP = 0.1;
const KEY_MOVES: Record<string, [number, number]> = {
    ArrowLeft: [-KEY_STEP, 0],
    ArrowRight: [KEY_STEP, 0],
    ArrowUp: [0, KEY_STEP],
    ArrowDown: [0, -KEY_STEP],
};
/** Keeps the dot inside the ball, in percent of its size. */
const REACH = 40;

/** A small lit ball, seen from above: its dot is where the 3D preview's light stands. */
export function PreviewLightControl() {
    const { t } = useTranslation('workspace');
    const light = useSyncExternalStore(subscribePreviewLight, getPreviewLight);
    const ballRef = useRef<HTMLDivElement>(null);
    const { height, turn } = previewLightAngles(light);
    const left = `${50 + light.x * REACH}%`;
    const top = `${50 - light.y * REACH}%`;

    const moveTo = (event: PointerEvent<HTMLDivElement>) => {
        const ball = event.currentTarget.getBoundingClientRect();
        const radius = (ball.width * REACH) / 100;
        setPreviewLight(
            (event.clientX - ball.left - ball.width / 2) / radius,
            (ball.top + ball.height / 2 - event.clientY) / radius
        );
    };
    const onKeyDown = (event: KeyboardEvent) => {
        const move = KEY_MOVES[event.key];
        if (!move) return;
        event.preventDefault();
        setPreviewLight(light.x + move[0], light.y + move[1]);
    };

    return (
        <div className="mt-1.5 flex items-center gap-1 border-t border-border px-2 pt-2 pb-1">
            <span className="text-sm">{t('previewActions.light')}</span>
            {light !== DEFAULT_PREVIEW_LIGHT && (
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                        resetPreviewLight();
                        // This button goes away.
                        ballRef.current?.focus({ preventScroll: true });
                    }}
                    title={t('previewActions.lightReset')}
                    aria-label={t('previewActions.lightReset')}
                    data-testid="preview-light-reset"
                    className="size-7 text-muted-foreground"
                >
                    <RotateCcw className="size-3.5" aria-hidden />
                </Button>
            )}
            <div
                ref={ballRef}
                role="slider"
                tabIndex={0}
                aria-label={t('previewActions.lightDirection')}
                aria-valuemin={0}
                aria-valuemax={360}
                aria-valuenow={Math.round(turn)}
                aria-valuetext={t('previewActions.lightAngles', {
                    turn: Math.round(turn),
                    height: Math.round(height),
                })}
                onKeyDown={onKeyDown}
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    moveTo(event);
                }}
                onPointerMove={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) moveTo(event);
                }}
                data-testid="preview-light"
                className="relative ml-auto size-16 shrink-0 cursor-pointer touch-none rounded-full border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{
                    background: `radial-gradient(circle at ${left} ${top}, #fff, #a9b1bd 45%, #4b5461)`,
                }}
            >
                <span
                    className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow"
                    style={{ left, top }}
                    aria-hidden
                />
            </div>
        </div>
    );
}
