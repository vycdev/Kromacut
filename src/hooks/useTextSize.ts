import { useCallback, useEffect, useState } from 'react';
import { STORAGE_KEYS } from '@/lib/storageKeys';
import { applyTextSize, getStoredTextSize, saveTextSize, type TextSize } from '@/lib/textSize';

/** The saved text size, applied to the page and followed across tabs. */
export function useTextSize() {
    const [textSize, setTextSize] = useState<TextSize>(getStoredTextSize);

    useEffect(() => applyTextSize(textSize), [textSize]);

    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            if (event.key === STORAGE_KEYS.textSize || event.key === null) {
                setTextSize(getStoredTextSize());
            }
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);

    const change = useCallback((next: TextSize) => {
        saveTextSize(next);
        setTextSize(next);
    }, []);

    return [textSize, change] as const;
}
