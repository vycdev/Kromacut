import { useEffect, useMemo, useState } from 'react';
import { docs, loadTranslatedDoc } from '@/docs';
import type { AppLanguage } from '@/lib/languagePreferences';
import {
    createDocSearchIndex,
    searchDocs,
    type DocSearchIndex,
    type DocSearchResult,
} from '@/lib/docs/search';

/**
 * Searches every guide in `language`. The guides load when the first query arrives, as a
 * translated guide is its own download.
 */
export function useDocSearch(query: string, language: AppLanguage) {
    const [loaded, setLoaded] = useState<{ language: AppLanguage; index: DocSearchIndex } | null>(
        null
    );
    const [failedFor, setFailedFor] = useState<string | null>(null);
    const searching = query.trim() !== '';
    const index = loaded?.language === language ? loaded.index : null;

    useEffect(() => {
        if (!searching || index) return;
        let current = true;
        Promise.all(docs.map((doc) => loadTranslatedDoc(language, doc.meta.slug)))
            .then((records) => {
                if (!current) return;
                setLoaded({ language, index: createDocSearchIndex(records) });
                setFailedFor(null);
            })
            .catch((error) => {
                console.warn('The guides could not be loaded for search', error);
                if (current) setFailedFor(query);
            });
        return () => {
            current = false;
        };
        // Typing on after a failure tries again.
    }, [searching, index, language, query]);

    const results = useMemo<DocSearchResult[] | null>(
        () => (searching && index ? searchDocs(index, query) : null),
        [searching, index, query]
    );
    return { searching, results, failed: searching && !index && failedFor === query };
}
