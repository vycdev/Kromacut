import { useState } from 'react';
import type { MessageCode } from '../types';

export function useProcessingState() {
    const [isQuantizing, setIsQuantizing] = useState(false);
    const [isDedithering, setIsDedithering] = useState(false);
    const [isCleaningColors, setIsCleaningColors] = useState(false);
    /** The job running, shown when its steps carry no label of their own. */
    const [processingLabel, setProcessingLabel] = useState<MessageCode | null>(null);
    const [processingProgress, setProcessingProgress] = useState(0);
    const [processingIndeterminate, setProcessingIndeterminate] = useState(false);

    return {
        isQuantizing,
        setIsQuantizing,
        isDedithering,
        setIsDedithering,
        isCleaningColors,
        setIsCleaningColors,
        processingLabel,
        setProcessingLabel,
        processingProgress,
        setProcessingProgress,
        processingIndeterminate,
        setProcessingIndeterminate,
    };
}
