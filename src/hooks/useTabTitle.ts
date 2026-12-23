import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { translate } from '../lib/i18n';

/**
 * Names the browser tab after the project, and says how far a 3D build is while it runs. A build
 * that finishes while you are elsewhere leaves "Ready" there until you come back.
 *
 * Returns the function that takes the build's percentage. It writes the title without rendering
 * the app for every percent.
 */
export function useTabTitle({
    active,
    name,
    building,
    modelReady,
}: {
    /** False while the guides are open, which name the tab themselves. */
    active: boolean;
    /** The project's name; empty while it has none. */
    name: string;
    building: boolean;
    modelReady: boolean;
}) {
    const { t } = useTranslation('common');
    const [ready, setReady] = useState(false);
    const wasBuildingRef = useRef(false);
    useEffect(() => {
        const finished = wasBuildingRef.current && !building;
        wasBuildingRef.current = building;
        if (building) setReady(false);
        else if (finished) setReady(modelReady && !document.hasFocus());
    }, [building, modelReady]);
    useEffect(() => {
        if (!ready) return;
        const seen = () => {
            if (!document.hidden) setReady(false);
        };
        window.addEventListener('focus', seen);
        document.addEventListener('visibilitychange', seen);
        return () => {
            window.removeEventListener('focus', seen);
            document.removeEventListener('visibilitychange', seen);
        };
    }, [ready]);

    const percentRef = useRef(0);
    const writeTitle = useCallback(() => {
        if (!active) return;
        const project = name ? `${name} | Kromacut` : translate('public:seo.appTitle');
        const status = building ? `${percentRef.current}%` : ready ? t('app.tabReady') : null;
        document.title = status ? `${status} · ${project}` : project;
        // `t` changes with the language, when main.tsx has just set the default title again.
    }, [active, name, building, ready, t]);
    useEffect(() => {
        if (!building) percentRef.current = 0;
        writeTitle();
    }, [building, writeTitle]);

    const writeTitleRef = useRef(writeTitle);
    useEffect(() => {
        writeTitleRef.current = writeTitle;
    }, [writeTitle]);
    return useCallback((percent: number) => {
        percentRef.current = percent;
        writeTitleRef.current();
    }, []);
}
