//! File and git helpers for the Tauri commands.
//!
//! Nothing in this module depends on Tauri, so it can be unit-tested with a
//! plain `cargo test`. The commands in `main.rs` are thin wrappers around it.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

/// A text file read from disk.
pub struct FileText {
    /// The contents, without a leading byte order mark.
    pub content: String,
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

const BYTE_ORDER_MARK: &str = "\u{feff}";
const ALLOWED_URL_SCHEMES: [&str; 3] = ["http://", "https://", "mailto:"];

fn modified_millis(metadata: &fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// Reads a UTF-8 text file.
pub fn read_text(path: &Path) -> Result<FileText, String> {
    let bytes = fs::read(path)
        .map_err(|err| format!("cannot read {}: {}", path.display(), err))?;
    let metadata = fs::metadata(path)
        .map_err(|err| format!("cannot read {}: {}", path.display(), err))?;

    let text = String::from_utf8(bytes)
        .map_err(|_| format!("{} is not a UTF-8 text file", path.display()))?;
    let content = text
        .strip_prefix(BYTE_ORDER_MARK)
        .unwrap_or(&text)
        .to_string();

    Ok(FileText {
        content,
        modified: modified_millis(&metadata),
        size: metadata.len(),
    })
}

/// Writes a text file and returns its new modified time in milliseconds.
pub fn write_text(path: &Path, content: &str) -> Result<u64, String> {
    fs::write(path, content)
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

        let modified = write_text(&path, "# Hello\n").expect("write");
        let file = read_text(&path).expect("read");

        assert_eq!(file.content, "# Hello\n");
        assert_eq!(file.size, 8);
        assert_eq!(file.modified, modified);
    }

    #[test]
    fn read_strips_a_byte_order_mark() {
        let dir = TempDir::new("bom");
        let path = dir.0.join("bom.md");
        fs::write(&path, "\u{feff}text").expect("write");

        assert_eq!(read_text(&path).expect("read").content, "text");
    }

    #[test]
    fn read_rejects_invalid_utf8() {
        let dir = TempDir::new("binary");
        let path = dir.0.join("binary.md");
        fs::write(&path, [0xff, 0xfe, 0x00, 0x80]).expect("write");

        let error = read_text(&path).err().expect("an error");

        assert!(error.contains("not a UTF-8 text file"), "{}", error);
    }

    #[test]
    fn read_reports_a_missing_file() {
        let dir = TempDir::new("missing");

        let error = read_text(&dir.0.join("nope.md")).err().expect("an error");

        assert!(error.starts_with("cannot read "), "{}", error);
    }

    #[test]
    fn status_is_none_for_a_missing_file() {
        let dir = TempDir::new("status");
        let path = dir.0.join("a.md");

        assert!(status(&path).is_none());

        write_text(&path, "x").expect("write");

        assert_eq!(status(&path).expect("status").size, 1);
    }

    #[test]
    fn git_head_content_returns_the_committed_text() {
        let dir = TempDir::new("git");
        let path = dir.0.join("doc.md");

        if !run_git(&dir.0, &["init", "-q"]) {
            return; // git is not installed here
        }

        write_text(&path, "committed\n").expect("write");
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

        write_text(&path, "edited\n").expect("write");

        assert_eq!(git_head_content(&path).as_deref(), Some("committed\n"));
    }

    #[test]
    fn git_head_content_is_none_outside_a_repository_or_for_new_files() {
        let dir = TempDir::new("nogit");
        let path = dir.0.join("loose.md");
        write_text(&path, "x").expect("write");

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
}
