import { useEffect, useState } from 'react';
import { loadTranslatedDoc } from '@/docs';
import { preloadTranslatedDiagrams } from '@/docs/assets';
import type { AppLanguage } from '@/lib/languagePreferences';
import type { DocRecord } from '@/types/docs';

export function useLocalizedDoc(canonical: DocRecord | undefined, language: AppLanguage) {
    const [result, setResult] = useState<{ key: string; doc?: DocRecord; failed?: boolean }>();
    const [attempt, setAttempt] = useState(0);
    const slug = canonical?.meta.slug;
    const content = canonical?.content;
    const key = `${language}/${slug}`;
    useEffect(() => {
        if (!slug || !content || language === 'en') return;
        let cancelled = false;
        const text = loadTranslatedDoc(language, slug);
        preloadTranslatedDiagrams(content, language);
        void text
            .then((doc) => {
                if (!cancelled) setResult({ key, doc });
            })
            .catch(() => {
                if (!cancelled) setResult({ key, failed: true });
            });
        return () => {
            cancelled = true;
        };
    }, [language, slug, content, key, attempt]);
    return {
        doc: language === 'en' ? canonical : result?.key === key ? result.doc : undefined,
        failed: language !== 'en' && result?.key === key && result.failed,
        retry: () => {
            setResult(undefined);
            setAttempt((value) => value + 1);
        },
    };
}
