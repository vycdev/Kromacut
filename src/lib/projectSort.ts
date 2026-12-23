import { STORAGE_KEYS } from './storageKeys.ts';
import { createEnumPreference } from './storedPreference.ts';

export type ProjectSort = 'modified' | 'name';

/** Order of the Projects page. */
export const projectSortPreference = createEnumPreference<ProjectSort>(
    STORAGE_KEYS.projectSort,
    ['modified', 'name'],
    'modified'
);
