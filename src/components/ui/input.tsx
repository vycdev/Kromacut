import * as React from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
    ({ className, type, ...props }, ref) => {
        return (
            <input
                type={type}
                className={cn(
                    'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
                    className
                )}
                ref={ref}
                {...props}
            />
        );
    }
);
Input.displayName = 'Input';

/** The app language's decimal separator, such as "." in English and "," in German. */
function decimalSeparator(language: string | undefined): string {
    try {
        return (
            new Intl.NumberFormat(language).formatToParts(1.5).find((p) => p.type === 'decimal')
                ?.value ?? '.'
        );
    } catch {
        return '.';
    }
}

/** Both "." and "," are read as the decimal point, so either keyboard habit works. */
const toCanonical = (text: string) => text.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');

/** Gives a handler the same event, with the field's value in canonical "0.42" form. */
function withValue<E extends React.SyntheticEvent<HTMLInputElement>>(event: E, value: string): E {
    const input = event.currentTarget;
    const target = new Proxy(input, {
        get(node, key) {
            if (key === 'value') return value;
            const member = Reflect.get(node, key, node);
            return typeof member === 'function' ? member.bind(node) : member;
        },
    });
    return Object.create(event, {
        target: { value: target },
        currentTarget: { value: target },
    }) as E;
}

/**
 * A decimal field that shows numbers the way the app language writes them (0.42 in English,
 * 0,42 in German) instead of following the operating system region, as a browser number field
 * does. Its handlers still read `event.target.value` in canonical "0.42" form, and `value` takes
 * that form too. Arrow keys step by `step` within `min` and `max`, like a number field.
 */
const NumberInput = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
    ({ className, value, onChange, onBlur, onKeyDown, min, max, step, ...props }, ref) => {
        const { i18n } = useTranslation();
        const separator = decimalSeparator(i18n.resolvedLanguage);
        const canonical = value === undefined || value === null ? '' : String(value);
        const shown = separator === '.' ? canonical : canonical.replace('.', separator);
        const numeric = Number(canonical);
        const stepBy = (direction: 1 | -1, event: React.KeyboardEvent<HTMLInputElement>) => {
            const size = Number(step) > 0 ? Number(step) : 1;
            const decimals = (String(step ?? 1).split('.')[1] ?? '').length;
            const start = canonical.trim() === '' || !Number.isFinite(numeric) ? 0 : numeric;
            let next = Math.round((start + direction * size) / size) * size;
            if (min !== undefined && min !== '') next = Math.max(Number(min), next);
            if (max !== undefined && max !== '') next = Math.min(Number(max), next);
            onChange?.(
                withValue(
                    event as unknown as React.ChangeEvent<HTMLInputElement>,
                    next.toFixed(decimals)
                )
            );
        };
        return (
            <input
                type="text"
                inputMode="decimal"
                role="spinbutton"
                autoComplete="off"
                aria-valuenow={
                    canonical.trim() !== '' && Number.isFinite(numeric) ? numeric : undefined
                }
                aria-valuemin={min === undefined || min === '' ? undefined : Number(min)}
                aria-valuemax={max === undefined || max === '' ? undefined : Number(max)}
                className={cn(
                    'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
                    className
                )}
                ref={ref}
                value={shown}
                onChange={(event) =>
                    onChange?.(withValue(event, toCanonical(event.currentTarget.value)))
                }
                onBlur={(event) =>
                    onBlur?.(withValue(event, toCanonical(event.currentTarget.value)))
                }
                onKeyDown={(event) => {
                    if (
                        (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
                        !props.readOnly &&
                        !props.disabled
                    ) {
                        event.preventDefault();
                        stepBy(event.key === 'ArrowUp' ? 1 : -1, event);
                    }
                    onKeyDown?.(withValue(event, toCanonical(event.currentTarget.value)));
                }}
                {...props}
            />
        );
    }
);
NumberInput.displayName = 'NumberInput';

export { Input, NumberInput };
