//! File and git helpers for the Tauri commands.
//!
//! Nothing in this module depends on Tauri, so it can be unit-tested with a
//! plain `cargo test`. The commands in `main.rs` are thin wrappers around it.

use crate::encodings::{self, Decoded, Encoding};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

/// A text file read from disk.
#[derive(Debug)]
pub struct FileText {
    /// The contents, without a leading byte order mark.
    pub content: String,
    /// The encoding the bytes were read with.
    pub encoding: Encoding,
    /// True if the encoding was a fallback, so the user should be told.
    pub guessed: bool,
    /// When the file was last modified, in milliseconds since the Unix epoch.
    pub modified: u64,
    /// The size of the file in bytes.
    pub size: u64,
}

/// What is known about a file without reading it.
pub struct FileStatus {
    /// When the file was last modified, in milliseconds since the Unix epoch.
    pub modified: u64,
    /// The size of the file in bytes.
    pub size: u64,
}

/// The largest file Sheaf will open. Markdown and text files are small, so
/// anything bigger is almost certainly something else, and reading it whole
/// would use a great deal of memory.
pub const MAX_FILE_BYTES: u64 = 10 * 1024 * 1024;

const ALLOWED_URL_SCHEMES: [&str; 3] = ["http://", "https://", "mailto:"];

fn modified_millis(metadata: &fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// Reads a text file, working out its encoding (see `encodings::detect`).
pub fn read_text(path: &Path) -> Result<FileText, String> {
    read_with(path, encodings::detect)
}

/// Reads a text file as the given encoding, whatever the bytes look like.
pub fn read_text_as(
    path: &Path,
    encoding: Encoding,
) -> Result<FileText, String> {
    read_with(path, |bytes| {
        Ok(Decoded {
            text: encodings::decode(bytes, encoding)?,
            encoding,
            guessed: false,
        })
    })
}

fn read_with(
    path: &Path,
    decode: impl FnOnce(&[u8]) -> Result<Decoded, String>,
) -> Result<FileText, String> {
    let metadata = fs::metadata(path)
        .map_err(|err| format!("cannot read {}: {}", path.display(), err))?;

    if metadata.len() > MAX_FILE_BYTES {
        return Err(format!(
            "{} is {} MB, more than the {} MB Sheaf will open",
            path.display(),
            metadata.len().div_ceil(1024 * 1024),
            MAX_FILE_BYTES / (1024 * 1024)
        ));
    }

    let bytes = fs::read(path)
        .map_err(|err| format!("cannot read {}: {}", path.display(), err))?;

    let decoded = decode(&bytes)
        .map_err(|reason| format!("{}: {}", path.display(), reason))?;

    Ok(FileText {
        content: decoded.text,
        encoding: decoded.encoding,
        guessed: decoded.guessed,
        modified: modified_millis(&metadata),
        size: metadata.len(),
    })
}

/// Writes a text file in the given encoding and returns its new modified
/// time in milliseconds. Fails, writing nothing, if the text holds a
/// character the encoding cannot represent.
pub fn write_text(
    path: &Path,
    content: &str,
    encoding: Encoding,
) -> Result<u64, String> {
    let bytes = encodings::encode(content, encoding)?;

    fs::write(path, bytes)
        .map_err(|err| format!("cannot write {}: {}", path.display(), err))?;
    let metadata = fs::metadata(path)
        .map_err(|err| format!("cannot read {}: {}", path.display(), err))?;

    Ok(modified_millis(&metadata))
}

/// Returns the status of a file, or `None` if it does not exist.
pub fn status(path: &Path) -> Option<FileStatus> {
    let metadata = fs::metadata(path).ok()?;

    Some(FileStatus {
        modified: modified_millis(&metadata),
        size: metadata.len(),
    })
}

// ---------- Folders ----------

/// One entry of a folder listing.
pub struct DirEntry {
    pub name: String,
    pub is_dir: bool,
    /// When it was last modified, in milliseconds since the Unix epoch.
    pub modified: u64,
}

/// Lists a folder's entries, in no particular order. Entries that cannot be
/// read (for example a broken link) are skipped.
pub fn list_dir(path: &Path) -> Result<Vec<DirEntry>, String> {
    let entries = fs::read_dir(path)
        .map_err(|err| format!("cannot list {}: {}", path.display(), err))?;

    Ok(entries
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            // `metadata` follows links, so a link to a folder is a folder.
            let metadata = fs::metadata(entry.path()).ok()?;

            Some(DirEntry {
                name: entry.file_name().to_string_lossy().into_owned(),
                is_dir: metadata.is_dir(),
                modified: modified_millis(&metadata),
            })
        })
        .collect())
}

/// Creates a new, empty file. Fails if something is already there.
pub fn create_file(path: &Path) -> Result<(), String> {
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map(|_| ())
        .map_err(|err| format!("cannot create {}: {}", path.display(), err))
}

/// Creates a new folder. Fails if something is already there.
pub fn create_dir(path: &Path) -> Result<(), String> {
    fs::create_dir(path)
        .map_err(|err| format!("cannot create {}: {}", path.display(), err))
}

/// Renames or moves a file or folder. Unlike `fs::rename`, it never replaces
/// something that is already at the destination.
pub fn rename_path(from: &Path, to: &Path) -> Result<(), String> {
    if fs::symlink_metadata(to).is_ok() {
        return Err(format!("{} already exists", to.display()));
    }

    fs::rename(from, to).map_err(|err| {
        format!(
            "cannot rename {} to {}: {}",
            from.display(),
            to.display(),
            err
        )
    })
}

const TEXT_EXTENSIONS: [&str; 5] = ["md", "markdown", "mdown", "mkd", "txt"];
const SKIPPED_FOLDERS: [&str; 3] = ["node_modules", "target", "dist"];

fn is_text_file(path: &Path) -> bool {
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.to_lowercase());

    extension
        .is_some_and(|extension| TEXT_EXTENSIONS.contains(&extension.as_str()))
}

fn is_skipped_folder(name: &str) -> bool {
    name.starts_with('.') || SKIPPED_FOLDERS.contains(&name)
}

/// Finds the Markdown and text files under a folder, for searching them.
///
/// Hidden folders and build folders are skipped. Symbolic links are not
/// followed, so a link that loops back cannot make the search run forever.
/// The search stops once `limit` files are found, and they are returned in
/// path order.
pub fn text_files_under(root: &Path, limit: usize) -> Vec<String> {
    let mut found = Vec::new();
    let mut pending = vec![root.to_path_buf()];

    'search: while let Some(folder) = pending.pop() {
        let Ok(entries) = fs::read_dir(&folder) else {
            continue;
        };

        for entry in entries.filter_map(|entry| entry.ok()) {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();

            // `file_type` describes the entry itself, so a link is neither a
            // folder nor a file here and is passed over.
            let Ok(kind) = entry.file_type() else {
                continue;
            };

            if kind.is_dir() {
                if !is_skipped_folder(&name) {
                    pending.push(path);
                }
            } else if kind.is_file() && is_text_file(&path) {
                found.push(path.to_string_lossy().into_owned());

                if found.len() >= limit {
                    break 'search;
                }
            }
        }
    }

    found.sort();
    found.truncate(limit);

    found
}

/// Returns the text of a file as of the last commit (`HEAD`), or `None` if
/// the file is not tracked, is outside a repository, or git is unavailable.
pub fn git_head_content(path: &Path) -> Option<String> {
    let directory = path.parent()?;
    let name = path.file_name()?.to_string_lossy();

    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(directory)
        .arg("show")
        .arg(format!("HEAD:./{}", name));
    hide_console_window(&mut command);

    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }

    String::from_utf8(output.stdout).ok()
}

/// Stops a console window flashing up when a program is started on Windows.
#[cfg(windows)]
fn hide_console_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_console_window(_command: &mut Command) {}

/// Reports whether a URL may be handed to the system to open. Only web and
/// mail links are allowed, so a document cannot launch arbitrary programs.
pub fn is_allowed_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();

    ALLOWED_URL_SCHEMES
        .iter()
        .any(|scheme| lower.starts_with(scheme))
}

/// Turns command-line arguments into absolute file paths, ignoring flags.
pub fn startup_paths(
    arguments: &[String],
    working_directory: &Path,
) -> Vec<String> {
    arguments
        .iter()
        .filter(|argument| !argument.starts_with('-'))
        .map(|argument| {
            let path = PathBuf::from(argument);

            if path.is_absolute() {
                path
            } else {
                working_directory.join(path)
            }
        })
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh, empty directory that is removed when dropped.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> TempDir {
            let path = std::env::temp_dir().join(format!(
                "sheaf-test-{}-{}",
                name,
                std::process::id()
            ));

            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).expect("create the test directory");

            TempDir(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn run_git(directory: &Path, arguments: &[&str]) -> bool {
        Command::new("git")
            .arg("-C")
            .arg(directory)
            .args(arguments)
            .output()
            .map(|output| output.status.success())
            .unwrap_or(false)
    }

    #[test]
    fn write_then_read_round_trips() {
        let dir = TempDir::new("roundtrip");
        let path = dir.0.join("note.md");

        let modified =
            write_text(&path, "# Hello\n", Encoding::Utf8).expect("write");
        let file = read_text(&path).expect("read");

        assert_eq!(file.content, "# Hello\n");
        assert_eq!(file.size, 8);
        assert_eq!(file.modified, modified);
    }

    #[test]
    fn read_notes_a_byte_order_mark_and_write_keeps_it() {
        let dir = TempDir::new("bom");
        let path = dir.0.join("bom.md");
        fs::write(&path, "\u{feff}text").expect("write");

        let file = read_text(&path).expect("read");

        assert_eq!(file.content, "text");
        assert_eq!(file.encoding, Encoding::Utf8Bom);

        write_text(&path, &file.content, file.encoding).expect("write");

        assert_eq!(fs::read(&path).expect("bytes"), b"\xef\xbb\xbftext");
    }

    #[test]
    fn read_falls_back_to_windows_1252_and_says_so() {
        let dir = TempDir::new("latin");
        let path = dir.0.join("latin.md");
        fs::write(&path, b"caf\xe9").expect("write");

        let file = read_text(&path).expect("read");

        assert_eq!(file.content, "caf\u{e9}");
        assert_eq!(file.encoding, Encoding::Windows1252);
        assert!(file.guessed);
    }

    #[test]
    fn read_as_uses_the_encoding_asked_for() {
        let dir = TempDir::new("reopen");
        let path = dir.0.join("reopen.md");
        fs::write(&path, "caf\u{e9}".as_bytes()).expect("write");

        let file = read_text_as(&path, Encoding::Latin1).expect("read");

        assert_eq!(file.content, "caf\u{c3}\u{a9}");
        assert!(!file.guessed);
    }

    #[test]
    fn read_rejects_binary_files() {
        let dir = TempDir::new("binary");
        let path = dir.0.join("binary.md");
        fs::write(&path, [0x89, 0x50, 0x00, 0x01, 0x00]).expect("write");

        let error = read_text(&path).expect_err("an error");

        assert!(error.contains("binary"), "{}", error);
    }

    #[test]
    fn write_refuses_characters_the_encoding_cannot_hold() {
        let dir = TempDir::new("unmappable");
        let path = dir.0.join("keep.md");
        fs::write(&path, "original").expect("write");

        let error = write_text(&path, "\u{20ac}", Encoding::Latin1)
            .expect_err("an error");

        assert_eq!(error, "unmappable:\u{20ac}");
        assert_eq!(fs::read_to_string(&path).expect("read"), "original");
    }

    #[test]
    fn opening_and_saving_without_changes_keeps_every_byte() {
        let dir = TempDir::new("exact");
        let files: [(&str, &[u8]); 7] = [
            ("crlf", b"# one\r\ntwo\r\n"),
            ("cr", b"old mac\rline two\r"),
            ("no-final-newline", b"text"),
            ("bom", b"\xef\xbb\xbf# bom\nfine\n"),
            ("utf16", b"\xff\xfe#\x00 \x00h\x00i\x00\n\x00"),
            ("latin", b"caf\xe9 \x93q\x94\r\nline\r\n"),
            ("utf8", "caf\u{e9} \u{1f600}\n".as_bytes()),
        ];

        for (name, bytes) in files {
            let path = dir.0.join(format!("{}.md", name));
            fs::write(&path, bytes).expect("write");

            let file = read_text(&path).expect("read");
            write_text(&path, &file.content, file.encoding).expect("write");

            assert_eq!(fs::read(&path).expect("bytes"), bytes, "{}", name);
        }
    }

    #[test]
    fn read_reports_a_missing_file() {
        let dir = TempDir::new("missing");

        let error = read_text(&dir.0.join("nope.md")).expect_err("an error");

        assert!(error.starts_with("cannot read "), "{}", error);
    }

    #[test]
    fn status_is_none_for_a_missing_file() {
        let dir = TempDir::new("status");
        let path = dir.0.join("a.md");

        assert!(status(&path).is_none());

        write_text(&path, "x", Encoding::Utf8).expect("write");

        assert_eq!(status(&path).expect("status").size, 1);
    }

    #[test]
    fn git_head_content_returns_the_committed_text() {
        let dir = TempDir::new("git");
        let path = dir.0.join("doc.md");

        if !run_git(&dir.0, &["init", "-q"]) {
            return; // git is not installed here
        }

        write_text(&path, "committed\n", Encoding::Utf8).expect("write");
        assert!(run_git(&dir.0, &["add", "doc.md"]));
        assert!(run_git(
            &dir.0,
            &[
                "-c",
                "user.name=test",
                "-c",
                "user.email=test@example.com",
                "commit",
                "-q",
                "-m",
                "first",
            ],
        ));

        write_text(&path, "edited\n", Encoding::Utf8).expect("write");

        assert_eq!(git_head_content(&path).as_deref(), Some("committed\n"));
    }

    #[test]
    fn git_head_content_is_none_outside_a_repository_or_for_new_files() {
        let dir = TempDir::new("nogit");
        let path = dir.0.join("loose.md");
        write_text(&path, "x", Encoding::Utf8).expect("write");

        assert_eq!(git_head_content(&path), None);
    }

    #[test]
    fn only_web_and_mail_urls_are_allowed() {
        assert!(is_allowed_url("https://example.com/a?b=c"));
        assert!(is_allowed_url("HTTP://example.com"));
        assert!(is_allowed_url("mailto:someone@example.com"));
        assert!(!is_allowed_url("file:///etc/passwd"));
        assert!(!is_allowed_url("javascript:alert(1)"));
        assert!(!is_allowed_url("ms-msdt:/id"));
        assert!(!is_allowed_url("example.com"));
    }

    #[test]
    fn startup_paths_are_made_absolute_and_flags_are_ignored() {
        let arguments = vec![
            "--verbose".to_string(),
            "notes.md".to_string(),
            "/abs/other.md".to_string(),
        ];

        let paths = startup_paths(&arguments, Path::new("/work"));

        assert_eq!(paths, vec!["/work/notes.md", "/abs/other.md"]);
    }

    #[test]
    fn list_dir_reports_files_and_folders() {
        let dir = TempDir::new("list");
        fs::write(dir.0.join("a.md"), "x").expect("write");
        fs::create_dir(dir.0.join("sub")).expect("mkdir");

        let mut entries = list_dir(&dir.0).expect("list");
        entries.sort_by(|a, b| a.name.cmp(&b.name));

        assert_eq!(entries.len(), 2);
        assert_eq!(
            (entries[0].name.as_str(), entries[0].is_dir),
            ("a.md", false)
        );
        assert_eq!(
            (entries[1].name.as_str(), entries[1].is_dir),
            ("sub", true)
        );
        assert!(list_dir(&dir.0.join("missing")).is_err());
    }

    #[test]
    fn create_file_and_dir_refuse_to_overwrite() {
        let dir = TempDir::new("create");
        let file = dir.0.join("new.md");
        let folder = dir.0.join("folder");

        assert!(create_file(&file).is_ok());
        assert!(create_file(&file).is_err());
        assert!(create_dir(&folder).is_ok());
        assert!(create_dir(&folder).is_err());
        assert_eq!(fs::read_to_string(&file).expect("read"), "");
    }

    #[test]
    fn rename_moves_but_never_replaces() {
        let dir = TempDir::new("rename");
        let first = dir.0.join("first.md");
        let second = dir.0.join("second.md");
        fs::write(&first, "one").expect("write");
        fs::write(&second, "two").expect("write");

        assert!(rename_path(&first, &second).is_err());
        assert_eq!(fs::read_to_string(&second).expect("read"), "two");

        let third = dir.0.join("third.md");

        assert!(rename_path(&first, &third).is_ok());
        assert!(!first.exists());
        assert_eq!(fs::read_to_string(&third).expect("read"), "one");
    }

    #[test]
    fn text_files_skip_hidden_and_build_folders() {
        let dir = TempDir::new("walk");
        fs::create_dir_all(dir.0.join("docs/deep")).expect("mkdir");
        fs::create_dir_all(dir.0.join(".git")).expect("mkdir");
        fs::create_dir_all(dir.0.join("node_modules")).expect("mkdir");
        fs::write(dir.0.join("a.md"), "").expect("write");
        fs::write(dir.0.join("b.PNG"), "").expect("write");
        fs::write(dir.0.join("docs/deep/c.TXT"), "").expect("write");
        fs::write(dir.0.join(".git/d.md"), "").expect("write");
        fs::write(dir.0.join("node_modules/e.md"), "").expect("write");

        let names: Vec<String> = text_files_under(&dir.0, 100)
            .iter()
            .map(|path| path.replace(&dir.0.to_string_lossy().to_string(), ""))
            .collect();

        assert_eq!(names.len(), 2);
        assert!(names[0].ends_with("a.md"));
        assert!(names[1].ends_with("c.TXT"));
        assert_eq!(text_files_under(&dir.0, 1).len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn text_files_do_not_follow_links_so_loops_end() {
        let dir = TempDir::new("loop");
        fs::create_dir_all(dir.0.join("docs")).expect("mkdir");
        fs::write(dir.0.join("docs/a.md"), "").expect("write");
        std::os::unix::fs::symlink(&dir.0, dir.0.join("docs/back"))
            .expect("link");
        std::os::unix::fs::symlink(dir.0.join("docs/a.md"), dir.0.join("b.md"))
            .expect("link");

        let found = text_files_under(&dir.0, 100);

        assert_eq!(found.len(), 1);
        assert!(found[0].ends_with("docs/a.md"));
    }

    #[test]
    fn text_files_stop_at_the_limit() {
        let dir = TempDir::new("limit");

        for number in 0..20 {
            fs::write(dir.0.join(format!("{number}.md")), "").expect("write");
        }

        assert_eq!(text_files_under(&dir.0, 5).len(), 5);
    }

    #[test]
    fn read_refuses_a_file_over_the_size_limit() {
        let dir = TempDir::new("big");
        let path = dir.0.join("big.md");
        let file = fs::File::create(&path).expect("create");

        file.set_len(MAX_FILE_BYTES + 1).expect("grow");

        let err = read_text(&path).expect_err("too big");

        assert!(err.contains("more than the 10 MB"), "{}", err);
    }
}
