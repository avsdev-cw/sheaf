//! The user's own spelling words: a plain text file with one word per line.
//!
//! Words added from the editor's menu are kept here so that they are still
//! accepted the next time the program runs. Several windows may add words at
//! once, so every change reads the file again before it writes.
//!
//! Nothing here depends on Tauri, so it is tested on its own.

use std::fs;
use std::io;
use std::path::Path;

/// The longest word that is kept; anything longer is surely not a word.
const MAX_WORD_LENGTH: usize = 64;

/// Reads the words in the file, in the order they were added. A missing file
/// is an empty list.
pub fn read_words(path: &Path) -> io::Result<Vec<String>> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(text
            .lines()
            .map(str::trim)
            .filter(|word| !word.is_empty())
            .map(str::to_string)
            .collect()),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(err) => Err(err),
    }
}

/// Adds a word to the file unless it is already there (in any case).
///
/// Returns false if the word was not usable: empty, too long, or containing
/// white space.
pub fn add_word(path: &Path, word: &str) -> io::Result<bool> {
    let word = word.trim();
    let is_usable = !word.is_empty()
        && word.chars().count() <= MAX_WORD_LENGTH
        && !word.chars().any(char::is_whitespace);

    if !is_usable {
        return Ok(false);
    }

    let mut words = read_words(path)?;
    let lower = word.to_lowercase();

    if words.iter().any(|known| known.to_lowercase() == lower) {
        return Ok(true);
    }

    words.push(word.to_string());

    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }

    fs::write(path, words.join("\n") + "\n")?;

    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new(name: &str) -> TempDir {
            let dir = std::env::temp_dir().join(format!(
                "sheaf-userwords-{}-{}",
                name,
                std::process::id()
            ));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).expect("create temp dir");

            TempDir(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_missing_file_has_no_words() {
        let dir = TempDir::new("missing");

        assert!(read_words(&dir.0.join("none.txt")).unwrap().is_empty());
    }

    #[test]
    fn words_are_kept_in_the_order_added() {
        let dir = TempDir::new("order");
        let path = dir.0.join("words.txt");

        add_word(&path, "Sheaf").unwrap();
        add_word(&path, "Tauri").unwrap();

        assert_eq!(read_words(&path).unwrap(), vec!["Sheaf", "Tauri"]);
    }

    #[test]
    fn a_word_is_not_added_twice_whatever_its_case() {
        let dir = TempDir::new("dupes");
        let path = dir.0.join("words.txt");

        add_word(&path, "Sheaf").unwrap();

        assert!(add_word(&path, "sheaf").unwrap());
        assert_eq!(read_words(&path).unwrap(), vec!["Sheaf"]);
    }

    #[test]
    fn unusable_words_are_refused() {
        let dir = TempDir::new("refused");
        let path = dir.0.join("words.txt");

        assert!(!add_word(&path, "").unwrap());
        assert!(!add_word(&path, "two words").unwrap());
        assert!(!add_word(&path, "line\nbreak").unwrap());
        assert!(!add_word(&path, &"x".repeat(100)).unwrap());
        assert!(!path.exists());
    }

    #[test]
    fn the_folder_is_created_when_needed() {
        let dir = TempDir::new("folder");
        let path = dir.0.join("deeper").join("words.txt");

        add_word(&path, "Sheaf").unwrap();

        assert_eq!(read_words(&path).unwrap(), vec!["Sheaf"]);
    }
}
