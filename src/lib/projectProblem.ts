import { ShelfError, shelfError } from './projectShelf.ts';

const CODES = ['version', 'tooLarge', 'imageTooLarge'] as const;

export type ProjectProblem =
    | (typeof CODES)[number]
    | 'folderMissing'
    | 'folderDenied'
    | 'folderReadOnly'
    | 'folderFull';

/** The likely cause of a failed save or open, as a `workspace:project` key; null when unknown. */
export function projectProblem(error: unknown): ProjectProblem | null {
    if (error instanceof ShelfError || typeof error === 'string') {
        switch (shelfError(error).problem) {
            case 'missing':
                return 'folderMissing';
            case 'denied':
                return 'folderDenied';
            case 'readOnly':
                return 'folderReadOnly';
            case 'full':
                return 'folderFull';
            default:
                return null;
        }
    }
    const message = error instanceof Error ? error.message : '';
    return CODES.find((code) => code === message) ?? null;
}
