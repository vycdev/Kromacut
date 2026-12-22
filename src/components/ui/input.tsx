import * as React from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';
import { decimalSeparator } from '@/lib/numberFormat';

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

/** Both "." and "," are read as the decimal point, so either keyboard habit works. */
const toCanonical = (text: string) => text.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');

/** A whole number or a decimal, possibly still being typed ("0." or ".5"); "" clears the field. */
const isNumberText = (text: string) => text === '' || /^[-+]?(\d+\.?\d*|\.\d+)$/.test(text);

/** Compares field texts by the number they mean, so "0.50" and "0.5" match. */
const sameNumber = (a: string, b: string) =>
    a.trim() === '' || b.trim() === '' ? a.trim() === b.trim() : Number(a) === Number(b);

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
 *
 * While someone types, the field keeps their text ("0," on the way to "0,6") and passes on only
 * text that reads as a number. A new `value` from the parent replaces the text unless it means
 * the same number. On blur the field shows `value` again.
 */
const NumberInput = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
    ({ className, value, onChange, onBlur, onKeyDown, min, max, step, ...props }, ref) => {
        const { i18n } = useTranslation();
        const separator = decimalSeparator(i18n.resolvedLanguage);
        const canonical = value === undefined || value === null ? '' : String(value);
        const shown = separator === '.' ? canonical : canonical.replace('.', separator);
        const [draft, setDraft] = React.useState<string | null>(null);
        const [seen, setSeen] = React.useState(canonical);
        if (seen !== canonical) {
            setSeen(canonical);
            if (draft !== null && !sameNumber(toCanonical(draft), canonical)) setDraft(null);
        }
        const numeric = Number(canonical);
        const stepBy = (direction: 1 | -1, event: React.KeyboardEvent<HTMLInputElement>) => {
            const size = Number(step) > 0 ? Number(step) : 1;
            const decimals = (String(step ?? 1).split('.')[1] ?? '').length;
            const start = canonical.trim() === '' || !Number.isFinite(numeric) ? 0 : numeric;
            let next = Math.round((start + direction * size) / size) * size;
            if (min !== undefined && min !== '') next = Math.max(Number(min), next);
            if (max !== undefined && max !== '') next = Math.min(Number(max), next);
            setDraft(null);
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
                value={draft ?? shown}
                onChange={(event) => {
                    const text = event.currentTarget.value;
                    setDraft(text);
                    const typed = toCanonical(text);
                    if (isNumberText(typed)) onChange?.(withValue(event, typed));
                }}
                onBlur={(event) => {
                    const typed = toCanonical(event.currentTarget.value);
                    setDraft(null);
                    onBlur?.(withValue(event, isNumberText(typed) ? typed : canonical));
                }}
                onKeyDown={(event) => {
                    if (
                        (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
                        !props.readOnly &&
                        !props.disabled
                    ) {
                        event.preventDefault();
                        stepBy(event.key === 'ArrowUp' ? 1 : -1, event);
                    }
                    const typed = toCanonical(event.currentTarget.value);
                    // Escape drops text that isn't a number yet, such as "-", before anything else.
                    if (event.key === 'Escape' && draft !== null && !isNumberText(typed)) {
                        event.preventDefault();
                        event.stopPropagation();
                        setDraft(null);
                    }
                    onKeyDown?.(withValue(event, isNumberText(typed) ? typed : canonical));
                }}
                {...props}
            />
        );
    }
);
NumberInput.displayName = 'NumberInput';

export { Input, NumberInput };
