type ThreeDWorkspace = typeof import('../components/threeDWorkspace');

let request: Promise<ThreeDWorkspace> | undefined;
let retries = 0;

/**
 * The code of the 3D model tab, half of the app. It loads right after the start screen is up, so
 * that screen does not wait for it. After a failure the next call tries again.
 */
export function loadThreeDWorkspace(): Promise<ThreeDWorkspace> {
    request ??= (retries ? loadAgain() : import('../components/threeDWorkspace')).catch(
        (error: unknown) => {
            request = undefined;
            retries++;
            throw error;
        }
    );
    return request;
}

/** Browsers remember that a script failed by its address, so this asks for it under another one. */
function loadAgain(): Promise<ThreeDWorkspace> {
    const link = document.querySelector<HTMLLinkElement>(
        'link[rel="modulepreload"][href*="/threeDWorkspace-"]'
    );
    if (!link) return import('../components/threeDWorkspace');
    return import(/* @vite-ignore */ `${link.href}?retry=${retries}`);
}
