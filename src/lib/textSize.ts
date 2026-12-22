import { STORAGE_KEYS } from './storageKeys.ts';
import { createEnumPreference } from './storedPreference.ts';

export const TEXT_SIZES = ['normal', 'large', 'larger'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

const textSize = createEnumPreference<TextSize>(STORAGE_KEYS.textSize, TEXT_SIZES, 'normal');

export const getStoredTextSize = (): TextSize => textSize.load();

export const saveTextSize = (size: TextSize) => textSize.save(size);

/** `index.css` scales the page by this attribute; normal leaves the browser's own size. */
export const applyTextSize = (size: TextSize) => {
    if (size === 'normal') delete document.documentElement.dataset.textSize;
    else document.documentElement.dataset.textSize = size;
};
