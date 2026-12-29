/// Waits for the jobs `src/lib/longJobs.ts` lists as running now, or until the page is left. After a
/// reload, WebKit would otherwise keep waiting until it frees the old page.
#[cfg(target_os = "macos")]
const WAIT_FOR_JOBS: &str = r#"await Promise.race([
    Promise.allSettled(window.__KROMACUT_LONG_JOBS__ ?? []),
    new Promise((left) => addEventListener("pagehide", left, { once: true })),
]);"#;

/// Keeps the page working while its window is hidden, for as long as its current jobs run: WebKit
/// does not suspend a page that still owes the app an answer. Only macOS suspends hidden pages, so
/// elsewhere this does nothing.
#[tauri::command]
pub fn wait_for_long_jobs(webview: tauri::Webview) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return webview
        .with_webview(|webview| wait_for_jobs(webview.inner()))
        .map_err(|error| format!("Failed to reach the page: {error}"));
    #[cfg(not(target_os = "macos"))]
    {
        let _ = webview;
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn wait_for_jobs(webview: *mut std::ffi::c_void) {
    use objc2::{sel, MainThreadMarker};
    use objc2_foundation::{NSObjectProtocol, NSString};
    use objc2_web_kit::{WKContentWorld, WKWebView};

    let Some(main_thread) = MainThreadMarker::new() else {
        return;
    };
    // SAFETY: Tauri passes its live WKWebView, on the main thread, for the length of this call.
    unsafe {
        let webview: &WKWebView = &*webview.cast();
        // Added in macOS 11.
        if !webview.respondsToSelector(
            sel!(callAsyncJavaScript:arguments:inFrame:inContentWorld:completionHandler:),
        ) {
            return;
        }
        webview.callAsyncJavaScript_arguments_inFrame_inContentWorld_completionHandler(
            &NSString::from_str(WAIT_FOR_JOBS),
            None,
            None,
            &WKContentWorld::pageWorld(main_thread),
            None,
        );
    }
}
