use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{create_dir_all, File, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
#[cfg(not(target_os = "windows"))]
use std::process::Command;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
mod default_app;
mod long_jobs;
mod opened_files;
mod project_folder;
mod safe_save;
mod slicer_apps;
mod slicer_handoff;
use default_app::open_with_default_app;
use long_jobs::wait_for_long_jobs;
use opened_files::{enqueue_and_notify, take_opened_file, OpenedFiles};
use project_folder::{
    begin_project_save, choose_project_folder, delete_project, forget_project_folder,
    list_projects, project_entry, project_folder, read_project, rename_project, reveal_project,
};
use safe_save::{begin_safe_file_save, discard_safe_file_save, finish_safe_file_save, SafeSaves};
use slicer_apps::{find_slicer_app, list_slicer_apps, pick_slicer_app};
use slicer_handoff::open_model_in_slicer;

const RELEASES_URL: &str = "https://github.com/vycdev/Kromacut/releases";
const REPOSITORY_URL: &str = "https://github.com/vycdev/Kromacut";

#[derive(Debug, Serialize, Deserialize)]
struct VersionInfo {
    version: String,
    download_url: Option<String>,
    release_notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    release_notes_localized: Option<HashMap<String, String>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DiagnosticSession {
    id: String,
    path: String,
}

#[derive(Default)]
struct DiagnosticWriterState {
    writers: Mutex<HashMap<String, BufWriter<File>>>,
}

fn auto_paint_diagnostics_directory(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_log_dir()
        .map_err(|error| format!("Failed to resolve the app log directory: {error}"))?
        .join("auto-paint-diagnostics");
    create_dir_all(&directory)
        .map_err(|error| format!("Failed to create the diagnostics directory: {error}"))?;
    Ok(directory)
}

fn unix_timestamp_millis() -> Result<u128, String> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .map_err(|error| format!("System clock is before the Unix epoch: {error}"))
}

fn create_diagnostic_file(
    directory: &Path,
    timestamp: u128,
) -> Result<(String, PathBuf, File), String> {
    for collision in 0..1_000_u16 {
        let id = if collision == 0 {
            format!("auto-paint-{timestamp}")
        } else {
            format!("auto-paint-{timestamp}-{collision}")
        };
        let path = directory.join(format!("{id}.jsonl"));
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => return Ok((id, path, file)),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => {
                return Err(format!("Failed to create the diagnostic file: {error}"));
            }
        }
    }

    Err("Could not allocate a unique diagnostic file name".to_string())
}

fn append_diagnostic_entries<W: Write>(writer: &mut W, entries: &[String]) -> Result<(), String> {
    if entries
        .iter()
        .any(|entry| entry.contains('\n') || entry.contains('\r'))
    {
        return Err("Diagnostic entries must contain exactly one JSON line".to_string());
    }

    for entry in entries {
        writer
            .write_all(entry.as_bytes())
            .and_then(|_| writer.write_all(b"\n"))
            .map_err(|error| format!("Failed to append to the diagnostic file: {error}"))?;
    }
    writer
        .flush()
        .map_err(|error| format!("Failed to flush the diagnostic file: {error}"))
}

#[tauri::command]
fn begin_auto_paint_diagnostic(
    app: AppHandle,
    state: State<'_, DiagnosticWriterState>,
) -> Result<DiagnosticSession, String> {
    let directory = auto_paint_diagnostics_directory(&app)?;
    let timestamp = unix_timestamp_millis()?;
    let (id, path, file) = create_diagnostic_file(&directory, timestamp)?;
    state
        .writers
        .lock()
        .map_err(|_| "Diagnostic writer lock was poisoned".to_string())?
        .insert(id.clone(), BufWriter::new(file));

    Ok(DiagnosticSession {
        id,
        path: path.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
fn append_auto_paint_diagnostic(
    session_id: String,
    entries: Vec<String>,
    state: State<'_, DiagnosticWriterState>,
) -> Result<(), String> {
    let mut writers = state
        .writers
        .lock()
        .map_err(|_| "Diagnostic writer lock was poisoned".to_string())?;
    let writer = writers
        .get_mut(&session_id)
        .ok_or_else(|| format!("Unknown or closed diagnostic session: {session_id}"))?;

    append_diagnostic_entries(writer, &entries)
}

#[tauri::command]
fn finish_auto_paint_diagnostic(
    session_id: String,
    state: State<'_, DiagnosticWriterState>,
) -> Result<(), String> {
    let mut writers = state
        .writers
        .lock()
        .map_err(|_| "Diagnostic writer lock was poisoned".to_string())?;
    let mut writer = writers
        .remove(&session_id)
        .ok_or_else(|| format!("Unknown or closed diagnostic session: {session_id}"))?;
    writer
        .flush()
        .map_err(|error| format!("Failed to close the diagnostic file: {error}"))
}

#[tauri::command]
async fn open_auto_paint_diagnostics_directory(app: AppHandle) -> Result<String, String> {
    let directory = auto_paint_diagnostics_directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        open_with_default_app(&directory)
            .map_err(|error| format!("Failed to open the diagnostics directory: {error}"))?;
        Ok(directory.to_string_lossy().into_owned())
    })
    .await
    .map_err(|error| format!("Failed to run the directory launcher: {error}"))?
}

fn normalized_version(version: &str) -> &str {
    version.trim().trim_start_matches(['v', 'V'])
}

fn is_different_version(latest: &str, current: &str) -> bool {
    normalized_version(latest) != normalized_version(current)
}

#[tauri::command]
async fn check_for_updates(current_version: String) -> Result<Option<VersionInfo>, String> {
    // Try to fetch version info from kromacut.com/version.json
    let url = "https://kromacut.com/version.json";

    match reqwest::get(url).await {
        Ok(response) => {
            if response.status().is_success() {
                match response.json::<VersionInfo>().await {
                    Ok(version_info) => {
                        if is_different_version(&version_info.version, &current_version) {
                            Ok(Some(version_info))
                        } else {
                            Ok(None)
                        }
                    }
                    Err(e) => Err(format!("Failed to parse version info: {}", e)),
                }
            } else {
                Err(format!("Server returned status: {}", response.status()))
            }
        }
        Err(e) => Err(format!("Failed to check for updates: {}", e)),
    }
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn open_releases_page() -> Result<(), String> {
    open_external_url(RELEASES_URL)
}

#[tauri::command]
fn open_repository_page() -> Result<(), String> {
    open_external_url(REPOSITORY_URL)
}

fn legal_page_url(path: &str) -> Result<String, String> {
    let segments: Vec<_> = path.strip_prefix('/').unwrap_or("").split('/').collect();
    let supported = match segments.as_slice() {
        ["privacy" | "terms" | "awards"] => true,
        [language, "privacy" | "terms" | "awards"] => matches!(
            *language,
            "fr" | "de" | "it" | "ro" | "es" | "ja" | "zh-CN" | "hi" | "pt-PT" | "uk" | "bn"
        ),
        _ => false,
    };
    if !supported {
        return Err("Unsupported legal page".to_string());
    }
    Ok(format!("https://kromacut.com{path}"))
}

#[tauri::command]
fn open_legal_page(path: String) -> Result<(), String> {
    open_external_url(&legal_page_url(&path)?)
}

fn announcement_url(input: &str) -> Result<reqwest::Url, String> {
    let invalid = "Invalid announcement link";
    let url = reqwest::Url::parse(input).map_err(|_| invalid)?;
    if url.scheme() != "https"
        || !url.has_host()
        || !url.username().is_empty()
        || url.password().is_some()
        || input.contains('\\')
        || input.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(invalid.to_string());
    }
    Ok(url)
}

#[tauri::command]
async fn open_announcement_link(url: String) -> Result<(), String> {
    let url = announcement_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || open_external_url(url.as_str()))
        .await
        .map_err(|error| format!("Failed to run the browser launcher: {error}"))?
}

fn open_external_url(url: &str) -> Result<(), String> {
    // ShellExecuteExW takes the URL as one string, including any query parameters.
    // Never pass a URL from a notification through a command interpreter.
    #[cfg(target_os = "windows")]
    let result = open_with_default_app(Path::new(url));

    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(url).spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(url).spawn();

    result
        .map(|_| ())
        .map_err(|e| format!("Failed to open web page: {}", e))
}

/// The app's config, assets and capabilities. The macro can only expand once per crate.
fn app_context<R: tauri::Runtime>() -> tauri::Context<R> {
    tauri::generate_context!()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(DiagnosticWriterState::default())
        .manage(OpenedFiles::default())
        .manage(SafeSaves::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            enqueue_and_notify(
                app,
                args.into_iter().skip(1).map(PathBuf::from),
                Path::new(&cwd),
            );
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            check_for_updates,
            get_app_version,
            open_releases_page,
            open_repository_page,
            open_legal_page,
            open_announcement_link,
            take_opened_file,
            begin_safe_file_save,
            finish_safe_file_save,
            discard_safe_file_save,
            project_folder,
            choose_project_folder,
            forget_project_folder,
            list_projects,
            project_entry,
            read_project,
            begin_project_save,
            rename_project,
            delete_project,
            reveal_project,
            begin_auto_paint_diagnostic,
            append_auto_paint_diagnostic,
            finish_auto_paint_diagnostic,
            open_auto_paint_diagnostics_directory,
            open_model_in_slicer,
            list_slicer_apps,
            find_slicer_app,
            pick_slicer_app,
            wait_for_long_jobs
        ])
        .setup(|app| {
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            app.state::<OpenedFiles>().enqueue(
                std::env::args_os().skip(1).map(PathBuf::from),
                &std::env::current_dir()?,
            );
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .build(app_context())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let paths = urls.into_iter().filter_map(|url| url.to_file_path().ok());
                if let Ok(cwd) = std::env::current_dir() {
                    enqueue_and_notify(_app, paths, &cwd);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{
        append_diagnostic_entries, create_diagnostic_file, is_different_version, VersionInfo,
    };
    use std::fs::{create_dir_all, read_to_string, remove_dir_all, File};
    use std::io::Cursor;

    #[test]
    fn announcement_links_only_open_https_pages() {
        let link = "https://example.com/guide?printer=U1&layers=4#setup";
        assert_eq!(super::announcement_url(link).unwrap().as_str(), link);
        for invalid in [
            "javascript:alert(1)",
            "data:text/html,test",
            "http://example.com/",
            "file:///tmp/test",
            "/internal",
            "//example.com",
            "https://user:pass@example.com",
            "https://example.com/\nnext",
            "https://example.com/\\path",
            "https://",
        ] {
            assert!(super::announcement_url(invalid).is_err(), "{invalid}");
        }
    }

    #[test]
    fn legal_page_urls_only_allow_published_notices() {
        for language in [
            "", "fr", "de", "it", "ro", "es", "ja", "zh-CN", "hi", "pt-PT", "uk", "bn",
        ] {
            for page in ["privacy", "terms", "awards"] {
                let path = if language.is_empty() {
                    format!("/{page}")
                } else {
                    format!("/{language}/{page}")
                };
                assert_eq!(
                    super::legal_page_url(&path).unwrap(),
                    format!("https://kromacut.com{path}")
                );
            }
        }
        for path in [
            "https://example.com/privacy",
            "//example.com/privacy",
            "/app",
            "/xx/privacy",
            "/ro/../privacy",
            "/privacy?next=example.com",
            "/privacy&calc",
            "privacy",
            "/terms/",
            "/awards/",
            "/xx/awards",
        ] {
            assert!(super::legal_page_url(path).is_err(), "{path}");
        }
    }

    fn diagnostic_test_directory(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "kromacut-{name}-{}-{}",
            std::process::id(),
            super::unix_timestamp_millis().unwrap()
        ))
    }

    #[test]
    fn detects_any_different_release_version() {
        assert!(is_different_version("2.6.1", "2.6.0"));
        assert!(is_different_version("2.6.0", "3.0.0"));
        assert!(is_different_version("3.0.0", "2.9.9"));
    }

    #[test]
    fn platform_file_association_configs_are_valid_tauri_configs() {
        let base: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        for (platform, field) in [
            (include_str!("../tauri.linux.conf.json"), "linux"),
            (include_str!("../tauri.macos.conf.json"), "macOS"),
        ] {
            let mut merged = base.clone();
            let overlay: serde_json::Value = serde_json::from_str(platform).unwrap();
            merged["bundle"][field] = overlay["bundle"][field].clone();
            let config: tauri::Config = serde_json::from_value(merged).unwrap();
            assert_eq!(config.bundle.file_associations.unwrap().len(), 2);
        }
    }

    #[test]
    fn ignores_exact_version_matches() {
        assert!(!is_different_version("2.6.0", "2.6.0"));
        assert!(!is_different_version(" v2.6.0 ", "2.6.0"));
    }

    #[test]
    fn version_info_preserves_localized_release_notes() {
        let feed = include_str!("../../public/version.json");
        let version: VersionInfo = serde_json::from_str(feed).unwrap();
        let notes = version.release_notes_localized.as_ref().unwrap();
        assert_eq!(notes.len(), 12);
        assert_eq!(notes.get("en"), version.release_notes.as_ref());
        assert_ne!(notes.get("ja"), notes.get("en"));
        let serialized = serde_json::to_value(version).unwrap();
        let original: serde_json::Value = serde_json::from_str(feed).unwrap();
        assert_eq!(
            serialized["release_notes_localized"],
            original["release_notes_localized"]
        );
    }

    #[test]
    fn version_info_accepts_legacy_release_notes() {
        let version: VersionInfo =
            serde_json::from_str(r#"{"version":"1.0.0","release_notes":"Legacy release notes"}"#)
                .unwrap();
        assert!(version.release_notes_localized.is_none());
        assert_eq!(
            version.release_notes.as_deref(),
            Some("Legacy release notes")
        );
        let serialized = serde_json::to_value(version).unwrap();
        assert!(serialized.get("release_notes_localized").is_none());
    }

    #[test]
    fn diagnostic_file_creation_avoids_collisions_and_persists_flushed_jsonl() {
        let directory = diagnostic_test_directory("diagnostic-file");
        create_dir_all(&directory).unwrap();
        let timestamp = 123_u128;
        File::create(directory.join("auto-paint-123.jsonl")).unwrap();

        let (id, path, file) = create_diagnostic_file(&directory, timestamp).unwrap();
        assert_eq!(id, "auto-paint-123-1");
        let mut writer = std::io::BufWriter::new(file);
        append_diagnostic_entries(
            &mut writer,
            &[
                "{\"kind\":\"start\"}".to_string(),
                "{\"kind\":\"end\"}".to_string(),
            ],
        )
        .unwrap();
        assert_eq!(
            read_to_string(&path).unwrap(),
            "{\"kind\":\"start\"}\n{\"kind\":\"end\"}\n"
        );

        drop(writer);
        remove_dir_all(directory).unwrap();
    }

    #[test]
    fn diagnostic_append_rejects_multiline_batches_without_partial_writes() {
        let mut output = Cursor::new(Vec::<u8>::new());
        let error = append_diagnostic_entries(
            &mut output,
            &[
                "{\"kind\":\"valid\"}".to_string(),
                "invalid\nline".to_string(),
            ],
        )
        .unwrap_err();

        assert!(error.contains("exactly one JSON line"));
        assert!(output.into_inner().is_empty());
    }
}
