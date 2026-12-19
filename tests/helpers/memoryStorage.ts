import test from 'node:test';

export function createMemoryStorage(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    return {
        values,
        get length() {
            return values.size;
        },
        key: (index: number) => [...values.keys()][index] ?? null,
        clear: () => values.clear(),
        getItem: (key: string) => (values.has(key) ? values.get(key)! : null),
        setItem: (key: string, value: string) => {
            values.set(key, value);
        },
        removeItem: (key: string) => {
            values.delete(key);
        },
    };
}

export type MemoryStorage = ReturnType<typeof createMemoryStorage>;

// The suite imports many test files in one process. Restore even a native
// localStorage getter without accessing the user's storage.
export function testWithStorage(name: string, run: (storage: Storage) => void | Promise<void>) {
    return test(name, (t) => {
        const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
        const storage = createMemoryStorage();
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
        t.after(() => {
            if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
            else Reflect.deleteProperty(globalThis, 'localStorage');
        });
        return run(storage);
    });
}
