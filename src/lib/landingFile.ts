/**
 * The file chosen on the landing page, for the app that opens with it. It only waits in memory, so
 * nothing is stored or sent; both pages are the same document.
 */
let waiting: File | null = null;

export function handOverFile(file: File): void {
    waiting = file;
}

/** Hands the file out once. */
export function takeHandedOverFile(): File | null {
    const file = waiting;
    waiting = null;
    return file;
}
