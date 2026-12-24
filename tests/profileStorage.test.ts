import { createMemoryStorage, type MemoryStorage } from './helpers/memoryStorage.ts';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    flushStoredProfiles,
    initProfileStorage,
    keepProfilesAddedElsewhere,
    mergeStoredProfileLists,
    profileListChecksum,
    profileStorageBackend,
    profileStorageDegraded,
    PROFILES_MOVED_KEY,
    PROFILES_SOURCE_KEY,
    PROFILES_STORAGE_KEY,
    readStoredProfiles,
    resetProfileStorageForTests,
    setProfileQuotaRelief,
    subscribeToProfileSaveFailures,
    subscribeToStoredProfileChanges,
    writeStoredProfiles,
    type ProfileRecordStore,
} from '../src/lib/profileStorage.ts';
import {
    createProfile,
    loadProfiles,
    loadFilamentLibrary,
    renameProfile,
    saveFilamentLibrary,
    saveProfilesToStorage,
} from '../src/lib/profileManager.ts';

const LAST_PROFILE_KEY = 'kromacut.autopaint.lastProfileId';

function createRecordStore(initial: string | null = null) {
    const store = {
        value: initial,
        writes: [] as string[],
        failWrites: false,
        failReads: false,
        corruptReadBack: false,
        async read() {
            if (store.failReads) throw new Error('read failed');
            return store.corruptReadBack && store.value !== null
                ? store.value.slice(0, -1)
                : store.value;
        },
        async write(raw: string) {
            if (store.failWrites) throw new Error('QuotaExceededError');
            store.writes.push(raw);
            store.value = raw;
        },
        async update(transform: (current: string | null) => string | null) {
            if (store.failReads) throw new Error('read failed');
            const next = transform(store.value);
            if (next !== null) await store.write(next);
            return store.value;
        },
    };
    return store satisfies ProfileRecordStore;
}

function profileList(...profiles: { id: string; name?: string; updatedAt?: number }[]) {
    return JSON.stringify(
        profiles.map((profile) => ({
            name: profile.id,
            version: 3,
            filaments: [{ id: `${profile.id}-f`, color: '#112233', td: 0.5 }],
            createdAt: 1,
            updatedAt: 1,
            ...profile,
        }))
    );
}

/** Runs one test against fresh module state with a memory localStorage. */
async function withStorage(storage: MemoryStorage, run: () => Promise<void>) {
    resetProfileStorageForTests(storage);
    // Failure paths log on purpose; keep the test output readable.
    const warn = console.warn;
    console.warn = () => {};
    try {
        await run();
    } finally {
        await flushStoredProfiles();
        console.warn = warn;
        resetProfileStorageForTests();
    }
}

const initWith = (store: ProfileRecordStore | null, storage: MemoryStorage) =>
    initProfileStorage({ openStore: async () => store, storage });

const loadedIds = () => loadProfiles().map((profile) => profile.id);
const parsedIds = (raw: string | null) =>
    (JSON.parse(raw!) as { id: string }[]).map((profile) => profile.id);

function withQuotaFailureOnKey(
    storage: MemoryStorage,
    blockedKey: string,
    run: () => void | Promise<void>
): Promise<void> {
    const setItem = storage.setItem;
    storage.setItem = (key, value) => {
        if (key === blockedKey) throw new DOMException('full', 'QuotaExceededError');
        setItem(key, value);
    };
    return Promise.resolve()
        .then(run)
        .finally(() => {
            storage.setItem = setItem;
        });
}

test('fresh install stores profiles in IndexedDB and leaves localStorage alone', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore();
    await withStorage(storage, async () => {
        const backend = await initWith(store, storage);
        assert.equal(backend, 'indexedDB');
        assert.deepEqual(loadProfiles(), []);
        assert.deepEqual(store.writes, []);

        const profile = createProfile('First', [{ id: 'a', color: '#ffffff', td: 0.4 }]);
        assert.equal(saveProfilesToStorage([profile]), true);
        await flushStoredProfiles();

        assert.equal(store.value, JSON.stringify([profile]));
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        assert.deepEqual(loadedIds(), [profile.id]);
    });
});

test('existing localStorage profiles move to IndexedDB unchanged', async () => {
    const raw = profileList({ id: 'one' }, { id: 'two' });
    const storage = createMemoryStorage({
        [PROFILES_STORAGE_KEY]: raw,
        [LAST_PROFILE_KEY]: 'two',
        'kromacut.autopaint.v1': '{"paintMode":"autopaint"}',
    });
    const store = createRecordStore();
    await withStorage(storage, async () => {
        const backend = await initWith(store, storage);

        assert.equal(backend, 'indexedDB');
        // The stored text is byte-identical, so nothing is re-sanitized or reordered.
        assert.equal(store.value, raw);
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        // Other keys keep their names and values.
        assert.equal(storage.getItem(LAST_PROFILE_KEY), 'two');
        assert.equal(storage.getItem('kromacut.autopaint.v1'), '{"paintMode":"autopaint"}');
        assert.deepEqual(loadedIds(), ['one', 'two']);
    });
});

test('an interrupted migration finishes on the next startup without duplicating profiles', async () => {
    const raw = profileList({ id: 'one' }, { id: 'two' });
    // The previous run wrote IndexedDB but stopped before removing the localStorage copy.
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
    const store = createRecordStore(raw);
    await withStorage(storage, async () => {
        assert.equal(await initWith(store, storage), 'indexedDB');
        assert.equal(store.value, raw);
        assert.deepEqual(store.writes, [], 'identical data needs no second write');
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        assert.deepEqual(loadedIds(), ['one', 'two']);
    });

    // Running it again is a no-op.
    await withStorage(storage, async () => {
        assert.equal(await initWith(store, storage), 'indexedDB');
        assert.equal(store.value, raw);
        assert.deepEqual(store.writes, []);
    });
});

test('a failed IndexedDB write keeps the localStorage profiles and backend', async () => {
    const raw = profileList({ id: 'one' });
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
    const store = createRecordStore();
    store.failWrites = true;
    await withStorage(storage, async () => {
        assert.equal(await initWith(store, storage), 'localStorage');
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), raw);
        assert.deepEqual(loadedIds(), ['one']);

        // Saving keeps working exactly as before: synchronously, in localStorage.
        const profile = createProfile('Second', [{ id: 'b', color: '#000000', td: 0.3 }]);
        assert.equal(saveProfilesToStorage([...loadProfiles(), profile]), true);
        assert.equal(JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!).length, 2);
    });
});

test('a migration that does not read back intact keeps localStorage', async () => {
    const raw = profileList({ id: 'one' });
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
    const store = createRecordStore();
    store.corruptReadBack = true;
    await withStorage(storage, async () => {
        assert.equal(await initWith(store, storage), 'localStorage');
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), raw);
    });
});

test('unavailable or unreadable IndexedDB falls back to localStorage', async () => {
    const raw = profileList({ id: 'one' });
    for (const openStore of [
        async () => null,
        async () => {
            throw new Error('SecurityError');
        },
        async () => {
            const store = createRecordStore();
            store.failReads = true;
            return store;
        },
    ]) {
        const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
        await withStorage(storage, async () => {
            assert.equal(await initProfileStorage({ openStore, storage }), 'localStorage');
            assert.equal(profileStorageBackend(), 'localStorage');
            assert.equal(storage.getItem(PROFILES_STORAGE_KEY), raw);
            assert.equal(readStoredProfiles(), raw);
        });
    }
});

test('a late IndexedDB answer after startup stopped waiting changes nothing', async () => {
    const raw = profileList({ id: 'one' });
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
    const store = createRecordStore();
    await withStorage(storage, async () => {
        let current = true;
        const backend = initProfileStorage({
            openStore: async () => {
                current = false;
                return store;
            },
            storage,
            isCurrent: () => current,
        });
        assert.equal(await backend, 'localStorage');
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), raw);
        assert.deepEqual(store.writes, []);
    });
});

test('migration keeps a localStorage copy that another tab changed meanwhile', async () => {
    const raw = profileList({ id: 'one' });
    const newer = profileList({ id: 'one' }, { id: 'other-tab' });
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
    const store = createRecordStore();
    const write = store.write;
    store.write = async (value) => {
        await write(value);
        storage.setItem(PROFILES_STORAGE_KEY, newer);
    };
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), newer);
    });
    // The next startup merges the other tab's profile in.
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        assert.deepEqual(loadedIds(), ['one', 'other-tab']);
    });
});

test('unreadable localStorage text is left untouched', async () => {
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: '{not json' });
    const store = createRecordStore();
    await withStorage(storage, async () => {
        assert.equal(await initWith(store, storage), 'localStorage');
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), '{not json');
        assert.deepEqual(store.writes, []);
    });
});

test('merging keeps profiles from both copies and the newer version of each', () => {
    const local = profileList(
        { id: 'shared-old-local', updatedAt: 5 },
        { id: 'shared-new-local', updatedAt: 9 },
        { id: 'local-only' }
    );
    const indexed = profileList(
        { id: 'shared-old-local', name: 'from IndexedDB', updatedAt: 7 },
        { id: 'shared-new-local', name: 'from IndexedDB', updatedAt: 8 },
        { id: 'indexed-only' }
    );
    const merged = JSON.parse(mergeStoredProfileLists(local, indexed)!);
    assert.deepEqual(
        merged.map((profile: { id: string; name: string }) => [profile.id, profile.name]),
        [
            ['shared-old-local', 'from IndexedDB'],
            ['shared-new-local', 'shared-new-local'],
            ['local-only', 'local-only'],
            ['indexed-only', 'indexed-only'],
        ]
    );
    assert.equal(mergeStoredProfileLists(local, null), local);
    assert.equal(mergeStoredProfileLists('null', indexed), null);
});

test('merging keeps entries without an id apart, and adds each only once', () => {
    const local = JSON.stringify(['damaged text', { name: 'No id' }, null, { id: 'a' }]);
    const indexed = JSON.stringify([{ name: 'Another' }, { name: 'No id' }, null, { id: 'b' }]);
    const all = [
        'damaged text',
        { name: 'No id' },
        null,
        { id: 'a' },
        { name: 'Another' },
        { id: 'b' },
    ];
    assert.deepEqual(JSON.parse(mergeStoredProfileLists(local, indexed)!), all);
    const degraded = mergeStoredProfileLists(local, indexed, { source: 'degraded' })!;
    const text = (list: unknown[]) => list.map((entry) => JSON.stringify(entry)).sort();
    assert.deepEqual(text(JSON.parse(degraded)), text(all));
    // Damaged text in IndexedDB joins the list too.
    assert.deepEqual(JSON.parse(mergeStoredProfileLists('[{"id":"a"}]', '[{"id"')!), [
        { id: 'a' },
        '[{"id"',
    ]);
    // So do entries another tab stored since this tab's last read, unless this tab knows them.
    const kept = keepProfilesAddedElsewhere(
        JSON.stringify([{ id: 'mine' }, null]),
        JSON.stringify([null, 'damaged text', { name: 'No id' }]),
        JSON.stringify([null])
    );
    assert.deepEqual(JSON.parse(kept), [{ id: 'mine' }, null, 'damaged text', { name: 'No id' }]);
});

test('a library this version cannot read never costs the one another tab or session saved', () => {
    const library = { id: 'library:filaments', version: 99, shelves: ['x'], updatedAt: 5 };
    const text = JSON.stringify(library);
    const base = JSON.stringify([library]);
    const readable = {
        id: 'library:filaments',
        name: 'Filament library',
        filaments: [{ id: 'red', color: '#ff0000', td: 0.2 }],
        updatedAt: 9,
    };
    const theirs = JSON.stringify([text, readable]);
    // Another tab saved its library; this one saves a profile from the older list.
    const ours = JSON.stringify([{ id: 'mine' }, text]);
    assert.deepEqual(JSON.parse(keepProfilesAddedElsewhere(ours, theirs, base)), [
        { id: 'mine' },
        text,
        readable,
    ]);
    // A session without IndexedDB saved its library to localStorage.
    const local = JSON.stringify([readable]);
    for (const marker of [undefined, { source: 'degraded' } as const]) {
        const merged: unknown[] = JSON.parse(mergeStoredProfileLists(local, base, marker)!);
        assert.equal(merged.length, 2);
        assert.ok(merged.includes(text));
        assert.deepEqual(
            merged.find((record) => record !== text),
            readable
        );
    }
    // One that only lost its name still has its filaments.
    const { name, ...nameless } = readable;
    const blue = { id: 'blue', color: '#0000ff', td: 0.3 };
    const joined = JSON.parse(
        mergeStoredProfileLists(
            JSON.stringify([nameless]),
            JSON.stringify([{ ...readable, filaments: [blue], updatedAt: 10 }])
        )!
    );
    assert.deepEqual(joined, [
        { ...readable, name, filaments: [blue, ...readable.filaments], updatedAt: 10 },
    ]);
    // Another tab's change to a record neither can read is not put back.
    const odd = (title: string) => ({ id: 'odd', title });
    assert.deepEqual(
        JSON.parse(
            keepProfilesAddedElsewhere(
                JSON.stringify([{ id: 'mine' }, odd('old')]),
                JSON.stringify([odd('new')]),
                JSON.stringify([odd('old')])
            )
        ),
        [{ id: 'mine' }, odd('new')]
    );
});

test('damaged text never costs the profiles or text beside it', async () => {
    // IndexedDB damaged since this tab read it: its other profiles were not deleted.
    const base = profileList({ id: 'existing' });
    const ours = profileList({ id: 'existing' }, { id: 'new' });
    assert.deepEqual(JSON.parse(keepProfilesAddedElsewhere(ours, '[{"id"', base)), [
        ...JSON.parse(ours),
        '[{"id"',
    ]);

    // localStorage damaged: a failed IndexedDB write falls back to it without erasing the text.
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: '[{"id":"legacy"' });
    const store = createRecordStore(base);
    await withStorage(storage, async () => {
        await initWith(store, storage);
        store.failWrites = true;
        writeStoredProfiles(ours);
        await flushStoredProfiles();
        assert.deepEqual(JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!), [
            ...JSON.parse(ours),
            '[{"id":"legacy"',
        ]);
    });
});

test('a filament deleted here stays deleted when joining a list from another base', () => {
    const library = (...ids: string[]) => ({
        id: 'library:filaments',
        name: 'Filament library',
        version: 3,
        filaments: ids.map((id) => ({ id, name: id, color: '#ff0000', td: 0.2 })),
        createdAt: 0,
        updatedAt: ids.length,
    });
    const joined = JSON.parse(
        keepProfilesAddedElsewhere(
            JSON.stringify([library('red', 'mine')]),
            JSON.stringify([library('blue', 'theirs')]),
            JSON.stringify([library('red', 'blue')]),
            false
        )
    );
    assert.deepEqual(parsedIds(JSON.stringify(joined[0].filaments)), ['red', 'mine', 'theirs']);
});

test("a tab falling back to localStorage keeps what another tab's fallback saved", async () => {
    const base = profileList({ id: 'a' }, { id: 'b' }, { id: 'gone' });
    const theirs = profileList({ id: 'b' }, { id: 'gone' }, { id: 'theirs' });
    // This tab deleted gone, which holds whatever the other tab started from.
    for (const [otherBase, expected] of [
        // The other tab deleted a from the same list, so a stays deleted.
        [base, ['b', 'mine', 'theirs']],
        // From a different list, a may be one it never had.
        [profileList({ id: 'b' }, { id: 'gone' }), ['a', 'b', 'mine', 'theirs']],
    ] as const) {
        const storage = createMemoryStorage();
        const store = createRecordStore(base);
        await withStorage(storage, async () => {
            await initWith(store, storage);
            storage.setItem(PROFILES_STORAGE_KEY, theirs);
            storage.setItem(
                PROFILES_SOURCE_KEY,
                `fallback:${profileListChecksum(theirs)}:${profileListChecksum(otherBase)}`
            );
            store.failWrites = true;
            writeStoredProfiles(profileList({ id: 'a' }, { id: 'b' }, { id: 'mine' }));
            await flushStoredProfiles();
            assert.deepEqual(parsedIds(storage.getItem(PROFILES_STORAGE_KEY)!), expected);
            assert.deepEqual(loadedIds(), expected);
        });
    }
});

test('a failed background write falls back to localStorage', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore();
    await withStorage(storage, async () => {
        await initWith(store, storage);
        store.failWrites = true;
        const profile = createProfile('Kept', [{ id: 'a', color: '#ffffff', td: 0.4 }]);
        assert.equal(saveProfilesToStorage([profile]), true);
        await flushStoredProfiles();

        assert.equal(profileStorageBackend(), 'localStorage');
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), JSON.stringify([profile]));
        assert.deepEqual(loadedIds(), [profile.id]);
    });
    // The next startup moves the fallback copy back into IndexedDB.
    store.failWrites = false;
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        assert.equal(JSON.parse(store.value!)[0].name, 'Kept');
    });
});

test('a write that fails in both stores is reported and retried on the next save', async () => {
    const storage = createMemoryStorage();
    storage.setItem = () => {
        throw new Error('QuotaExceededError');
    };
    const store = createRecordStore();
    await withStorage(storage, async () => {
        await initWith(store, storage);
        let failures = 0;
        const unsubscribe = subscribeToProfileSaveFailures(() => failures++);
        store.failWrites = true;
        writeStoredProfiles(profileList({ id: 'first' }));
        await flushStoredProfiles();
        assert.equal(failures, 1);
        assert.equal(profileStorageBackend(), 'indexedDB');
        assert.equal(readStoredProfiles(), profileList({ id: 'first' }));

        store.failWrites = false;
        writeStoredProfiles(profileList({ id: 'first' }, { id: 'second' }));
        await flushStoredProfiles();
        assert.equal(failures, 1);
        assert.equal(store.value, profileList({ id: 'first' }, { id: 'second' }));
        unsubscribe();
    });
});

test('rapid saves write in order and end with the latest list', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore();
    await withStorage(storage, async () => {
        await initWith(store, storage);
        for (let count = 1; count <= 5; count++) {
            writeStoredProfiles(
                profileList(...Array.from({ length: count }, (_, index) => ({ id: `p${index}` })))
            );
        }
        await flushStoredProfiles();
        assert.equal(JSON.parse(store.value!).length, 5);
        assert.ok(store.writes.length <= 2, 'superseded lists are skipped');
    });
});

test('a profile deleted during a localStorage fallback stays deleted', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore(profileList({ id: 'keep' }, { id: 'deleted' }));
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.equal(storage.getItem(PROFILES_MOVED_KEY), '1');
        store.failWrites = true;
        writeStoredProfiles(profileList({ id: 'keep' }));
        await flushStoredProfiles();
        assert.match(storage.getItem(PROFILES_SOURCE_KEY)!, /^fallback:/);
        assert.equal(profileStorageDegraded(), false);
    });
    store.failWrites = false;
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.deepEqual(loadedIds(), ['keep']);
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        assert.equal(storage.getItem(PROFILES_SOURCE_KEY), null);
    });
});

test('a session that cannot read moved profiles never overwrites them', async () => {
    const saved = profileList({ id: 'calibrated', name: 'Calibrated', updatedAt: 5 });
    const storage = createMemoryStorage({ [PROFILES_MOVED_KEY]: '1' });
    const store = createRecordStore(saved);
    await withStorage(storage, async () => {
        // IndexedDB fails this time: the list looks empty, and the session says so.
        assert.equal(await initWith(null, storage), 'localStorage');
        assert.equal(profileStorageDegraded(), true);
        assert.deepEqual(loadProfiles(), []);
        // Re-importing an older backup of the same profile stamps it as newer.
        writeStoredProfiles(
            profileList(
                { id: 'calibrated', name: 'Calibrated', updatedAt: 9 },
                { id: 'new-one', name: 'New one' }
            )
        );
        assert.match(storage.getItem(PROFILES_SOURCE_KEY)!, /^degraded:/);
    });
    await withStorage(storage, async () => {
        await initWith(store, storage);
        const profiles = JSON.parse(store.value!) as {
            id: string;
            name: string;
            updatedAt: number;
        }[];
        // The stored profile is untouched; both other versions are kept beside it.
        assert.deepEqual(profiles[0], JSON.parse(saved)[0]);
        assert.deepEqual(
            profiles.map((profile) => profile.name),
            ['Calibrated', 'Calibrated (recovered)', 'New one']
        );
        assert.notEqual(profiles[1].id, 'calibrated');
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        assert.equal(storage.getItem(PROFILES_SOURCE_KEY), null);
    });
});

test('a full store frees the image recovery copy before giving up on profiles', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore();
    let quotaErrors = 1;
    const write = store.write;
    store.write = async (raw) => {
        if (quotaErrors-- > 0) throw new DOMException('full', 'QuotaExceededError');
        await write(raw);
    };
    await withStorage(storage, async () => {
        await initWith(store, storage);
        let relieved = 0;
        setProfileQuotaRelief(async () => {
            relieved++;
        });
        writeStoredProfiles(profileList({ id: 'big' }));
        await flushStoredProfiles();
        assert.equal(relieved, 1);
        assert.equal(profileStorageBackend(), 'indexedDB');
        assert.equal(store.value, profileList({ id: 'big' }));
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
    });
});

test('filling the library by itself never costs the image recovery copy', async () => {
    const stored = profileList({ id: 'mine' });
    const storage = createMemoryStorage();
    const store = createRecordStore(stored);
    const write = store.write;
    let relieved = 0;
    let failures = 0;
    store.write = async (raw) => {
        if (relieved === 0) throw new DOMException('full', 'QuotaExceededError');
        await write(raw);
    };
    await withStorage(storage, async () => {
        await initWith(store, storage);
        setProfileQuotaRelief(async () => {
            relieved++;
        });
        const unsubscribe = subscribeToProfileSaveFailures(() => failures++);
        const entry = { id: 'entry', color: '#112233', td: 0.5 };
        assert.ok(saveFilamentLibrary([entry], true));
        await flushStoredProfiles();
        assert.equal(relieved, 0);
        assert.equal(failures, 0);
        assert.equal(store.value, stored);
        assert.equal(profileStorageBackend(), 'indexedDB');
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        assert.deepEqual(loadFilamentLibrary(), [entry]);

        // A profile saved by the user still gets the space, and takes the library along.
        const [mine] = loadProfiles();
        assert.ok(saveProfilesToStorage([mine, createProfile('New', mine.filaments)]));
        // Filling the library again before that is written does not make the save optional.
        assert.ok(saveFilamentLibrary([entry, { ...entry, id: 'two', name: 'Two' }], true));
        await flushStoredProfiles();
        unsubscribe();
        assert.equal(relieved, 1);
        assert.equal(parsedIds(store.value).length, 3);
        assert.ok(store.value!.includes('"Two"'));
    });
});

test('an automatic library save keeps a user save that is still waiting', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore(profileList({ id: 'mine' }));
    const write = store.write;
    let relieved = 0;
    let release = () => {};
    const first = new Promise<void>((resolve) => (release = resolve));
    store.write = async (raw) => {
        await first;
        if (relieved === 0) throw new DOMException('full', 'QuotaExceededError');
        await write(raw);
    };
    await withStorage(storage, async () => {
        await initWith(store, storage);
        setProfileQuotaRelief(async () => {
            relieved++;
        });
        const entry = { id: 'entry', color: '#112233', td: 0.5 };
        assert.ok(saveFilamentLibrary([entry], true));
        const [mine] = loadProfiles();
        assert.ok(saveProfilesToStorage([mine, createProfile('New', mine.filaments)]));
        assert.ok(saveFilamentLibrary([{ ...entry, name: 'Red' }], true));
        release();
        await flushStoredProfiles();
        assert.equal(relieved, 1);
        assert.equal(parsedIds(store.value).length, 3);
        assert.ok(store.value!.includes('"Red"'));
    });
});

test('a fallback marker whose list was never written does not replace IndexedDB', async () => {
    // A leftover list from an older app version, then a fallback whose list write hit the quota.
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: profileList({ id: 'old' }) });
    const store = createRecordStore(profileList({ id: 'a' }, { id: 'b' }));
    await withStorage(storage, async () => {
        // The leftover list merges in; pretend its removal was skipped by another tab.
        await initWith(store, storage);
        storage.setItem(PROFILES_STORAGE_KEY, profileList({ id: 'old' }));
        await withQuotaFailureOnKey(storage, PROFILES_STORAGE_KEY, async () => {
            store.failWrites = true;
            writeStoredProfiles(profileList({ id: 'a' }, { id: 'b' }, { id: 'c' }));
            await flushStoredProfiles();
        });
    });
    store.failWrites = false;
    await withStorage(storage, async () => {
        await initWith(store, storage);
        // Merged, not replaced: the stale marker did not apply to the leftover list.
        assert.deepEqual(loadedIds(), ['old', 'a', 'b']);
    });
});

test('a complete fallback list stays complete across a restart without IndexedDB', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore(profileList({ id: 'a' }, { id: 'b' }));
    await withStorage(storage, async () => {
        await initWith(store, storage);
        store.failWrites = true;
        // Delete b; IndexedDB fails, so the complete list falls back to localStorage.
        writeStoredProfiles(profileList({ id: 'a' }));
        await flushStoredProfiles();
    });
    await withStorage(storage, async () => {
        // IndexedDB is still unavailable on the next start.
        await initWith(null, storage);
        assert.equal(profileStorageDegraded(), false);
        assert.deepEqual(loadedIds(), ['a']);
        writeStoredProfiles(profileList({ id: 'a' }, { id: 'c' }));
        assert.match(storage.getItem(PROFILES_SOURCE_KEY)!, /^fallback:/);
    });
    store.failWrites = false;
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.deepEqual(loadedIds(), ['a', 'c']);
    });
});

test('migrating the same degraded list twice adds its recovered copy once', async () => {
    const local = profileList({ id: 'p', name: 'P', updatedAt: 9 });
    const indexed = profileList({ id: 'p', name: 'P', updatedAt: 5 });
    const once = mergeStoredProfileLists(local, indexed, { source: 'degraded' })!;
    const twice = mergeStoredProfileLists(local, once, { source: 'degraded' })!;
    assert.equal(twice, once);
    assert.deepEqual(
        JSON.parse(once).map((profile: { name: string }) => profile.name),
        ['P', 'P (recovered)']
    );
});

test('a migration that finishes after startup stopped waiting leaves both copies alone', async () => {
    const raw = profileList({ id: 'one' });
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
    const store = createRecordStore();
    let current = true;
    const update = store.update;
    store.update = async (transform) => {
        current = false;
        return update(transform);
    };
    await withStorage(storage, async () => {
        assert.equal(
            await initProfileStorage({
                openStore: async () => store,
                storage,
                isCurrent: () => current,
            }),
            'localStorage'
        );
        assert.equal(store.value, null);
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), raw);
    });
});

test('a fallback list does not replace a newer save another tab made meanwhile', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore(profileList({ id: 'a' }, { id: 'b' }));
    await withStorage(storage, async () => {
        await initWith(store, storage);
        store.failWrites = true;
        // This tab deletes b, but its write fails and the list falls back.
        writeStoredProfiles(profileList({ id: 'a' }));
        await flushStoredProfiles();
    });
    // Another tab then saved a new calibration to IndexedDB.
    store.failWrites = false;
    store.value = profileList({ id: 'a' }, { id: 'b' }, { id: 'other-tab' });
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.deepEqual(loadedIds(), ['a', 'b', 'other-tab']);
    });
});

test('a marker that cannot be written fails the save before the list changes', async () => {
    const storage = createMemoryStorage({ [PROFILES_MOVED_KEY]: '1' });
    await withStorage(storage, async () => {
        await initWith(null, storage);
        await withQuotaFailureOnKey(storage, PROFILES_SOURCE_KEY, () => {
            assert.throws(() => writeStoredProfiles(profileList({ id: 'x' })));
            assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        });
    });
});

test('a recovered copy whose id is taken by a different profile gets its own id', () => {
    const localProfile = { id: 'p', name: 'P', updatedAt: 9 };
    const local = profileList(localProfile);
    const takenId = `recovered-${profileListChecksum(JSON.parse(local).map((p: unknown) => JSON.stringify(p))[0])}`;
    const indexed = profileList(
        { id: 'p', name: 'P', updatedAt: 5 },
        { id: takenId, name: 'Unrelated', updatedAt: 1 }
    );
    assert.deepEqual(parsedIds(mergeStoredProfileLists(local, indexed, { source: 'degraded' })!), [
        'p',
        takenId,
        `${takenId}-2`,
    ]);
});

test('a failed list write keeps an earlier fallback list complete', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore(profileList({ id: 'a' }, { id: 'b' }));
    await withStorage(storage, async () => {
        await initWith(store, storage);
        store.failWrites = true;
        // Delete b: the write falls back, and this list is the complete one.
        writeStoredProfiles(profileList({ id: 'a' }));
        await flushStoredProfiles();
        // The next save's list write hits the quota after its marker was written.
        await withQuotaFailureOnKey(storage, PROFILES_STORAGE_KEY, () => {
            assert.throws(() => writeStoredProfiles(profileList({ id: 'a' }, { id: 'c' })));
        });
    });
    store.failWrites = false;
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.deepEqual(loadedIds(), ['a']);
    });
});

test('migration keeps a same-text list that another tab saved with a different marker', async () => {
    const list = profileList({ id: 'a' });
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: list });
    const store = createRecordStore(profileList({ id: 'a' }, { id: 'c' }));
    const update = store.update;
    store.update = async (transform) => {
        const result = await update(transform);
        // Meanwhile another tab's fallback wrote the same text, based on [a, c].
        storage.setItem(
            PROFILES_SOURCE_KEY,
            `fallback:${profileListChecksum(list)}:${profileListChecksum(store.value!)}`
        );
        return result;
    };
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), list);
        assert.notEqual(storage.getItem(PROFILES_SOURCE_KEY), null);
    });
});

test('a moved flag refused for lack of space is stored once the copy is freed', async () => {
    const raw = profileList({ id: 'one' });
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
    const setItem = storage.setItem;
    // localStorage is full while the old list is in it.
    storage.setItem = (key, value) => {
        if (storage.getItem(PROFILES_STORAGE_KEY) !== null) {
            throw new DOMException('full', 'QuotaExceededError');
        }
        setItem(key, value);
    };
    const store = createRecordStore();
    await withStorage(storage, async () => {
        assert.equal(await initWith(store, storage), 'indexedDB');
        assert.equal(store.value, raw);
        assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
        assert.equal(storage.getItem(PROFILES_MOVED_KEY), '1');
    });
});

test('a moved flag that can never be stored still frees the copy and loses nothing', async () => {
    const raw = profileList({ id: 'one' }, { id: 'deleted-later' });
    const storage = createMemoryStorage({ [PROFILES_STORAGE_KEY]: raw });
    const store = createRecordStore();
    await withQuotaFailureOnKey(storage, PROFILES_MOVED_KEY, async () => {
        await withStorage(storage, async () => {
            await initWith(store, storage);
            assert.equal(storage.getItem(PROFILES_STORAGE_KEY), null);
            // A deletion in IndexedDB is not undone by a leftover copy on the next start.
            writeStoredProfiles(profileList({ id: 'one' }));
            await flushStoredProfiles();
        });
        await withStorage(storage, async () => {
            await initWith(store, storage);
            assert.deepEqual(loadedIds(), ['one']);
        });
    });
});

test("a failed write keeps another tab's fallback marker for the list that stays", async () => {
    const tabA = profileList({ id: 'a' });
    const listA = profileList({ id: 'a' }, { id: 'deleted' });
    const storage = createMemoryStorage({ [PROFILES_MOVED_KEY]: '1' });
    // Tab B is already running on a different IndexedDB list.
    const storeB = createRecordStore(profileList({ id: 'a' }, { id: 'deleted' }, { id: 'x' }));
    await withStorage(storage, async () => {
        await initWith(storeB, storage);
        // Meanwhile tab A deleted a profile and fell back, complete relative to listA.
        storage.setItem(PROFILES_STORAGE_KEY, tabA);
        storage.setItem(
            PROFILES_SOURCE_KEY,
            `fallback:${profileListChecksum(tabA)}:${profileListChecksum(listA)}`
        );
        // Tab B falls back too, but its list write hits the quota after its marker.
        await withQuotaFailureOnKey(storage, PROFILES_STORAGE_KEY, async () => {
            storeB.failWrites = true;
            writeStoredProfiles(profileList({ id: 'b-only' }));
            await flushStoredProfiles();
        });
        assert.match(storage.getItem(PROFILES_SOURCE_KEY)!, /\|fallback:/);
    });
    // IndexedDB still holds the list tab A was based on, so tab A's deletion holds.
    const store = createRecordStore(listA);
    await withStorage(storage, async () => {
        await initWith(store, storage);
        assert.deepEqual(loadedIds(), ['a']);
    });
});

test('a migration that changes IndexedDB tells open tabs to reload', async () => {
    const otherTab = new BroadcastChannel('kromacut.autopaint.profiles');
    const messages: unknown[] = [];
    otherTab.onmessage = (event) => messages.push(event.data);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    // Delivery can take longer than settle() on a busy machine, so wait for the message itself.
    const received = async () => {
        for (let waited = 0; messages.length === 0 && waited < 5000; waited += 10) {
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
    };
    try {
        const store = createRecordStore(profileList({ id: 'a' }));
        // An older app version wrote a list to localStorage after the move.
        const storage = createMemoryStorage({
            [PROFILES_STORAGE_KEY]: profileList({ id: 'from-old-tab' }),
        });
        await withStorage(storage, async () => {
            await initWith(store, storage);
            await received();
        });
        assert.deepEqual(messages, ['changed']);

        // A copy that changes nothing says nothing.
        const unchanged = createMemoryStorage({ [PROFILES_STORAGE_KEY]: store.value! });
        await withStorage(unchanged, async () => {
            await initWith(store, unchanged);
            await settle();
        });
        assert.deepEqual(messages, ['changed']);
    } finally {
        otherTab.close();
    }
});

test("a save from a tab that missed another tab's change keeps the profiles that tab added", async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore(profileList({ id: 'a' }, { id: 'x' }));
    await withStorage(storage, async () => {
        await initWith(store, storage);
        // Before this tab hears about it, another tab migrates in an older version's profile.
        store.value = profileList({ id: 'a' }, { id: 'x' }, { id: 'migrated' });
        let reloads = 0;
        const unsubscribe = subscribeToStoredProfileChanges(() => reloads++);
        // This tab deletes x and adds b, from the list it last saw.
        writeStoredProfiles(profileList({ id: 'a' }, { id: 'b' }));
        await flushStoredProfiles();
        unsubscribe();
        assert.deepEqual(parsedIds(store.value), ['a', 'b', 'migrated']);
        assert.deepEqual(loadedIds(), ['a', 'b', 'migrated']);
        assert.equal(reloads, 1);
    });
});

test("keeping profiles added elsewhere leaves this tab's own changes alone", () => {
    const base = profileList({ id: 'a' }, { id: 'x' });
    const ours = profileList({ id: 'a', name: 'renamed' });
    assert.equal(keepProfilesAddedElsewhere(ours, base, base), ours);
    assert.equal(keepProfilesAddedElsewhere(ours, null, base), ours);
    // Another tab edited x, which this tab deleted: this tab's deletion stands.
    assert.equal(
        keepProfilesAddedElsewhere(
            ours,
            profileList({ id: 'a' }, { id: 'x', name: 'edited' }),
            base
        ),
        ours
    );
});

test('a save queued behind a merging write keeps the other tab’s profiles too', async () => {
    for (const [second, expected] of [
        [profileList({ id: 'a' }, { id: 'b', name: 'edited' }), ['a', 'b', 'migrated']],
        [profileList({ id: 'a' }), ['a', 'migrated']],
    ] as const) {
        const storage = createMemoryStorage();
        const store = createRecordStore(profileList({ id: 'a' }, { id: 'x' }));
        await withStorage(storage, async () => {
            await initWith(store, storage);
            store.value = profileList({ id: 'a' }, { id: 'x' }, { id: 'migrated' });
            // Two saves in a row: the second is queued while the first commits.
            writeStoredProfiles(profileList({ id: 'a' }, { id: 'b' }));
            writeStoredProfiles(second);
            await flushStoredProfiles();
            assert.deepEqual(parsedIds(store.value), expected);
        });
    }
});

test('a profile this tab did not touch keeps the version another tab saved', () => {
    const base = profileList({ id: 'a', name: 'old' }, { id: 'b' });
    const current = profileList({ id: 'a', name: 'migrated newer' }, { id: 'b' });
    // This tab only renamed b; its copy of a is still the old one.
    const ours = profileList({ id: 'a', name: 'old' }, { id: 'b', name: 'renamed' });
    assert.deepEqual(
        JSON.parse(keepProfilesAddedElsewhere(ours, current, base)).map(
            (profile: { name: string }) => profile.name
        ),
        ['migrated newer', 'renamed']
    );
});

test('an unrelated rename keeps a newer calibration another tab saved for a legacy profile', async () => {
    // Stored in the v1 form, which loading upgrades: an untouched profile must not look edited.
    const legacy = JSON.stringify([
        {
            id: 'p',
            name: 'P',
            version: 1,
            filaments: [{ id: 'f', color: '#ffffff', td: 3 }],
            createdAt: 1,
            updatedAt: 1,
        },
        { id: 'q', name: 'Q', version: 3, filaments: [], createdAt: 1, updatedAt: 1 },
    ]);
    const storage = createMemoryStorage();
    const store = createRecordStore(legacy);
    await withStorage(storage, async () => {
        await initProfileStorage({ openStore: async () => store, storage });
        const loaded = loadProfiles();
        // Another tab saves a new hiding distance for p.
        const newer = JSON.parse(legacy);
        newer[0] = {
            ...newer[0],
            version: 3,
            updatedAt: 5,
            filaments: [{ id: 'f', color: '#ffffff', td: 0.8 }],
        };
        store.value = JSON.stringify(newer);
        // This tab, not yet reloaded, renames q.
        assert.equal(saveProfilesToStorage(renameProfile(loaded, 'q', 'Q renamed')), true);
        await flushStoredProfiles();
        const saved = JSON.parse(store.value!) as {
            id: string;
            name: string;
            filaments: { td: number }[];
        }[];
        assert.equal(saved.find((profile) => profile.id === 'p')!.filaments[0].td, 0.8);
        assert.equal(saved.find((profile) => profile.id === 'q')!.name, 'Q renamed');
    });
});

test('a deletion made in another tab stays deleted when this tab saves something else', async () => {
    const storage = createMemoryStorage();
    const store = createRecordStore(profileList({ id: 'a' }, { id: 'b' }));
    await withStorage(storage, async () => {
        await initProfileStorage({ openStore: async () => store, storage });
        const loaded = loadProfiles();
        store.value = profileList({ id: 'a' });
        assert.equal(saveProfilesToStorage(renameProfile(loaded, 'a', 'A renamed')), true);
        await flushStoredProfiles();
        assert.deepEqual(
            JSON.parse(store.value!).map((profile: { id: string; name: string }) => [
                profile.id,
                profile.name,
            ]),
            [['a', 'A renamed']]
        );
    });
});
