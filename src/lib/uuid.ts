/** A random version 4 UUID, for 3MF p:UUID attributes and record ids. */
export function randomUuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
        const random = (Math.random() * 16) | 0;
        return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
    });
}
