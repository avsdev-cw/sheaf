//! Sheaf: the native shell.
//!
//! This program does only what a web page cannot: read and write files, show
//! the system file dialogs, ask git for the committed text of a file, and open
//! links in the user's browser. Everything else is in the `ui` folder.
//!
//! The commands below are called from JavaScript through `invoke`. Their
//! logic lives in `files.rs`; these functions only convert types.

// Do not open a console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod encodings;
mod files;
mod recovery;
mod userwords;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use encodings::Encoding;
use serde::Serialize;
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, FilePath};

const MARKDOWN_EXTENSIONS: [&str; 5] =
    ["md", "markdown", "mdown", "mkd", "txt"];

// ---------- Types sent to the front end ----------

/// The result of `read_file`.
#[derive(Serialize)]
struct FileContents {
    content: String,
    encoding: String,
    guessed: bool,
    modified: u64,
    size: u64,
}

impl From<files::FileText> for FileContents {
    fn from(file: files::FileText) -> Self {
        FileContents {
            content: file.content,
            encoding: file.encoding.id().to_string(),
            guessed: file.guessed,
            modified: file.modified,
            size: file.size,
        }
    }
}

/// One entry of `list_dir`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderEntry {
    name: String,
    is_dir: bool,
    modified: u64,
}

/// The result of `stat_file`.
#[derive(Serialize)]
struct FileInfo {
    modified: u64,
    size: u64,
}

// ---------- File commands ----------

/// The encoding with the given name, or an error naming it.
fn parse_encoding(id: &str) -> Result<Encoding, String> {
    Encoding::from_id(id).ok_or_else(|| format!("unknown encoding {}", id))
}

/// Reads a text file, working out its encoding.
#[tauri::command]
async fn read_file(path: String) -> Result<FileContents, String> {
    files::read_text(Path::new(&path)).map(FileContents::from)
}

/// Reads a text file as the named encoding.
#[tauri::command]
async fn read_file_as(
    path: String,
    encoding: String,
) -> Result<FileContents, String> {
    let encoding = parse_encoding(&encoding)?;

    files::read_text_as(Path::new(&path), encoding).map(FileContents::from)
}

/// Writes a text file (UTF-8 unless an encoding is named) and returns its
/// new modified time in milliseconds.
#[tauri::command]
async fn write_file(
    path: String,
    content: String,
    encoding: Option<String>,
) -> Result<u64, String> {
    let encoding = match encoding {
        Some(id) => parse_encoding(&id)?,
        None => Encoding::Utf8,
    };

    files::write_text(Path::new(&path), &content, encoding)
}

/// Returns a file's modified time and size, or nothing if it is gone.
#[tauri::command]
async fn stat_file(path: String) -> Option<FileInfo> {
    files::status(Path::new(&path)).map(|status| FileInfo {
        modified: status.modified,
        size: status.size,
    })
}

/// Returns the text of a file as of the last git commit, if it has one.
#[tauri::command]
async fn git_head_content(path: String) -> Option<String> {
    files::git_head_content(Path::new(&path))
}

/// Returns the files named on the command line when the app was started.
#[tauri::command]
fn startup_files() -> Vec<String> {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let working_directory = std::env::current_dir().unwrap_or_default();

    files::startup_paths(&arguments, &working_directory)
}

// ---------- Folder commands ----------

/// Lists the entries of a folder.
#[tauri::command]
async fn list_dir(path: String) -> Result<Vec<FolderEntry>, String> {
    let entries = files::list_dir(Path::new(&path))?;

    Ok(entries
        .into_iter()
        .map(|entry| FolderEntry {
            name: entry.name,
            is_dir: entry.is_dir,
            modified: entry.modified,
        })
        .collect())
}

/// Creates a new, empty file.
#[tauri::command]
async fn create_file(path: String) -> Result<(), String> {
    files::create_file(Path::new(&path))
}

/// Creates a new folder.
#[tauri::command]
async fn create_dir(path: String) -> Result<(), String> {
    files::create_dir(Path::new(&path))
}

/// Renames or moves a file or folder, refusing to replace anything.
#[tauri::command]
async fn rename_path(from: String, to: String) -> Result<(), String> {
    files::rename_path(Path::new(&from), Path::new(&to))
}

/// Moves a file or folder to the trash (recycle bin).
#[tauri::command]
async fn trash_path(path: String) -> Result<(), String> {
    trash::delete(&path)
        .map_err(|err| format!("cannot move {} to the trash: {}", path, err))
}

/// Lists the Markdown and text files under a folder, for searching.
#[tauri::command]
async fn find_text_files(root: String, limit: usize) -> Vec<String> {
    files::text_files_under(Path::new(&root), limit)
}

// ---------- Dialogs ----------

fn path_to_string(path: FilePath) -> Option<String> {
    path.into_path()
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
}

/// Shows the Open dialog and returns the chosen paths (none if cancelled).
#[tauri::command]
async fn pick_open_files(app: tauri::AppHandle) -> Vec<String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Markdown", &MARKDOWN_EXTENSIONS)
        .add_filter("All files", &["*"])
        .blocking_pick_files();

    picked
        .unwrap_or_default()
        .into_iter()
        .filter_map(path_to_string)
        .collect()
}

/// Shows the Save dialog and returns the chosen path (none if cancelled).
#[tauri::command]
async fn pick_save_file(
    app: tauri::AppHandle,
    suggested_name: String,
) -> Option<String> {
    app.dialog()
        .file()
        .set_file_name(suggested_name)
        .add_filter("Markdown", &MARKDOWN_EXTENSIONS)
        .add_filter("All files", &["*"])
        .blocking_save_file()
        .and_then(path_to_string)
}

/// Shows the Open Folder dialog and returns the chosen folder.
#[tauri::command]
async fn pick_folder(app: tauri::AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .blocking_pick_folder()
        .and_then(path_to_string)
}

// ---------- Opening links ----------

/// The program that opens a URL on this operating system, with its arguments.
fn url_opener(url: &str) -> Command {
    if cfg!(target_os = "windows") {
        let mut command = Command::new("rundll32");
        command.args(["url.dll,FileProtocolHandler", url]);
        command
    } else if cfg!(target_os = "macos") {
        let mut command = Command::new("open");
        command.arg(url);
        command
    } else {
        let mut command = Command::new("xdg-open");
        command.arg(url);
        command
    }
}

/// Opens a web or mail link in the user's default application.
#[tauri::command]
async fn open_external(url: String) -> Result<(), String> {
    if !files::is_allowed_url(&url) {
        return Err(format!("refusing to open {}", url));
    }

    url_opener(&url)
        .status()
        .map(|_| ())
        .map_err(|err| format!("cannot open {}: {}", url, err))
}

/// Shows a file or folder in the system file manager.
#[tauri::command]
async fn reveal_path(path: String) -> Result<(), String> {
    let target = Path::new(&path);

    let mut command = if cfg!(target_os = "windows") {
        let mut command = Command::new("explorer");
        command.arg(format!("/select,{}", path));
        command
    } else if cfg!(target_os = "macos") {
        let mut command = Command::new("open");
        command.args(["-R", &path]);
        command
    } else {
        // Linux file managers have no common "select this file" option, so
        // open the folder that holds it.
        let folder = if target.is_dir() {
            target
        } else {
            target.parent().unwrap_or(target)
        };
        let mut command = Command::new("xdg-open");
        command.arg(folder);
        command
    };

    command
        .status()
        .map(|_| ())
        .map_err(|err| format!("cannot show {}: {}", path, err))
}

// ---------- Crash recovery ----------

/// The running window's recovery session, once it has started.
#[derive(Default)]
struct RecoveryState(Mutex<Option<recovery::Session>>);

fn recovery_base(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("recovery"))
        .map_err(|err| format!("no place to keep recovery files: {}", err))
}

// ---------- Spelling words ----------

fn user_words_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("user-dictionary.txt"))
        .map_err(|err| format!("no place to keep your words: {}", err))
}

/// Returns the words the user has added to the spelling dictionary.
#[tauri::command]
fn spell_user_words(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let path = user_words_path(&app)?;

    userwords::read_words(&path).map_err(|err| err.to_string())
}

/// Adds a word to the user's spelling dictionary.
#[tauri::command]
fn spell_add_word(app: tauri::AppHandle, word: String) -> Result<(), String> {
    let path = user_words_path(&app)?;

    match userwords::add_word(&path, &word) {
        Ok(true) => Ok(()),
        Ok(false) => Err(format!("\"{}\" cannot be added", word)),
        Err(err) => Err(err.to_string()),
    }
}

fn recovery_error(err: std::io::Error) -> String {
    format!("recovery: {}", err)
}

/// Starts this window's recovery session (once; later calls do nothing).
#[tauri::command]
fn recovery_start(
    app: tauri::AppHandle,
    state: tauri::State<RecoveryState>,
) -> Result<(), String> {
    let mut session = state.0.lock().map_err(|err| err.to_string())?;

    if session.is_none() {
        let base = recovery_base(&app)?;

        *session =
            Some(recovery::start_session(&base).map_err(recovery_error)?);
    }

    Ok(())
}

/// Keeps a copy of one document's unsaved state.
#[tauri::command]
fn recovery_write(
    state: tauri::State<RecoveryState>,
    name: String,
    content: String,
) -> Result<(), String> {
    let session = state.0.lock().map_err(|err| err.to_string())?;

    match session.as_ref() {
        Some(session) => recovery::write_entry(session, &name, &content)
            .map_err(recovery_error),
        None => Err("recovery has not started".to_string()),
    }
}

/// Forgets one document's copy (it was saved or closed).
#[tauri::command]
fn recovery_remove(
    state: tauri::State<RecoveryState>,
    name: String,
) -> Result<(), String> {
    let session = state.0.lock().map_err(|err| err.to_string())?;

    match session.as_ref() {
        Some(session) => {
            recovery::remove_entry(session, &name).map_err(recovery_error)
        }
        None => Ok(()),
    }
}

/// The documents left behind by windows that crashed.
#[tauri::command]
fn recovery_orphans(
    app: tauri::AppHandle,
    state: tauri::State<RecoveryState>,
) -> Result<Vec<recovery::Orphan>, String> {
    let session = state.0.lock().map_err(|err| err.to_string())?;
    let base = recovery_base(&app)?;

    match session.as_ref() {
        Some(session) => Ok(recovery::find_orphans(&base, session)),
        None => Ok(Vec::new()),
    }
}

/// Deletes a crashed window's leftovers, once they have been recovered.
#[tauri::command]
fn recovery_discard(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let base = recovery_base(&app)?;

    recovery::discard_orphan(&base, &name).map_err(recovery_error)
}

/// Ends this window's session because it is closing normally.
#[tauri::command]
fn recovery_end(state: tauri::State<RecoveryState>) -> Result<(), String> {
    let mut session = state.0.lock().map_err(|err| err.to_string())?;

    if let Some(session) = session.take() {
        recovery::end_session(session);
    }

    Ok(())
}

// ---------- Windows ----------

const NEW_WINDOW_FLAG: &str = "--new-window";

/// Whether this instance was started by "New window": it then starts empty
/// instead of restoring the previous session.
#[tauri::command]
fn is_new_window() -> bool {
    std::env::args().any(|argument| argument == NEW_WINDOW_FLAG)
}

/// Starts another, independent copy of the application.
///
/// It is a separate process, so closing this window leaves the new one open.
#[tauri::command]
fn new_window() -> Result<(), String> {
    let program = std::env::current_exe()
        .map_err(|err| format!("cannot find the program: {}", err))?;

    let mut child = launcher(&program)
        .spawn()
        .map_err(|err| format!("cannot start a new window: {}", err))?;

    // Collect the exit status of the launcher (which ends at once), so that
    // it does not stay behind as a zombie process.
    std::thread::spawn(move || {
        let _ = child.wait();
    });

    Ok(())
}

/// A command that starts the program completely detached from this process.
///
/// On Unix a shell starts it in the background and exits, which leaves the
/// new window as an ordinary process of its own (its parent is `init`), not a
/// child of this one.
#[cfg(unix)]
fn launcher(program: &Path) -> Command {
    let mut command = Command::new("sh");
    let script = format!(
        "exec \"$0\" {} </dev/null >/dev/null 2>&1 &",
        NEW_WINDOW_FLAG
    );

    command.arg("-c").arg(script).arg(program);

    command
}

#[cfg(windows)]
fn launcher(program: &Path) -> Command {
    use std::os::windows::process::CommandExt;

    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

    let mut command = Command::new(program);
    command.arg(NEW_WINDOW_FLAG);
    command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);

    command
}

// ---------- Start-up ----------

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(RecoveryState::default())
        .invoke_handler(tauri::generate_handler![
            read_file,
            read_file_as,
            write_file,
            stat_file,
            git_head_content,
            startup_files,
            pick_open_files,
            pick_save_file,
            open_external,
            list_dir,
            create_file,
            create_dir,
            rename_path,
            trash_path,
            find_text_files,
            pick_folder,
            reveal_path,
            is_new_window,
            new_window,
            recovery_start,
            recovery_write,
            recovery_remove,
            recovery_orphans,
            recovery_discard,
            recovery_end,
            spell_user_words,
            spell_add_word,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sheaf");
}
