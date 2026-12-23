/** An immutable set of marked pixels in an image of `width` × `height`. Never empty. */
export interface ImportantArea {
    readonly width: number;
    readonly height: number;
    /**
     * Start and length of each run, over row-major pixel indices. Runs ascend, never touch, and
     * may continue from one row into the next.
     */
    readonly runs: Uint32Array;
}
