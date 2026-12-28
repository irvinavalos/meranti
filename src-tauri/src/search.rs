//! Finding text in all files of the project.

use std::collections::HashMap;
use std::fs;
use std::path::Path;

use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::project::{self, Entry, ProjectState};

/// More would be slow to show, and nobody reads them.
const MOST: usize = 2000;
const MAX_SIZE: u64 = 5_000_000;
/// How much of a line to show around a match; LaTeX paragraphs are often one line.
const BEFORE: usize = 14;
const AFTER: usize = 160;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Query {
    text: String,
    match_case: bool,
    whole_word: bool,
    regex: bool,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Hit {
    /// Counted from 1.
    pub line: u32,
    /// Where it starts on the line and how long it is, in UTF-16 units.
    pub column: u32,
    pub length: u32,
    pub before: String,
    pub text: String,
    pub after: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct FileHits {
    pub path: String,
    pub hits: Vec<Hit>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Found {
    pub files: Vec<FileHits>,
    /// Whether there are more than these.
    pub more: bool,
}

fn pattern(query: &Query) -> Result<Regex, String> {
    let source = if query.regex { query.text.clone() } else { regex::escape(&query.text) };
    RegexBuilder::new(&source)
        .case_insensitive(!query.match_case)
        .build()
        .map_err(|_| "This isn't a valid regular expression yet.".to_string())
}

fn is_word(c: Option<char>) -> bool {
    c.is_some_and(|c| c.is_alphanumeric())
}

/// Whether neither end is in the middle of a word. Not `\b`, which wants a word
/// at the edge and so never matches a command's backslash after a space.
fn is_whole(line: &str, from: usize, to: usize) -> bool {
    let inside = |at: usize| is_word(line[..at].chars().next_back()) && is_word(line[at..].chars().next());
    !inside(from) && !inside(to)
}

fn length(text: &str) -> u32 {
    text.encode_utf16().count() as u32
}

fn hits_in(text: &str, pattern: &Regex, whole_word: bool, room: usize) -> Vec<Hit> {
    let mut hits = vec![];
    for (i, line) in text.lines().enumerate() {
        for m in pattern.find_iter(line) {
            if m.is_empty() || (whole_word && !is_whole(line, m.start(), m.end())) {
                continue;
            }
            if hits.len() == room {
                return hits;
            }
            let before = &line[..m.start()];
            let shown = before.char_indices().rev().nth(BEFORE - 1).map_or(0, |(at, _)| at);
            let cut = if shown > 0 { "…" } else { "" };
            hits.push(Hit {
                line: i as u32 + 1,
                column: length(before),
                length: length(m.as_str()),
                before: format!("{cut}{}", before[shown..].trim_start()),
                text: m.as_str().chars().take(AFTER).collect(),
                after: line[m.end()..].chars().take(AFTER).collect(),
            });
        }
    }
    hits
}

fn paths(entries: &[Entry], out: &mut Vec<String>) {
    for e in entries {
        match &e.children {
            Some(children) => paths(children, out),
            None => out.push(e.path.clone()),
        }
    }
}

/// `None` for anything that isn't text.
fn read(root: &Path, path: &str) -> Option<String> {
    let full = project::resolve(root, path).ok()?;
    let meta = fs::metadata(&full).ok()?;
    // Reading a pipe would wait forever.
    if !meta.is_file() || meta.len() > MAX_SIZE {
        return None;
    }
    let bytes = fs::read(full).ok()?;
    if bytes.contains(&0) || bytes.starts_with(b"%PDF") {
        return None;
    }
    String::from_utf8(bytes).ok()
}

fn find(root: &Path, query: &Query, edited: &HashMap<String, String>) -> Result<Found, String> {
    let mut found = Found { files: vec![], more: false };
    if query.text.is_empty() {
        return Ok(found);
    }
    let pattern = pattern(query)?;
    let mut all = vec![];
    paths(&project::list_dir(root, ""), &mut all);
    let mut room = MOST;
    for path in all {
        let disk;
        let text = match edited.get(&path) {
            Some(text) => text,
            None => match read(root, &path) {
                Some(text) => {
                    disk = text;
                    &disk
                }
                None => continue,
            },
        };
        // One more than there is room for, to know whether there are more.
        let mut hits = hits_in(text, &pattern, query.whole_word, room + 1);
        found.more = hits.len() > room;
        hits.truncate(room);
        room -= hits.len();
        if !hits.is_empty() {
            found.files.push(FileHits { path, hits });
        }
        if found.more {
            break;
        }
    }
    Ok(found)
}

/// `edited` has the text of files with unsaved changes, by path.
#[tauri::command(async)]
pub fn search(state: State<'_, ProjectState>, query: Query, edited: HashMap<String, String>) -> Result<Found, String> {
    find(&state.root()?, &query, &edited)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(text: &str) -> Query {
        Query { text: text.into(), match_case: false, whole_word: false, regex: false }
    }

    fn places(found: &Found) -> Vec<(&str, u32, u32)> {
        found.files.iter().flat_map(|f| f.hits.iter().map(|h| (f.path.as_str(), h.line, h.column))).collect()
    }

    fn project() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        fs::create_dir_all(root.join("parts")).unwrap();
        fs::create_dir_all(root.join(".underleaf")).unwrap();
        fs::write(root.join("parts/one.tex"), "Einé 😀 cat\r\nCatalogue \\cat{a.b}\r\n").unwrap();
        fs::write(root.join("main.tex"), "axb a.b").unwrap();
        fs::write(root.join("image.png"), b"cat\0").unwrap();
        fs::write(root.join(".underleaf/main.log"), "cat").unwrap();
        (dir, root)
    }

    #[test]
    fn finds_text_with_places_that_fit_the_editor() {
        let (_d, root) = project();
        let run = |q: &Query| find(&root, q, &HashMap::new()).unwrap();
        let cats = run(&query("cat"));
        assert_eq!(places(&cats), [("parts/one.tex", 1, 8), ("parts/one.tex", 2, 0), ("parts/one.tex", 2, 11)]);
        assert_eq!(cats.files[0].hits[1].after, "alogue \\cat{a.b}");
        let whole = Query { whole_word: true, ..query("cat") };
        assert_eq!(places(&run(&whole)), [("parts/one.tex", 1, 8), ("parts/one.tex", 2, 11)]);
        let command = Query { whole_word: true, ..query("\\cat") };
        assert_eq!(places(&run(&command)), [("parts/one.tex", 2, 10)]);
        let case = Query { match_case: true, ..query("Cat") };
        assert_eq!(places(&run(&case)), [("parts/one.tex", 2, 0)]);
        // A dot is a dot, unless it is a regular expression.
        assert_eq!(places(&run(&query("a.b"))), [("parts/one.tex", 2, 15), ("main.tex", 1, 4)]);
        let regex = Query { regex: true, ..query("^a.b") };
        assert_eq!(places(&run(&regex)), [("main.tex", 1, 0)]);
        assert!(find(&root, &Query { regex: true, ..query("(") }, &HashMap::new()).is_err());
        assert_eq!(places(&run(&Query { regex: true, ..query("x*") })), [("main.tex", 1, 1)]);
        assert!(run(&query("")).files.is_empty());
    }

    #[test]
    fn unsaved_text_counts_instead_of_the_file() {
        let (_d, root) = project();
        let edited = HashMap::from([("main.tex".to_string(), "a cat".to_string())]);
        assert!(places(&find(&root, &query("cat"), &edited).unwrap()).contains(&("main.tex", 1, 2)));
        assert!(places(&find(&root, &query("axb"), &edited).unwrap()).is_empty());
    }

    #[test]
    fn long_lines_and_many_matches_are_cut() {
        let (_d, root) = project();
        fs::write(root.join("long.tex"), "é".repeat(500) + "needle" + &"é".repeat(500)).unwrap();
        let found = find(&root, &query("needle"), &HashMap::new()).unwrap();
        let hit = &found.files[0].hits[0];
        assert_eq!((hit.column, hit.before.chars().count(), hit.after.chars().count()), (500, BEFORE + 1, AFTER));
        assert!(!found.more);
        fs::write(root.join("long.tex"), "z\n".repeat(MOST)).unwrap();
        assert!(!find(&root, &query("z"), &HashMap::new()).unwrap().more);
        fs::write(root.join("long.tex"), "z\n".repeat(MOST + 1)).unwrap();
        let many = find(&root, &query("z"), &HashMap::new()).unwrap();
        assert!(many.more && many.files[0].hits.len() == MOST);
    }
}
