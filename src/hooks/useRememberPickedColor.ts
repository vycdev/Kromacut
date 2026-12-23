import { useEffect, useRef } from 'react';
import { completeHexColor, rememberColor } from '@/lib/recentColors';

/** Remembers `color` when the picker closes, if it changed while it was open. */
export function useRememberPickedColor(color: string) {
    const latest = useRef(color);
    useEffect(() => {
        latest.current = color;
    }, [color]);
    useEffect(() => {
        const opened = completeHexColor(latest.current);
        return () => {
            if (completeHexColor(latest.current) !== opened) rememberColor(latest.current);
        };
    }, []);
}
