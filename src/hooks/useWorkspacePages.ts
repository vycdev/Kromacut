import { useCallback, useEffect, useState } from 'react';
import { defaultDocSlug } from '../docs/defaultSlug';
import { buildDocsPath, parseDocsLocation } from '../lib/docs/navigation';
import { PROJECTS_HASH, isDocsRoute, markLaunched } from '../lib/routes';
import { applyAppSeo } from '../lib/seo';

/**
 * The pages that cover the workspace, the guides and Projects, in step with the address bar.
 * `workspacePath` is the workspace's own address.
 */
export function useWorkspacePages(workspacePath: string) {
    const [docsOpen, setDocsOpen] = useState(() => isDocsRoute(window.location.pathname));
    // The Projects page covers the workspace the same way the guides do.
    const [projectsOpen, setProjectsOpen] = useState(
        () => !docsOpen && window.location.hash === PROJECTS_HASH
    );

    useEffect(() => {
        const syncLocation = () => {
            const docs = isDocsRoute(window.location.pathname);
            setDocsOpen(docs);
            setProjectsOpen(!docs && window.location.hash === PROJECTS_HASH);
        };
        window.addEventListener('hashchange', syncLocation);
        window.addEventListener('popstate', syncLocation);
        // The address may have changed since the first render.
        syncLocation();
        return () => {
            window.removeEventListener('hashchange', syncLocation);
            window.removeEventListener('popstate', syncLocation);
        };
    }, []);

    useEffect(() => {
        if (!docsOpen) {
            markLaunched();
            applyAppSeo();
        }
    }, [docsOpen]);

    const backToApp = useCallback(() => {
        setDocsOpen(false);
        setProjectsOpen(false);
        if (isDocsRoute(window.location.pathname) || window.location.hash === PROJECTS_HASH) {
            window.history.pushState(null, '', workspacePath);
        }
    }, [workspacePath]);

    const openProjects = () => {
        setProjectsOpen(true);
        if (window.location.hash !== PROJECTS_HASH) {
            window.history.pushState(null, '', `${workspacePath}${PROJECTS_HASH}`);
        }
    };

    const openDocs = () => {
        setProjectsOpen(false);
        setDocsOpen(true);
        if (!parseDocsLocation(window.location)) {
            window.history.pushState(null, '', buildDocsPath(defaultDocSlug));
        }
    };

    return {
        docsOpen,
        projectsOpen,
        workspaceCovered: docsOpen || projectsOpen,
        backToApp,
        openProjects,
        openDocs,
    };
}
