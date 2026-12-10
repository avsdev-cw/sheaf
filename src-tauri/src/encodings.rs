//! Text encodings: reading the bytes of a file as text, and back again.
//!
//! Sheaf supports a small set that covers nearly all Markdown files: UTF-8
//! (with or without a byte order mark), UTF-16 and two single-byte Western
//! encodings. There is no dependency; the tables here are short.
//!
//! Nothing in this module depends on Tauri, so it can be unit-tested with a
//! plain `cargo test`.

/// The bytes of a UTF-8 byte order mark.
const UTF8_BOM: [u8; 3] = [0xef, 0xbb, 0xbf];

/// How many bytes to look at when guessing UTF-16 without a byte order mark.
const SAMPLE_SIZE: usize = 4096;

/// The start of the message for a character that an encoding cannot hold.
/// The character follows it. The front end looks for this prefix.
pub const UNMAPPABLE_PREFIX: &str = "unmappable:";

/// The characters for the bytes 0x80 to 0x9f in Windows-1252. The five bytes
/// that Windows leaves undefined map to the control character with the same
/// number, so that every byte can be read and written back unchanged.
const WINDOWS_1252_HIGH: [char; 32] = [
    '\u{20ac}', '\u{0081}', '\u{201a}', '\u{0192}', '\u{201e}', '\u{2026}',
    '\u{2020}', '\u{2021}', '\u{02c6}', '\u{2030}', '\u{0160}', '\u{2039}',
    '\u{0152}', '\u{008d}', '\u{017d}', '\u{008f}', '\u{0090}', '\u{2018}',
    '\u{2019}', '\u{201c}', '\u{201d}', '\u{2022}', '\u{2013}', '\u{2014}',
    '\u{02dc}', '\u{2122}', '\u{0161}', '\u{203a}', '\u{0153}', '\u{009d}',
    '\u{017e}', '\u{0178}',
];

/// An encoding that Sheaf can read and write.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Encoding {
    Utf8,
    Utf8Bom,
    /// Always written with a byte order mark.
    Utf16Le,
    /// Always written with a byte order mark.
    Utf16Be,
    Windows1252,
    Latin1,
}

impl Encoding {
    /// The name used by the front end.
    pub fn id(self) -> &'static str {
        match self {
            Encoding::Utf8 => "utf-8",
            Encoding::Utf8Bom => "utf-8-bom",
            Encoding::Utf16Le => "utf-16le",
            Encoding::Utf16Be => "utf-16be",
            Encoding::Windows1252 => "windows-1252",
            Encoding::Latin1 => "iso-8859-1",
        }
    }

    /// The encoding with the given name, if there is one.
    pub fn from_id(id: &str) -> Option<Encoding> {
        [
            Encoding::Utf8,
            Encoding::Utf8Bom,
            Encoding::Utf16Le,
            Encoding::Utf16Be,
            Encoding::Windows1252,
            Encoding::Latin1,
        ]
        .into_iter()
        .find(|encoding| encoding.id() == id)
    }
}

/// Text read from bytes, and how it was read.
#[derive(Debug, PartialEq)]
pub struct Decoded {
    pub text: String,
    pub encoding: Encoding,
    /// True when the encoding was a fallback rather than something the bytes
    /// proved, so the user should be told.
    pub guessed: bool,
}

// ---------- Reading ----------

/// Works out the encoding of `bytes` and reads them as text.
///
/// A byte order mark decides it. Without one, valid UTF-8 is UTF-8, UTF-16 is
/// recognised by its zero bytes, and anything else is read as Windows-1252
/// (which can read every byte) and marked as guessed. Other files containing
/// zero bytes are refused as binary.
pub fn detect(bytes: &[u8]) -> Result<Decoded, String> {
    if bytes.starts_with(&[0xff, 0xfe, 0x00, 0x00]) {
        return Err("UTF-32 text is not supported".to_string());
    }

    if bytes.starts_with(&UTF8_BOM) {
        return decoded(bytes, Encoding::Utf8Bom, false);
    }

    if bytes.starts_with(&[0xff, 0xfe]) {
        return decoded(bytes, Encoding::Utf16Le, false);
    }

    if bytes.starts_with(&[0xfe, 0xff]) {
        return decoded(bytes, Encoding::Utf16Be, false);
    }

    if bytes.contains(&0) {
        return guess_utf16(bytes)
            .and_then(|encoding| decoded(bytes, encoding, true).ok())
            .filter(|result| looks_like_text(&result.text))
            .ok_or_else(|| {
                "this looks like a binary file, not text".to_string()
            });
    }

    match std::str::from_utf8(bytes) {
        Ok(text) => Ok(Decoded {
            text: text.to_string(),
            encoding: Encoding::Utf8,
            guessed: false,
        }),
        Err(_) => decoded(bytes, Encoding::Windows1252, true),
    }
}

fn decoded(
    bytes: &[u8],
    encoding: Encoding,
    guessed: bool,
) -> Result<Decoded, String> {
    Ok(Decoded {
        text: decode(bytes, encoding)?,
        encoding,
        guessed,
    })
}

/// Reads `bytes` as text in the given encoding. A leading byte order mark is
/// removed.
pub fn decode(bytes: &[u8], encoding: Encoding) -> Result<String, String> {
    match encoding {
        Encoding::Utf8 | Encoding::Utf8Bom => decode_utf8(bytes),
        Encoding::Utf16Le => decode_utf16(bytes, u16::from_le_bytes),
        Encoding::Utf16Be => decode_utf16(bytes, u16::from_be_bytes),
        Encoding::Windows1252 => {
            Ok(bytes.iter().map(windows_1252_char).collect())
        }
        Encoding::Latin1 => {
            Ok(bytes.iter().map(|&byte| byte as char).collect())
        }
    }
}

fn decode_utf8(bytes: &[u8]) -> Result<String, String> {
    let bytes = bytes.strip_prefix(&UTF8_BOM).unwrap_or(bytes);

    String::from_utf8(bytes.to_vec())
        .map_err(|_| "the file is not valid UTF-8".to_string())
}

fn decode_utf16(
    bytes: &[u8],
    read_unit: fn([u8; 2]) -> u16,
) -> Result<String, String> {
    let (pairs, rest) = bytes.as_chunks::<2>();

    if !rest.is_empty() {
        return Err("the file is not valid UTF-16 (odd length)".to_string());
    }

    let mut units = pairs.iter().map(|&pair| read_unit(pair)).peekable();

    // A byte order mark reads as U+FEFF in the right byte order.
    if units.peek() == Some(&0xfeff) {
        units.next();
    }

    char::decode_utf16(units)
        .collect::<Result<String, _>>()
        .map_err(|_| "the file is not valid UTF-16".to_string())
}

fn windows_1252_char(byte: &u8) -> char {
    match *byte {
        0x80..=0x9f => WINDOWS_1252_HIGH[(*byte - 0x80) as usize],
        other => other as char,
    }
}

/// True if `text` has no control characters other than line breaks and tabs.
fn looks_like_text(text: &str) -> bool {
    text.chars()
        .all(|c| !c.is_control() || matches!(c, '\n' | '\r' | '\t'))
}

/// Recognises UTF-16 without a byte order mark: text in English-like
/// languages has a zero in every second byte, and always the same one.
fn guess_utf16(bytes: &[u8]) -> Option<Encoding> {
    let sample = &bytes[..bytes.len().min(SAMPLE_SIZE) & !1];
    let (sample, _) = sample.as_chunks::<2>();
    let pairs = sample.len();

    if pairs == 0 {
        return None;
    }

    let zero_first = sample.iter().filter(|pair| pair[0] == 0).count();
    let zero_second = sample.iter().filter(|pair| pair[1] == 0).count();

    if zero_second * 4 >= pairs && zero_first == 0 {
        return Some(Encoding::Utf16Le);
    }

    if zero_first * 4 >= pairs && zero_second == 0 {
        return Some(Encoding::Utf16Be);
    }

    None
}

// ---------- Writing ----------

/// Turns text into the bytes of a file in the given encoding.
///
/// Fails with `unmappable:` and the character if the encoding cannot hold a
/// character in the text; nothing is ever replaced with a "?".
pub fn encode(text: &str, encoding: Encoding) -> Result<Vec<u8>, String> {
    match encoding {
        Encoding::Utf8 => Ok(text.as_bytes().to_vec()),
        Encoding::Utf8Bom => {
            let mut bytes = UTF8_BOM.to_vec();
            bytes.extend_from_slice(text.as_bytes());

            Ok(bytes)
        }
        Encoding::Utf16Le => Ok(encode_utf16(text, u16::to_le_bytes)),
        Encoding::Utf16Be => Ok(encode_utf16(text, u16::to_be_bytes)),
        Encoding::Windows1252 => text.chars().map(windows_1252_byte).collect(),
        Encoding::Latin1 => text.chars().map(latin1_byte).collect(),
    }
}

fn encode_utf16(text: &str, write_unit: fn(u16) -> [u8; 2]) -> Vec<u8> {
    let mut bytes = write_unit(0xfeff).to_vec();

    for unit in text.encode_utf16() {
        bytes.extend_from_slice(&write_unit(unit));
    }

    bytes
}

fn unmappable(character: char) -> String {
    format!("{}{}", UNMAPPABLE_PREFIX, character)
}

fn latin1_byte(character: char) -> Result<u8, String> {
    u8::try_from(u32::from(character)).map_err(|_| unmappable(character))
}

fn windows_1252_byte(character: char) -> Result<u8, String> {
    let code = u32::from(character);

    if let Some(index) = WINDOWS_1252_HIGH.iter().position(|&c| c == character)
    {
        return Ok(0x80 + index as u8);
    }

    // Everything else in 0x80 to 0x9f is not a Windows-1252 character.
    match u8::try_from(code) {
        Ok(byte) if !(0x80..=0x9f).contains(&byte) => Ok(byte),
        _ => Err(unmappable(character)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [Encoding; 6] = [
        Encoding::Utf8,
        Encoding::Utf8Bom,
        Encoding::Utf16Le,
        Encoding::Utf16Be,
        Encoding::Windows1252,
        Encoding::Latin1,
    ];

    #[test]
    fn ids_round_trip() {
        for encoding in ALL {
            assert_eq!(Encoding::from_id(encoding.id()), Some(encoding));
        }

        assert_eq!(Encoding::from_id("shift-jis"), None);
    }

    #[test]
    fn plain_utf8_is_not_guessed() {
        let result = detect("Caf\u{e9} \u{20ac}\n".as_bytes()).unwrap();

        assert_eq!(result.encoding, Encoding::Utf8);
        assert!(!result.guessed);
        assert_eq!(result.text, "Caf\u{e9} \u{20ac}\n");
    }

    #[test]
    fn an_empty_file_is_utf8() {
        let result = detect(b"").unwrap();

        assert_eq!(result.encoding, Encoding::Utf8);
        assert_eq!(result.text, "");
    }

    #[test]
    fn byte_order_marks_decide_the_encoding() {
        let utf8 = detect(b"\xef\xbb\xbfhi").unwrap();
        let le = detect(b"\xff\xfeh\x00i\x00").unwrap();
        let be = detect(b"\xfe\xff\x00h\x00i").unwrap();

        assert_eq!(
            (utf8.encoding, utf8.text.as_str()),
            (Encoding::Utf8Bom, "hi")
        );
        assert_eq!((le.encoding, le.text.as_str()), (Encoding::Utf16Le, "hi"));
        assert_eq!((be.encoding, be.text.as_str()), (Encoding::Utf16Be, "hi"));
        assert!(!utf8.guessed && !le.guessed && !be.guessed);
    }

    #[test]
    fn invalid_utf8_falls_back_to_windows_1252_as_a_guess() {
        // "café" in Windows-1252, with a euro sign.
        let result = detect(b"caf\xe9 \x80").unwrap();

        assert_eq!(result.encoding, Encoding::Windows1252);
        assert!(result.guessed);
        assert_eq!(result.text, "caf\u{e9} \u{20ac}");
    }

    #[test]
    fn utf16_without_a_mark_is_recognised() {
        let le = detect(b"h\x00e\x00l\x00l\x00o\x00").unwrap();
        let be = detect(b"\x00h\x00e\x00l\x00l\x00o").unwrap();

        assert_eq!(
            (le.encoding, le.text.as_str()),
            (Encoding::Utf16Le, "hello")
        );
        assert_eq!(
            (be.encoding, be.text.as_str()),
            (Encoding::Utf16Be, "hello")
        );
        assert!(le.guessed && be.guessed);
    }

    #[test]
    fn binary_data_is_refused() {
        let error = detect(&[0x00, 0x01, 0x02, 0x03, 0x04]).unwrap_err();

        assert!(error.contains("binary"), "{}", error);
    }

    #[test]
    fn utf32_is_refused() {
        let error = detect(b"\xff\xfe\x00\x00a\x00\x00\x00").unwrap_err();

        assert!(error.contains("UTF-32"), "{}", error);
    }

    #[test]
    fn utf16_with_an_odd_length_or_a_lone_surrogate_is_an_error() {
        assert!(decode(b"\xff\xfeh", Encoding::Utf16Le).is_err());
        assert!(decode(b"\x00\xd8", Encoding::Utf16Le).is_err());
    }

    #[test]
    fn every_encoding_round_trips_its_own_bytes() {
        let samples: [(Encoding, &str); 6] = [
            (Encoding::Utf8, "# Caf\u{e9}\r\n\u{1f600} \u{20ac}\r\n"),
            (Encoding::Utf8Bom, "# Caf\u{e9}\n\u{1f600}\n"),
            (Encoding::Utf16Le, "# Caf\u{e9}\n\u{1f600} \u{20ac}\n"),
            (Encoding::Utf16Be, "# Caf\u{e9}\n\u{1f600} \u{20ac}\n"),
            (
                Encoding::Windows1252,
                "# caf\u{e9} \u{20ac}\u{201c}x\u{201d}\n",
            ),
            (Encoding::Latin1, "# caf\u{e9} \u{a3}\u{ff}\n"),
        ];

        for (encoding, text) in samples {
            let bytes = encode(text, encoding).unwrap();
            let again = decode(&bytes, encoding).unwrap();

            assert_eq!(again, text, "{:?}", encoding);
            assert_eq!(
                encode(&again, encoding).unwrap(),
                bytes,
                "{:?}",
                encoding
            );
        }
    }

    #[test]
    fn detection_then_encoding_gives_back_the_same_bytes() {
        let files: [&[u8]; 5] = [
            b"plain ascii\r\n",
            "caf\u{e9} \u{1f600}".as_bytes(),
            b"\xef\xbb\xbfwith mark\n",
            b"\xff\xfeh\x00i\x00\n\x00",
            b"caf\xe9 \x93quoted\x94\n",
        ];

        for bytes in files {
            let result = detect(bytes).unwrap();

            assert_eq!(
                encode(&result.text, result.encoding).unwrap(),
                bytes,
                "{:?}",
                result.encoding
            );
        }
    }

    #[test]
    fn windows_1252_reads_and_writes_every_byte() {
        let bytes: Vec<u8> = (0..=255).collect();
        let text = decode(&bytes, Encoding::Windows1252).unwrap();

        assert_eq!(encode(&text, Encoding::Windows1252).unwrap(), bytes);
    }

    #[test]
    fn latin1_reads_and_writes_every_byte() {
        let bytes: Vec<u8> = (0..=255).collect();
        let text = decode(&bytes, Encoding::Latin1).unwrap();

        assert_eq!(encode(&text, Encoding::Latin1).unwrap(), bytes);
    }

    #[test]
    fn characters_an_encoding_cannot_hold_are_reported() {
        assert_eq!(
            encode("price \u{20ac}5", Encoding::Latin1).unwrap_err(),
            "unmappable:\u{20ac}"
        );
        assert_eq!(
            encode("smile \u{1f600}", Encoding::Windows1252).unwrap_err(),
            "unmappable:\u{1f600}"
        );
        assert_eq!(
            encode("\u{0080}", Encoding::Windows1252).unwrap_err(),
            "unmappable:\u{0080}"
        );
    }

    #[test]
    fn a_mark_is_removed_when_reading_as_plain_utf8() {
        assert_eq!(decode(b"\xef\xbb\xbfhi", Encoding::Utf8).unwrap(), "hi");
    }
}
