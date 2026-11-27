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

mod files;

use std::path::Path;
use std::process::Command;

use serde::Serialize;
use tauri_plugin_dialog::{DialogExt, FilePath};

const MARKDOWN_EXTENSIONS: [&str; 5] =
    ["md", "markdown", "mdown", "mkd", "txt"];

// ---------- Types sent to the front end ----------

/// The result of `read_file`.
#[derive(Serialize)]
struct FileContents {
    content: String,
    modified: u64,
    size: u64,
}

/// The result of `stat_file`.
#[derive(Serialize)]
struct FileInfo {
    modified: u64,
    size: u64,
}

// ---------- File commands ----------

/// Reads a UTF-8 text file.
#[tauri::command]
async fn read_file(path: String) -> Result<FileContents, String> {
    let file = files::read_text(Path::new(&path))?;

    Ok(FileContents {
        content: file.content,
        modified: file.modified,
        size: file.size,
    })
}

/// Writes a text file and returns its new modified time in milliseconds.
#[tauri::command]
async fn write_file(path: String, content: String) -> Result<u64, String> {
    files::write_text(Path::new(&path), &content)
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

// ---------- Start-up ----------

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_file,
            write_file,
            stat_file,
            git_head_content,
            startup_files,
            pick_open_files,
            pick_save_file,
            open_external,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sheaf");
}
