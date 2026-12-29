# The website's copy of its own files

GitHub Pages tells browsers to keep files for ten minutes, and gives every file a new ETag on every
deploy. Without help, a browser therefore asks for each file again after ten minutes and downloads
the whole app again after a release, also the files that did not change. A service worker keeps the
files in the browser instead. The desktop app never registers it.

| Part                                              | Where                                   |
| ------------------------------------------------- | --------------------------------------- |
| The worker                                        | `src/serviceWorker.js`                  |
| Its list of files, and `/sw.js` in the build      | `offlineCopyWorker` in `vite.config.ts` |
| Registering, and removing it with all stored data | `src/lib/offlineCopy.ts`                |
| The switch                                        | `src/lib/offlineCopyEnabled.ts`         |
| Tests, with a server that deploys and breaks      | `tests/e2e/offline-copy.spec.ts`        |

## What it does

- **Files.** Scripts, styles, WebAssembly and fonts whose name changes with their content are
  answered from the copy. Everything else goes to the network as before: `version.json`, the
  announcements, the community lists, pictures and guides.
- **The page.** The site's own page is used whenever it answers. The kept page opens instead without
  a connection, or when the site is slower than one second (`WAIT_MS`). With a new release, that
  second includes the scripts its page names.
- **A new release.** The browser finds the new `/sw.js` by itself and downloads the missing files in
  the background, one at a time. The page comes last, and only if it belongs to that release. If the
  connection drops or stalls for a minute, the previous release stays complete and a later visit goes
  on from there. The page is asked for with `no-store`: browsers let requests for one address wait
  for each other in their own cache, so a stalled one would hold up every tab that opens Kromacut.
- **The previous release** can open once more on a slow connection. After that it only opens without
  a connection, and not at all once the new release has run, because that one may have written data
  that the old one can't read (`forgetOtherReleases`).
- **Open tabs** keep working through a deploy: the files of the last two other releases stay.
- **Language.** The address is `/sw.js?language=<code>`, so only that language's files are listed.
- **Space.** Nothing is kept with the browser's data saver on or with less than 200 MB to spare.

Chrome can leave a tab blank when it is opened in the very moment one worker replaces another. It
does so with any worker, also one of three lines (seen in Chrome 159 about once in several hundred
releases when a page load met every one of them). Opening the page again works.

A font or other file under `public/fonts` needs a new name when its content changes.

## Turn it off for everyone

Set `OFFLINE_COPY_ENABLED` to `false` in `src/lib/offlineCopyEnabled.ts` and release. The build then
writes a `/sw.js` that deletes the kept files and unregisters itself. Browsers ask the site for
`/sw.js` on every visit of more than a few seconds, past every cache and past the old worker, so
this also reaches browsers where the kept app is broken. Projects, profiles and settings are not
touched. The first visit after that deploy can still open the kept page; the one after it uses the
network.

**Never delete or rename `/sw.js`.** A missing file leaves the old worker in place. Keep the `false`
build's worker online for as long as people may come back. Reverting the pull request that added it
is not enough for the same reason.

To remove it from one browser, use **Delete…** under **Your data** in Settings, or clear the site's
data in the browser.
