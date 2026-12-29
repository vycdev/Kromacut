/**
 * Frees a typed array's memory now instead of at some later garbage collection, where the browser
 * can (Chrome 114, Safari 17.4, Firefox 122). The array is empty afterwards. Large jobs that make
 * one big buffer after another use this, since a worker may otherwise hold many of them at once.
 */
export function freeBuffer(values: unknown): void {
    if (!ArrayBuffer.isView(values)) return;
    (values.buffer as ArrayBuffer & { transfer?: (length: number) => ArrayBuffer }).transfer?.(0);
}
