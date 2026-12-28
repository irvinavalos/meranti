//! Finding and replacing text in all files of the project.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use regex::{Captures, Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::format::Edit;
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
    /// What to put in its place, to see it beside each match.
    #[serde(default)]
    replacement: Option<String>,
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
    /// What would replace it, cut like the rest.
    pub new: Option<String>,
}

/// How long a text is in the editor, which counts every line break as one.
pub fn units(text: &str) -> usize {
    text.encode_utf16().count() - text.matches("\r\n").count()
}

/// A match the user doesn't want replaced.
#[derive(Deserialize, PartialEq, Eq, Hash)]
pub struct Place {
    path: String,
    line: u32,
    column: u32,
}

/// A change to a file. The UI makes it: in the editor if the file is open, else on disk.
#[derive(Serialize, Debug, PartialEq)]
pub struct FileChange {
    pub path: String,
    pub old: String,
    pub new: String,
    /// The same change for the editor.
    pub edits: Vec<Edit>,
}

impl FileChange {
    /// `spots` are byte ranges in order, each with its new text. Nothing if there are none.
    pub fn new(path: &str, old: &str, spots: &[(std::ops::Range<usize>, String)]) -> Option<FileChange> {
        let (mut new, mut edits) = (String::with_capacity(old.len()), vec![]);
        let (mut byte, mut unit) = (0, 0);
        for (range, insert) in spots {
            new.push_str(&old[byte..range.start]);
            new.push_str(insert);
            let from = unit + units(&old[byte..range.start]);
            unit = from + units(&old[range.clone()]);
            byte = range.end;
            edits.push(Edit { from, to: unit, insert: insert.clone() });
        }
        new.push_str(&old[byte..]);
        (!edits.is_empty()).then(|| FileChange { path: path.into(), old: old.into(), new, edits })
    }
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

/// `$1` and the like mean groups only in a regular expression.
fn replaced(query: &Query, found: &Captures) -> Option<String> {
    let new = query.replacement.as_ref()?;
    if !query.regex {
        return Some(new.clone());
    }
    let mut out = String::new();
    found.expand(new, &mut out);
    Some(out)
}

fn hits_in(text: &str, pattern: &Regex, query: &Query, room: usize) -> Vec<Hit> {
    let mut hits = vec![];
    for (i, line) in text.lines().enumerate() {
        for found in pattern.captures_iter(line) {
            let m = found.get(0).unwrap();
            if m.is_empty() || (query.whole_word && !is_whole(line, m.start(), m.end())) {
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
                new: replaced(query, &found).map(|new| new.chars().take(AFTER).collect()),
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

/// Every text file of the project, as edited if it is.
pub fn texts<'a>(root: &'a Path, edited: &'a HashMap<String, String>) -> impl Iterator<Item = (String, String)> + 'a {
    let mut all = vec![];
    paths(&project::list_dir(root, ""), &mut all);
    all.into_iter().filter_map(move |path| {
        let text = edited.get(&path).cloned().or_else(|| read(root, &path))?;
        Some((path, text))
    })
}

fn replace(root: &Path, query: &Query, skip: &HashSet<Place>, edited: &HashMap<String, String>) -> Result<Vec<FileChange>, String> {
    if query.text.is_empty() || query.replacement.is_none() {
        return Ok(vec![]);
    }
    let pattern = pattern(query)?;
    let change = |(path, text): (String, String)| {
        let mut spots = vec![];
        for (i, line) in text.lines().enumerate() {
            let start = line.as_ptr() as usize - text.as_ptr() as usize;
            for found in pattern.captures_iter(line) {
                let m = found.get(0).unwrap();
                let place = Place { path: path.clone(), line: i as u32 + 1, column: length(&line[..m.start()]) };
                if m.is_empty() || (query.whole_word && !is_whole(line, m.start(), m.end())) || skip.contains(&place) {
                    continue;
                }
                spots.push((start + m.start()..start + m.end(), replaced(query, &found).unwrap_or_default()));
            }
        }
        FileChange::new(&path, &text, &spots)
    };
    Ok(texts(root, edited).filter_map(change).collect())
}

fn find(root: &Path, query: &Query, edited: &HashMap<String, String>) -> Result<Found, String> {
    let mut found = Found { files: vec![], more: false };
    if query.text.is_empty() {
        return Ok(found);
    }
    let pattern = pattern(query)?;
    let mut room = MOST;
    for (path, text) in texts(root, edited) {
        let text = &text;
        // One more than there is room for, to know whether there are more.
        let mut hits = hits_in(text, &pattern, query, room + 1);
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

/// What replacing every match would change; nothing is written yet.
#[tauri::command(async)]
pub fn replace_all(
    state: State<'_, ProjectState>,
    query: Query,
    skip: HashSet<Place>,
    edited: HashMap<String, String>,
) -> Result<Vec<FileChange>, String> {
    replace(&state.root()?, &query, &skip, &edited)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(text: &str) -> Query {
        Query { text: text.into(), match_case: false, whole_word: false, regex: false, replacement: None }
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
    fn replaces_in_files_and_for_the_editor() {
        let (_d, root) = project();
        let run = |q: &Query, skip: HashSet<Place>| replace(&root, q, &skip, &HashMap::new()).unwrap();
        let q = Query { replacement: Some("$1".into()), whole_word: true, ..query("cat") };
        assert_eq!(find(&root, &q, &HashMap::new()).unwrap().files[0].hits[0].new.as_deref(), Some("$1"));
        let one = &run(&q, HashSet::new())[0];
        assert_eq!(one.new, "Einé 😀 $1\r\nCatalogue \\$1{a.b}\r\n");
        // The second line starts at 12, as its line break counts as one.
        let edit = |from, to| Edit { from, to, insert: "$1".into() };
        assert_eq!(one.edits, [edit(8, 11), edit(23, 26)]);
        let skip = HashSet::from([Place { path: "parts/one.tex".into(), line: 1, column: 8 }]);
        assert_eq!(run(&q, skip)[0].edits, [edit(23, 26)]);
        let groups = Query { regex: true, replacement: Some("${1}y".into()), ..query("(a)x") };
        assert_eq!(run(&groups, HashSet::new())[0].new, "ayb a.b");
        let edited = HashMap::from([("main.tex".to_string(), "new axb".to_string())]);
        assert_eq!(replace(&root, &groups, &HashSet::new(), &edited).unwrap()[0].old, "new axb");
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
