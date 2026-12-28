/** One rebuilt undo step for the history image worker. The buffer holds its RGBA pixels. */
export interface HistoryImageRequest {
    id: number;
    buffer: ArrayBuffer;
    width: number;
    height: number;
}

export type HistoryImageResponse =
    | { id: number; image: Blob; checksum: string }
    | { id: number; error: string };
