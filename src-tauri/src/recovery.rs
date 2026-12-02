//! Crash recovery: keeps a copy of every document with unsaved changes, so
//! that they can be offered again if the program dies.
//!
//! Each running window owns a *session folder* inside the recovery folder.
//! It holds one JSON file per document, and a `lock` file that the window
//! keeps locked for as long as it lives. The operating system releases the
//! lock when the process ends, however it ends, so a session folder whose
//! lock can be taken belongs to a window that crashed (an *orphan*).
//!
//! A window that closes normally removes its own session folder.
//!
//! Nothing here depends on Tauri, so it is tested on its own.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const LOCK_FILE: &str = "lock";
const ENTRY_EXTENSION: &str = "json";

/// Tells apart sessions started in the same millisecond by one process.
static SESSION_COUNTER: AtomicU32 = AtomicU32::new(0);

/// The session folder of the running window, and its held lock.
pub struct Session {
    dir: PathBuf,
    // Held, not read: dropping it releases the lock.
    _lock: File,
}

/// A crashed window's leftovers: the folder name and each saved document.
#[derive(serde::Serialize)]
pub struct Orphan {
    pub name: String,
    pub entries: Vec<String>,
}

/// Starts the window's session folder inside `base` and locks it.
pub fn start_session(base: &Path) -> io::Result<Session> {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or(0);
    let count = SESSION_COUNTER.fetch_add(1, Ordering::Relaxed);
    let name = format!("{}-{}-{}", millis, std::process::id(), count);
    let dir = base.join(name);

    fs::create_dir_all(&dir)?;

    let lock = open_lock(&dir)?;
    lock.try_lock()
        .map_err(|err| io::Error::other(err.to_string()))?;

    Ok(Session { dir, _lock: lock })
}

fn open_lock(dir: &Path) -> io::Result<File> {
    OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(LOCK_FILE))
}

/// Only plain names are allowed, so a document cannot name a path outside
/// the session folder.
fn is_safe_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|letter| letter.is_ascii_alphanumeric() || letter == '-')
}

fn entry_path(session: &Session, name: &str) -> io::Result<PathBuf> {
    if !is_safe_name(name) {
        return Err(io::Error::other(format!("bad name: {}", name)));
    }

    Ok(session.dir.join(format!("{}.{}", name, ENTRY_EXTENSION)))
}

/// Saves a document's copy. It is written to a temporary file and renamed,
/// so a crash in the middle cannot leave half a copy behind.
pub fn write_entry(
    session: &Session,
    name: &str,
    content: &str,
) -> io::Result<()> {
    let path = entry_path(session, name)?;
    let temporary = path.with_extension("tmp");

    fs::write(&temporary, content)?;
    fs::rename(&temporary, &path)
}

/// Removes a document's copy. Not having one is fine.
pub fn remove_entry(session: &Session, name: &str) -> io::Result<()> {
    match fs::remove_file(entry_path(session, name)?) {
        Err(err) if err.kind() != io::ErrorKind::NotFound => Err(err),
        _ => Ok(()),
    }
}

/// Finds the session folders left behind by windows that crashed, with the
/// copies they hold. Folders that are empty are removed.
pub fn find_orphans(base: &Path, own: &Session) -> Vec<Orphan> {
    let Ok(listing) = fs::read_dir(base) else {
        return Vec::new();
    };

    let mut orphans = Vec::new();

    for item in listing.flatten() {
        let dir = item.path();

        if dir == own.dir || !dir.is_dir() || !is_orphan(&dir) {
            continue;
        }

        let entries = read_entries(&dir);

        if entries.is_empty() {
            let _ = fs::remove_dir_all(&dir);
            continue;
        }

        orphans.push(Orphan {
            name: item.file_name().to_string_lossy().into_owned(),
            entries,
        });
    }

    orphans
}

/// A session folder is an orphan if nobody holds its lock.
fn is_orphan(dir: &Path) -> bool {
    match open_lock(dir) {
        Ok(lock) => lock.try_lock().is_ok(),
        Err(_) => false,
    }
}

fn read_entries(dir: &Path) -> Vec<String> {
    let Ok(listing) = fs::read_dir(dir) else {
        return Vec::new();
    };

    let mut paths: Vec<PathBuf> = listing
        .flatten()
        .map(|item| item.path())
        .filter(|path| {
            path.extension().is_some_and(|ext| ext == ENTRY_EXTENSION)
        })
        .collect();

    paths.sort();

    paths
        .iter()
        .filter_map(|path| fs::read_to_string(path).ok())
        .collect()
}

/// Deletes an orphan's folder once its documents have been recovered.
pub fn discard_orphan(base: &Path, name: &str) -> io::Result<()> {
    if !is_safe_name(name) {
        return Err(io::Error::other(format!("bad name: {}", name)));
    }

    match fs::remove_dir_all(base.join(name)) {
        Err(err) if err.kind() != io::ErrorKind::NotFound => Err(err),
        _ => Ok(()),
    }
}

/// Ends the window's session normally: its copies are no longer needed.
pub fn end_session(session: Session) {
    let Session { dir, _lock } = session;

    // The lock must be released before its folder can be deleted on Windows.
    drop(_lock);
    let _ = fs::remove_dir_all(dir);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A new, empty recovery folder for one test.
    fn scratch(label: &str) -> PathBuf {
        let base = std::env::temp_dir().join(format!(
            "sheaf-recovery-{}-{}",
            label,
            std::process::id()
        ));

        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        base
    }

    #[test]
    fn writes_replaces_and_removes_entries() {
        let base = scratch("entries");
        let session = start_session(&base).unwrap();

        write_entry(&session, "tab-1", "first").unwrap();
        write_entry(&session, "tab-1", "second").unwrap();

        let saved = fs::read_to_string(session.dir.join("tab-1.json"));
        assert_eq!(saved.unwrap(), "second");

        remove_entry(&session, "tab-1").unwrap();
        remove_entry(&session, "tab-1").unwrap();
        assert!(!session.dir.join("tab-1.json").exists());

        end_session(session);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn refuses_names_that_leave_the_folder() {
        let base = scratch("names");
        let session = start_session(&base).unwrap();

        assert!(write_entry(&session, "../escape", "x").is_err());
        assert!(write_entry(&session, "a/b", "x").is_err());
        assert!(write_entry(&session, "", "x").is_err());
        assert!(discard_orphan(&base, "..").is_err());

        end_session(session);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn a_live_session_is_not_an_orphan() {
        let base = scratch("live");
        let live = start_session(&base).unwrap();
        let mine = start_session(&base).unwrap();

        write_entry(&live, "tab-1", "unsaved").unwrap();

        assert!(find_orphans(&base, &mine).is_empty());

        end_session(live);
        end_session(mine);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn a_dead_session_is_found_and_can_be_discarded() {
        let base = scratch("dead");
        let crashed = start_session(&base).unwrap();

        write_entry(&crashed, "tab-1", "one").unwrap();
        write_entry(&crashed, "tab-2", "two").unwrap();

        // A crash drops the lock without cleaning up: do the same here.
        let Session { dir, _lock } = crashed;
        drop(_lock);

        let mine = start_session(&base).unwrap();
        let orphans = find_orphans(&base, &mine);

        assert_eq!(orphans.len(), 1);
        assert_eq!(orphans[0].entries, vec!["one", "two"]);

        discard_orphan(&base, &orphans[0].name).unwrap();
        assert!(!dir.exists());

        end_session(mine);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn an_empty_dead_session_is_cleaned_up_silently() {
        let base = scratch("empty");
        let crashed = start_session(&base).unwrap();
        let Session { dir, _lock } = crashed;

        drop(_lock);

        let mine = start_session(&base).unwrap();

        assert!(find_orphans(&base, &mine).is_empty());
        assert!(!dir.exists());

        end_session(mine);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn ending_a_session_removes_its_folder() {
        let base = scratch("end");
        let session = start_session(&base).unwrap();
        let dir = session.dir.clone();

        write_entry(&session, "tab-1", "x").unwrap();
        end_session(session);

        assert!(!dir.exists());
        let _ = fs::remove_dir_all(&base);
    }
}
