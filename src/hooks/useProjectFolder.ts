import { useCallback, useEffect, useState } from 'react';
import {
    chooseProjectFolder,
    forgetProjectFolder,
    loadProjectFolder,
    supportsProjectFolder,
    type ProjectFolder,
} from '../lib/projectFolder';
import { translate } from '../lib/i18n';
import { shelfError, type ShelfProblem } from '../lib/projectShelf';

/** The folder projects are saved in (#328), for Settings and the project menu. */
export interface ProjectFolderSetting {
    /** False where the browser cannot save to a folder: Firefox and Safari. */
    supported: boolean;
    folder: ProjectFolder | null;
    /** The saved folder is still being looked up, so null does not mean there is none. */
    loading: boolean;
    /** Why the last choice failed. */
    problem: ShelfProblem | null;
    /** False when the user cancels or the folder cannot be used. */
    choose: () => Promise<boolean>;
    forget: () => Promise<void>;
    dismissProblem: () => void;
}

/** Why a folder could not be used, as a `common` key. */
export const folderProblemKey = (problem: ShelfProblem) =>
    problem === 'readOnly' || problem === 'denied'
        ? 'common:settings.folderNotWritable'
        : 'common:settings.folderFailed';

export function useProjectFolder(): ProjectFolderSetting {
    const [supported] = useState(supportsProjectFolder);
    const [folder, setFolder] = useState<ProjectFolder | null>(null);
    const [loading, setLoading] = useState(supported);
    const [problem, setProblem] = useState<ShelfProblem | null>(null);
    const dismissProblem = useCallback(() => setProblem(null), []);
    useEffect(() => {
        let current = true;
        void loadProjectFolder().then((saved) => {
            if (!current) return;
            // A folder chosen meanwhile wins.
            if (saved) setFolder((chosen) => chosen ?? saved);
            setLoading(false);
        });
        return () => {
            current = false;
        };
    }, []);
    return {
        supported,
        folder,
        loading,
        problem,
        dismissProblem,
        choose: async () => {
            setProblem(null);
            try {
                const chosen = await chooseProjectFolder(
                    translate('common:settings.folderChoose'),
                    folder
                );
                if (chosen) setFolder(chosen);
                return !!chosen;
            } catch (error) {
                console.warn('The project folder could not be used', error);
                setProblem(shelfError(error).problem);
                return false;
            }
        },
        forget: async () => {
            setProblem(null);
            try {
                await forgetProjectFolder();
                setFolder(null);
            } catch (error) {
                console.warn('The project folder could not be forgotten', error);
                setProblem(shelfError(error).problem);
            }
        },
    };
}
