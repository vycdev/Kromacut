//! The folder Kromacut saves projects in (#328).
//!
//! Only the native folder dialog sets it, and the webview then names files inside it, never paths,
//! so a page cannot reach files anywhere else. Errors are short codes the webview translates.

use crate::safe_save::{begin_save, SafeSaves};
use serde::{Deserialize, Serialize};
use std::fs::{metadata, read_dir, File, Metadata, OpenOptions};
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;

/// Matches PROJECT_MAX_BYTES in src/lib/projectFile.ts.
const MAX_PROJECT_BYTES: u64 = 128 * 1024 * 1024;
const EXTENSION: &str = "kproj";

#[derive(Debug, Serialize, Deserialize)]
struct SavedFolder {
    path: PathBuf,
}

#[derive(Debug, Serialize)]
pub struct ProjectFolder {
    name: String,
    path: String,
}

/// A project file. Its time and size tell whether something else changed it.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct FileStamp {
    /// Milliseconds since the Unix epoch.
    modified: u64,
    size: u64,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct ProjectEntry {
    name: String,
    #[serde(flatten)]
    stamp: FileStamp,
}

fn code(error: &std::io::Error) -> String {
    match error.kind() {
        ErrorKind::NotFound => "notFound",
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => "readOnly",
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "full",
        _ => "failed",
    }
    .to_string()
}

fn log_code(action: &str, error: std::io::Error) -> String {
    log::warn!("Failed to {action}: {error}");
    code(&error)
}

fn settings_file<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|directory| directory.join("project-folder.json"))
        .map_err(|error| format!("Failed to resolve the app config directory: {error}"))
}

fn saved_folder<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let text = std::fs::read_to_string(settings_file(app).ok()?).ok()?;
    let folder: SavedFolder = serde_json::from_str(&text).ok()?;
    folder.path.is_absolute().then_some(folder.path)
}

fn describe(path: &Path) -> ProjectFolder {
    let full = path.to_string_lossy().into_owned();
    ProjectFolder {
        name: path
            .file_name()
            .map_or_else(|| full.clone(), |name| name.to_string_lossy().into_owned()),
        path: full,
    }
}

/// The saved folder, or `noFolder` / `missing` when there is none to use. The webview names the
/// folder it means, so a save still running after the user chose another never lands there.
fn usable_folder<R: Runtime>(app: &AppHandle<R>, wanted: &str) -> Result<PathBuf, String> {
    let folder = saved_folder(app)
        .filter(|folder| folder.to_string_lossy() == wanted)
        .ok_or("noFolder")?;
    if folder.is_dir() {
        Ok(folder)
    } else {
        Err("missing".to_string())
    }
}

/// The file `name` stands for in `folder`, when it is a plain project file name.
fn project_path(folder: &Path, name: &str) -> Result<PathBuf, String> {
    let plain = Path::new(name).file_name().is_some_and(|file| file == name)
        && !name.contains(['/', '\\', ':'])
        && !name.chars().any(char::is_control);
    let path = folder.join(name);
    let project = path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case(EXTENSION));
    if plain && project && !name.starts_with('.') {
        Ok(path)
    } else {
        Err("badName".to_string())
    }
}

fn stamp(file: &Metadata) -> FileStamp {
    FileStamp {
        modified: file
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |age| u64::try_from(age.as_millis()).unwrap_or(0)),
        size: file.len(),
    }
}

fn list(folder: &Path) -> std::io::Result<Vec<ProjectEntry>> {
    Ok(read_dir(folder)?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let path = project_path(folder, &name).ok()?;
            // Follows links, so a linked project lists with its own time and size.
            let file = metadata(path).ok().filter(Metadata::is_file)?;
            Some(ProjectEntry {
                name,
                stamp: stamp(&file),
            })
        })
        .collect())
}

/// Checks that the destination is still what the webview last saw: absent without `expected`,
/// otherwise the same time and size.
fn check_destination(path: &Path, expected: Option<FileStamp>) -> Result<(), String> {
    match (metadata(path), expected) {
        (Ok(_), None) => Err("exists".to_string()),
        (Ok(file), Some(expected)) if stamp(&file) == expected => Ok(()),
        (Ok(_), Some(_)) => Err("changed".to_string()),
        (Err(error), None) if error.kind() == ErrorKind::NotFound => Ok(()),
        (Err(error), _) => Err(code(&error)),
    }
}

#[tauri::command]
pub fn project_folder<R: Runtime>(app: AppHandle<R>) -> Option<ProjectFolder> {
    saved_folder(&app).as_deref().map(describe)
}

/// Shows the native folder picker and saves the choice. None means cancelled.
#[tauri::command]
pub async fn choose_project_folder<R: Runtime>(
    app: AppHandle<R>,
    title: String,
) -> Result<Option<ProjectFolder>, String> {
    let settings = settings_file(&app)?;
    let mut dialog = app.dialog().file().set_title(title);
    if let Some(folder) = saved_folder(&app).filter(|folder| folder.is_dir()) {
        dialog = dialog.set_directory(folder);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let Some(picked) = dialog.blocking_pick_folder() else {
            return Ok(None);
        };
        let path = picked
            .into_path()
            .map_err(|error| format!("Unsupported folder location: {error}"))?;
        check_writable(&path)?;
        save_folder(&settings, &path)?;
        Ok(Some(describe(&path)))
    })
    .await
    .map_err(|error| format!("Failed to run the folder picker: {error}"))?
}

/// Creates and removes an empty file, the only check that also covers network and synced folders.
fn check_writable(folder: &Path) -> Result<(), String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let probe = folder.join(format!(".kromacut-check-{stamp}.tmp"));
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
        .map_err(|error| log_code("write to the project folder", error))?;
    let _ = std::fs::remove_file(probe);
    Ok(())
}

fn save_folder(settings: &Path, folder: &Path) -> Result<(), String> {
    let json = serde_json::to_string(&SavedFolder {
        path: folder.to_path_buf(),
    })
    .map_err(|error| format!("Failed to save the project folder: {error}"))?;
    settings
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| std::fs::write(settings, json))
        .map_err(|error| log_code("save the project folder", error))
}

/// Forgets the folder. Its files stay where they are.
#[tauri::command]
pub fn forget_project_folder<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    match std::fs::remove_file(settings_file(&app)?) {
        Err(error) if error.kind() != ErrorKind::NotFound => {
            Err(log_code("forget the project folder", error))
        }
        _ => Ok(()),
    }
}

#[tauri::command(async)]
pub fn list_projects<R: Runtime>(
    app: AppHandle<R>,
    folder: String,
) -> Result<Vec<ProjectEntry>, String> {
    list(&usable_folder(&app, &folder)?).map_err(|error| log_code("list the projects", error))
}

#[tauri::command(async)]
pub fn project_entry<R: Runtime>(
    app: AppHandle<R>,
    folder: String,
    name: String,
) -> Result<ProjectEntry, String> {
    let path = project_path(&usable_folder(&app, &folder)?, &name)?;
    let file = metadata(path).map_err(|error| code(&error))?;
    Ok(ProjectEntry {
        name,
        stamp: stamp(&file),
    })
}

/// Reads a project, or only its first `limit` bytes, which hold its thumbnail.
#[tauri::command(async)]
pub fn read_project<R: Runtime>(
    app: AppHandle<R>,
    folder: String,
    name: String,
    limit: Option<u64>,
) -> Result<tauri::ipc::Response, String> {
    let path = project_path(&usable_folder(&app, &folder)?, &name)?;
    let read = || {
        let file = File::open(&path)?;
        let size = file.metadata()?.len();
        if limit.is_none() && size > MAX_PROJECT_BYTES {
            return Ok(None);
        }
        let wanted = limit.unwrap_or(MAX_PROJECT_BYTES).min(size);
        let mut bytes = Vec::with_capacity(usize::try_from(wanted).unwrap_or(0));
        file.take(wanted).read_to_end(&mut bytes)?;
        Ok(Some(bytes))
    };
    read()
        .map_err(|error| log_code("read the project", error))?
        .map(tauri::ipc::Response::new)
        .ok_or_else(|| "tooLarge".to_string())
}

/// Starts replacing or creating a project and returns the temporary path to stream it into.
/// `finish_safe_file_save` puts it in place, so a failed save leaves the old project as it was.
#[tauri::command(async)]
pub fn begin_project_save<R: Runtime>(
    folder: String,
    name: String,
    expected: Option<FileStamp>,
    app: AppHandle<R>,
    state: State<'_, SafeSaves>,
) -> Result<String, String> {
    let folder = usable_folder(&app, &folder)?;
    let path = project_path(&folder, &name)?;
    check_destination(&path, expected)?;
    // Replace the file a link points to, not the link, as Save As does.
    let path = std::fs::canonicalize(&path).unwrap_or(path);
    let check = Box::new(move |path: &Path| check_destination(path, expected));
    begin_save(&app, &state, path, Some(check)).map_err(|error| {
        log::warn!("Failed to start saving a project: {error}");
        // The usual cause: the folder or the file cannot be written.
        check_writable(&folder)
            .err()
            .unwrap_or_else(|| "readOnly".to_string())
    })
}

/// Renames a project without replacing another one.
#[tauri::command(async)]
pub fn rename_project<R: Runtime>(
    app: AppHandle<R>,
    folder: String,
    from: String,
    expected: FileStamp,
    to: String,
) -> Result<ProjectEntry, String> {
    let directory = usable_folder(&app, &folder)?;
    check_destination(&project_path(&directory, &from)?, Some(expected))?;
    rename(&directory, &from, &to)?;
    project_entry(app, folder, to)
}

fn rename(folder: &Path, from: &str, to: &str) -> Result<(), String> {
    let source = project_path(folder, from)?;
    let target = project_path(folder, to)?;
    let same_file = |a: &Path, b: &Path| matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b);
    // On a case-insensitive disk "fox" and "Fox" are one file, which may change its case.
    if target.symlink_metadata().is_ok() && !same_file(&source, &target) {
        return Err("exists".to_string());
    }
    std::fs::rename(source, target).map_err(|error| log_code("rename the project", error))
}

/// Moves a project to the system's trash, where it can be restored.
#[tauri::command(async)]
pub fn delete_project<R: Runtime>(
    app: AppHandle<R>,
    folder: String,
    name: String,
    expected: FileStamp,
) -> Result<(), String> {
    let path = project_path(&usable_folder(&app, &folder)?, &name)?;
    check_destination(&path, Some(expected))?;
    move_to_trash(&path).map_err(|error| {
        log::warn!("Failed to move a project to the trash: {error}");
        "failed".to_string()
    })
}

fn move_to_trash(path: &Path) -> Result<(), trash::Error> {
    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut context = trash::TrashContext::default();
    // The default asks Finder, which needs the user's permission to automate it.
    #[cfg(target_os = "macos")]
    trash::macos::TrashContextExtMacos::set_delete_method(
        &mut context,
        trash::macos::DeleteMethod::NsFileManager,
    );
    context.delete(path)
}

/// Shows a project in the system's file manager.
#[tauri::command(async)]
pub fn reveal_project<R: Runtime>(
    app: AppHandle<R>,
    folder: String,
    name: String,
) -> Result<(), String> {
    let folder = usable_folder(&app, &folder)?;
    let path = project_path(&folder, &name)?;
    path.symlink_metadata().map_err(|error| code(&error))?;
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open")
        .arg("-R")
        .arg(path)
        .spawn();
    #[cfg(target_os = "windows")]
    let result = {
        use std::os::windows::process::CommandExt;
        // Explorer parses its own command line: the quotes must follow the comma.
        std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{}\"", path.display()))
            .spawn()
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = {
        let _ = path;
        std::process::Command::new("xdg-open").arg(folder).spawn()
    };
    result
        .map(|_| ())
        .map_err(|error| log_code("show the project", error))
}

#[cfg(test)]
mod tests {
    use super::{
        check_destination, check_writable, describe, list, project_path, rename, save_folder,
        stamp, FileStamp, SavedFolder,
    };
    use std::fs::{create_dir_all, metadata, read, remove_dir_all, write};
    use std::path::{Path, PathBuf};

    fn test_directory(name: &str) -> PathBuf {
        let folder = format!("kromacut-project-folder-{name}-{}", std::process::id());
        let directory = std::env::temp_dir().join(folder);
        let _ = remove_dir_all(&directory);
        create_dir_all(&directory).unwrap();
        directory
    }

    #[test]
    fn names_stay_inside_the_folder() {
        let folder = Path::new("projects");
        assert_eq!(
            project_path(folder, "Fox (2).kproj").unwrap(),
            folder.join("Fox (2).kproj")
        );
        assert!(project_path(folder, "Fuchs ä 狐.KPROJ").is_ok());
        for name in [
            "",
            ".kproj",
            ".hidden.kproj",
            "fox.png",
            "../fox.kproj",
            "a/fox.kproj",
            "a\\fox.kproj",
            "C:fox.kproj",
            "/fox.kproj",
            "fox\n.kproj",
            "..",
        ] {
            assert_eq!(
                project_path(folder, name).unwrap_err(),
                "badName",
                "{name:?}"
            );
        }
    }

    #[test]
    fn lists_only_project_files() {
        let folder = test_directory("list");
        write(folder.join("Fox.kproj"), b"12345").unwrap();
        write(folder.join("notes.txt"), b"x").unwrap();
        write(folder.join(".kromacut-save-1-1.tmp"), b"x").unwrap();
        create_dir_all(folder.join("folder.kproj")).unwrap();
        let entries = list(&folder).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "Fox.kproj");
        assert_eq!(entries[0].stamp.size, 5);
        assert!(entries[0].stamp.modified > 0);
        assert!(list(&folder.join("gone")).is_err());
        remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_save_never_replaces_a_file_it_did_not_expect() {
        let folder = test_directory("expect");
        let path = folder.join("Fox.kproj");
        assert_eq!(check_destination(&path, None), Ok(()));
        let gone = FileStamp {
            modified: 1,
            size: 1,
        };
        assert_eq!(
            check_destination(&path, Some(gone)).unwrap_err(),
            "notFound"
        );
        write(&path, b"12345").unwrap();
        let seen = stamp(&metadata(&path).unwrap());
        assert_eq!(check_destination(&path, None).unwrap_err(), "exists");
        assert_eq!(check_destination(&path, Some(seen)), Ok(()));
        write(&path, b"1234567").unwrap();
        assert_eq!(check_destination(&path, Some(seen)).unwrap_err(), "changed");
        remove_dir_all(folder).unwrap();
    }

    #[test]
    fn rename_keeps_both_files_on_a_clash() {
        let folder = test_directory("rename");
        write(folder.join("Fox.kproj"), b"fox").unwrap();
        write(folder.join("Owl.kproj"), b"owl").unwrap();
        assert_eq!(
            rename(&folder, "Fox.kproj", "Owl.kproj").unwrap_err(),
            "exists"
        );
        assert_eq!(read(folder.join("Fox.kproj")).unwrap(), b"fox");
        assert_eq!(read(folder.join("Owl.kproj")).unwrap(), b"owl");
        assert_eq!(
            rename(&folder, "Cat.kproj", "Dog.kproj").unwrap_err(),
            "notFound"
        );
        // Only the case changes.
        rename(&folder, "Fox.kproj", "fox.kproj").unwrap();
        rename(&folder, "fox.kproj", "Den.kproj").unwrap();
        assert_eq!(read(folder.join("Den.kproj")).unwrap(), b"fox");
        remove_dir_all(folder).unwrap();
    }

    #[test]
    fn the_folder_is_remembered_and_described() {
        let directory = test_directory("settings");
        let settings = directory.join("config").join("project-folder.json");
        save_folder(&settings, &directory).unwrap();
        let saved: SavedFolder = serde_json::from_slice(&read(&settings).unwrap()).unwrap();
        assert_eq!(saved.path, directory);
        assert_eq!(
            describe(&directory).name,
            directory.file_name().unwrap().to_string_lossy()
        );
        remove_dir_all(directory).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_read_only_folder_is_refused() {
        use std::os::unix::fs::PermissionsExt;
        let folder = test_directory("read-only");
        assert_eq!(check_writable(&folder), Ok(()));
        assert!(list(&folder).unwrap().is_empty());
        std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o555)).unwrap();
        assert_eq!(check_writable(&folder).unwrap_err(), "readOnly");
        assert_eq!(
            check_writable(&folder.join("gone")).unwrap_err(),
            "notFound"
        );
        std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o755)).unwrap();
        remove_dir_all(folder).unwrap();
    }
}
