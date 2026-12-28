import {
    createElement,
    startTransition,
    useEffect,
    useState,
    type ComponentType,
    type ReactNode,
} from 'react';

type Result<P> = { Component: ComponentType<P> } | { error: unknown };

/**
 * A component whose code loads when it is first shown, in place of React's `lazy` and `Suspense`.
 * Once `Suspense` shows a fallback, React keeps it up for 300 ms even if the code takes 5 ms.
 * This shows `loading` only until the code is there. Like `lazy`, it loads once, and an error
 * while loading is thrown to the nearest error boundary.
 */
export function onDemand<P extends object>(
    load: () => Promise<{ default: ComponentType<P> }>,
    loading: () => ReactNode = () => null
): ComponentType<P> {
    let request: Promise<Result<P>> | undefined;
    let result: Result<P> | undefined;
    const start = () =>
        (request ??= load()
            .then(
                (module): Result<P> => ({ Component: module.default }),
                (error: unknown): Result<P> => ({ error })
            )
            .then((settled) => (result = settled)));

    return function OnDemand(props: P) {
        const [shown, setShown] = useState(() => {
            // Ask for the code now; an effect would wait for the loading state to paint.
            void start();
            return result;
        });
        useEffect(() => {
            if (shown) return;
            let mounted = true;
            void start().then((settled) => {
                // Drawn in slices, as with `Suspense`, so a big page does not block input.
                if (mounted) startTransition(() => setShown(settled));
            });
            return () => {
                mounted = false;
            };
        }, [shown]);

        if (!shown) return loading();
        if ('error' in shown) throw shown.error;
        return createElement(shown.Component, props);
    };
}
