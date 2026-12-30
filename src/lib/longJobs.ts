import { invoke, isTauri } from '@tauri-apps/api/core';

/** A job that ends sooner never reaches the desktop app. macOS waits about four minutes. */
export const LONG_JOB_MS = 30_000;

/** The jobs running now, where `src-tauri/src/long_jobs.rs` waits for them. */
type LongJobHost = { __KROMACUT_LONG_JOBS__?: Set<Promise<unknown>> };

/**
 * Lets `job` go on while the Mac app's window is minimized. macOS suspends a hidden page and its
 * workers after about four minutes; the app then waits for the job, and WebKit does not suspend a
 * page the app waits for. The wait ends with the job, however it ends, or when the page reloads.
 */
export function keepRunningWhileHidden<Result>(job: Promise<Result>): Promise<Result> {
    if (!isTauri()) return job;
    const jobs = ((globalThis as LongJobHost).__KROMACUT_LONG_JOBS__ ??= new Set());
    const timer = setTimeout(() => {
        // Without it the job is only suspended while the window is hidden, as it was before.
        invoke('wait_for_long_jobs').catch((error: unknown) =>
            console.warn('The app may pause while its window is hidden:', error)
        );
    }, LONG_JOB_MS);
    const ended = () => {
        clearTimeout(timer);
        jobs.delete(job);
    };
    jobs.add(job);
    job.then(ended, ended);
    return job;
}
