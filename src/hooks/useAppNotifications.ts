import { useEffect, useState } from 'react';
import {
    type AppNotification,
    claimNextNotification,
    fetchNotificationFeed,
    isActive,
    NOTIFICATION_POLL_MS,
    NOTIFICATIONS_ENABLED_KEY,
} from '../lib/notifications';

function enabledFromStorage() {
    try {
        return localStorage.getItem(NOTIFICATIONS_ENABLED_KEY) !== 'false';
    } catch {
        return false;
    }
}

export function useNotificationPreference() {
    const [enabled, setEnabled] = useState(enabledFromStorage);
    useEffect(() => {
        const sync = (event: StorageEvent) => {
            if (event.key === NOTIFICATIONS_ENABLED_KEY || event.key === null)
                setEnabled(enabledFromStorage());
        };
        window.addEventListener('storage', sync);
        return () => window.removeEventListener('storage', sync);
    }, []);

    function change(next: boolean) {
        setEnabled(next);
        try {
            localStorage.setItem(NOTIFICATIONS_ENABLED_KEY, String(next));
        } catch {
            // The preference still applies for this session.
        }
    }
    return { enabled, change };
}

function useNotificationFeed() {
    const [feed, setFeed] = useState<AppNotification[]>([]);
    useEffect(() => {
        let request: AbortController | undefined;
        let nextCheck = 0;
        let timer: number;
        async function refresh() {
            window.clearTimeout(timer);
            if (document.hidden) return;
            const now = Date.now();
            if (now < nextCheck) {
                timer = window.setTimeout(refresh, nextCheck - now);
                return;
            }
            nextCheck = now + NOTIFICATION_POLL_MS;
            timer = window.setTimeout(refresh, NOTIFICATION_POLL_MS);
            if (request) return;
            const controller = new AbortController();
            request = controller;
            const timeout = window.setTimeout(() => controller.abort(), 10_000);
            try {
                const incoming = await fetchNotificationFeed(controller.signal);
                if (!controller.signal.aborted) setFeed(incoming);
            } catch {
                // Keep the last working schedule. Allow an early retry when back online.
                nextCheck = 0;
            } finally {
                window.clearTimeout(timeout);
                request = undefined;
            }
        }
        void refresh();
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('online', refresh);
        window.addEventListener('pageshow', refresh);
        return () => {
            request?.abort();
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('online', refresh);
            window.removeEventListener('pageshow', refresh);
        };
    }, []);
    return feed;
}

export function useAppNotifications() {
    const feed = useNotificationFeed();
    const [currentId, setCurrentId] = useState<string | null>(null);
    const current = feed.find((notice) => notice.id === currentId);

    useEffect(() => {
        let cancelled = false;
        let timer: number;
        let claiming = false;
        let pending = false;
        const canShow = () =>
            !cancelled &&
            !document.hidden &&
            !document.querySelector('[aria-modal="true"], [role="alertdialog"]');

        function reconcile() {
            window.clearTimeout(timer);
            const now = Date.now();
            if (currentId) {
                if (!current || !isActive(current, now)) {
                    setCurrentId(null);
                    return;
                }
                timer = window.setTimeout(
                    reconcile,
                    Math.min(current.endsAt - now, NOTIFICATION_POLL_MS)
                );
                return;
            }
            if (document.hidden || !feed.length) return;
            if (claiming) {
                pending = true;
                return;
            }
            const active = feed.filter((notice) => isActive(notice, now));
            const upcoming = feed.filter((notice) => notice.startsAt > now).at(-1);
            if (upcoming) {
                timer = window.setTimeout(
                    reconcile,
                    Math.min(upcoming.startsAt - now, NOTIFICATION_POLL_MS)
                );
            }
            if (!active.length) return;
            if (!canShow()) {
                window.clearTimeout(timer);
                timer = window.setTimeout(reconcile, 1000);
                return;
            }
            claiming = true;
            pending = false;
            claimNextNotification(active, canShow)
                .then((notice) => {
                    claiming = false;
                    if (cancelled) return;
                    if (notice && isActive(notice, Date.now())) setCurrentId(notice.id);
                    else if (pending || notice || !canShow()) reconcile();
                })
                .catch(() => {
                    // Without durable storage, suppress the card rather than repeat it.
                    claiming = false;
                });
        }
        reconcile();
        document.addEventListener('visibilitychange', reconcile);
        window.addEventListener('pageshow', reconcile);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', reconcile);
            window.removeEventListener('pageshow', reconcile);
        };
    }, [current, currentId, feed]);

    return { current, dismiss: () => setCurrentId(null) };
}
