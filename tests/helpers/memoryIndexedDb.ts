/** The small part of IndexedDB that the browser's project copies use, kept in memory. */

type Key = string | number | Key[];

/** Numbers sort before text, and text before arrays, as in IndexedDB. */
function compare(a: Key, b: Key): number {
    const rank = (key: Key) => (Array.isArray(key) ? 2 : typeof key === 'string' ? 1 : 0);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (!Array.isArray(a) || !Array.isArray(b)) return a < b ? -1 : a > b ? 1 : 0;
    for (let index = 0; index < Math.min(a.length, b.length); index++) {
        const order = compare(a[index], b[index]);
        if (order) return order;
    }
    return a.length - b.length;
}

class KeyRange {
    readonly lower: Key;
    readonly upper: Key;
    constructor(lower: Key, upper: Key) {
        this.lower = lower;
        this.upper = upper;
    }
    static bound = (lower: Key, upper: Key) => new KeyRange(lower, upper);
    has = (key: Key) => compare(key, this.lower) >= 0 && compare(key, this.upper) <= 0;
}

interface Row {
    key: Key;
    value: unknown;
}

const bytesOf = (rows: Row[]) =>
    rows.reduce((sum, { value }) => sum + ((value as ArrayBuffer).byteLength ?? 0), 0);

/** Installs the database and returns its rows by store, with a log of the reads of values. */
export function installMemoryIndexedDb() {
    const stores: Record<string, Row[]> = {};
    const keyPaths: Record<string, string | undefined> = {};
    const memory = { stores, reads: [] as Key[], quota: Infinity };

    const transaction = (names: string | string[]) => {
        const before = structuredClone([names].flat().map((name) => [name, stores[name]] as const));
        let waiting = 0;
        let ended = false;
        const handlers: Record<string, ((event?: unknown) => void) | null> = {};
        const end = (error?: unknown) => {
            if (ended) return;
            ended = true;
            if (error !== undefined) for (const [name, rows] of before) stores[name] = rows;
            handlers.error = null;
            (error === undefined ? tx.oncomplete : tx.onabort)?.();
        };
        const request = (run: () => unknown) => {
            if (ended) throw new DOMException('ended', 'TransactionInactiveError');
            const made: Record<string, unknown> = {};
            waiting++;
            setImmediate(() => {
                try {
                    made.result = run();
                    (made.onsuccess as () => void)?.();
                } catch (error) {
                    made.error = error;
                    tx.error = error;
                    (made.onerror as () => void)?.();
                    end(error);
                }
                // The transaction commits once a turn passes without another request.
                setImmediate(() => --waiting === 0 && end());
            });
            return made;
        };
        const objectStore = (name: string) => {
            const matching = (query?: Key | KeyRange) =>
                stores[name].filter(({ key }) =>
                    query === undefined
                        ? true
                        : query instanceof KeyRange
                          ? query.has(key)
                          : compare(key, query) === 0
                );
            const without = (query: Key | KeyRange) => {
                const gone = new Set(matching(query));
                return stores[name].filter((row) => !gone.has(row));
            };
            return {
                get: (query: Key | KeyRange) =>
                    request(() => {
                        const row = matching(query)[0];
                        if (row && name === 'files') memory.reads.push(row.key);
                        return structuredClone(row?.value);
                    }),
                getAll: () => request(() => structuredClone(stores[name].map((row) => row.value))),
                getAllKeys: (query?: KeyRange) => request(() => matching(query).map((r) => r.key)),
                count: (query?: KeyRange) => request(() => matching(query).length),
                delete: (query: Key | KeyRange) =>
                    request(() => void (stores[name] = without(query))),
                put: (value: unknown, given?: Key) => {
                    const path = keyPaths[name];
                    const key = path ? (value as Record<string, Key>)[path] : given!;
                    const row = { key, value: structuredClone(value) };
                    return request(() => {
                        const rows = [...without(key), row].sort((a, b) => compare(a.key, b.key));
                        if (name === 'files' && bytesOf(rows) > memory.quota) {
                            throw new DOMException('full', 'QuotaExceededError');
                        }
                        stores[name] = rows;
                    });
                },
            };
        };
        const tx = {
            objectStore,
            abort: () => end(new DOMException('aborted', 'AbortError')),
            oncomplete: null as (() => void) | null,
            onabort: null as (() => void) | null,
            error: null as unknown,
        };
        return tx;
    };

    const open = () => {
        const request: Record<string, unknown> = {
            result: {
                transaction,
                close: () => undefined,
                createObjectStore: (name: string, options?: { keyPath?: string }) => {
                    stores[name] = [];
                    keyPaths[name] = options?.keyPath;
                },
            },
        };
        setImmediate(() => {
            (request.onupgradeneeded as () => void)();
            (request.onsuccess as () => void)();
        });
        return request;
    };
    Object.assign(globalThis, { indexedDB: { open }, IDBKeyRange: KeyRange });
    return memory;
}
