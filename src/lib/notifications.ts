import { KV_STORE, openKromacutDb, transactionDone } from './kromacutDb.ts';
import { SUPPORTED_LANGUAGES, type AppLanguage } from './languagePreferences.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const NOTIFICATIONS_URL =
    'https://raw.githubusercontent.com/vycdev/Kromacut/refs/heads/notifications/notifications.json';
export const NOTIFICATIONS_ENABLED_KEY = STORAGE_KEYS.notificationsEnabled;
export const NOTIFICATION_POLL_MS = 15 * 60 * 1000;

/** Remote copy can point at web pages, never app routes, files or script URLs. */
export function announcementLink(href: string): string | null {
    if (!/^https:\/\/[^/]/i.test(href) || /[\s\\\p{Cc}]/u.test(href)) return null;
    try {
        const url = new URL(href);
        if (url.username || url.password) return null;
        return url.href;
    } catch {
        return null;
    }
}

/** Resolve relative image paths against the feed, never against the local WebView. */
export function announcementImage(src: string): string | null {
    if (/^https:/i.test(src)) return announcementLink(src);
    if (!src || /^[/?#]/.test(src) || /[:\\\p{Cc}]/u.test(src)) return null;
    const root = new URL('.', NOTIFICATIONS_URL);
    try {
        const url = new URL(src, root);
        return url.href.startsWith(root.href) && url.pathname !== root.pathname ? url.href : null;
    } catch {
        return null;
    }
}

interface Copy {
    title: string;
    message: string;
}

export interface AppNotification extends Copy {
    id: string;
    startsAt: number;
    endsAt: number;
    translations: Partial<Record<AppLanguage, Copy>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readCopy(value: unknown): Copy | null {
    if (!isRecord(value) || typeof value.title !== 'string' || typeof value.message !== 'string')
        return null;
    const title = value.title.trim();
    const message = value.message.trim();
    if (!title || !message || title.length > 100 || message.length > 500) return null;
    return { title, message };
}

// Require a timezone. Date.parse alone rolls impossible dates like February 30 into March.
function readInstant(value: unknown): number {
    if (typeof value !== 'string') return NaN;
    const match =
        /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
            value
        );
    if (!match) return NaN;
    const day = new Date(match[1]);
    if (isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== match[1]) return NaN;
    return Date.parse(value);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Keep future notices so a scheduled start doesn't have to wait for the next poll. */
export function parseNotificationFeed(value: unknown): AppNotification[] {
    if (!isRecord(value) || !Array.isArray(value.notifications))
        throw new Error('Invalid notification feed');
    const feed = new Map<string, AppNotification>();
    for (const entry of value.notifications) {
        if (!isRecord(entry) || typeof entry.id !== 'string' || !UUID.test(entry.id)) continue;
        const id = entry.id.toLowerCase();
        const copy = readCopy(entry);
        const startsAt = readInstant(entry.startsAt);
        const endsAt = readInstant(entry.endsAt);
        if (!copy || !(startsAt < endsAt) || feed.has(id)) continue;

        const translations: AppNotification['translations'] = {};
        if (isRecord(entry.translations)) {
            for (const { code } of SUPPORTED_LANGUAGES) {
                const translated = readCopy(entry.translations[code]);
                if (translated) translations[code] = translated;
            }
        }
        feed.set(id, { id, ...copy, startsAt, endsAt, translations });
    }
    return [...feed.values()].sort((a, b) => b.startsAt - a.startsAt);
}

export async function fetchNotificationFeed(signal: AbortSignal): Promise<AppNotification[]> {
    const response = await fetch(NOTIFICATIONS_URL, {
        signal,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
    });
    if (!response.ok) throw new Error('Notification feed unavailable');
    return parseNotificationFeed(await response.json());
}

export function isActive(notice: AppNotification, now: number): boolean {
    return notice.startsAt <= now && now < notice.endsAt;
}

/**
 * The read and write share one transaction. Two tabs cannot both claim the same
 * UUID. No per-user data goes to the feed, and only the UUID marker persists.
 */
export async function claimNextNotification(
    candidates: AppNotification[],
    canShow: () => boolean
): Promise<AppNotification | null> {
    const db = await openKromacutDb();
    if (!db || !canShow()) return null;

    const transaction = db.transaction(KV_STORE, 'readwrite');
    const done = transactionDone(transaction);
    const store = transaction.objectStore(KV_STORE);
    let claimed: AppNotification | null = null;
    for (const notice of candidates) {
        const key = 'notification:' + notice.id;
        const read = store.get(key);
        read.onsuccess = () => {
            if (claimed || read.result !== undefined || !isActive(notice, Date.now()) || !canShow())
                return;
            store.put(true, key);
            claimed = notice;
        };
    }
    await done;
    return claimed;
}
