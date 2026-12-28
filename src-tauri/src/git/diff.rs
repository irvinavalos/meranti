//! The two versions of a file behind a change.
//!
//! We ask git for a patch with the whole file as context and rebuild both
//! versions from it. That way line-ending conversion and filters have been
//! applied, and unchanged lines really are equal.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::run::{Repo, Result};

#[derive(Deserialize, Debug, Clone)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Source {
    /// From what is staged to the file on disk.
    Unstaged,
    /// From the last commit to what is staged.
    Staged,
    /// From the commit before to this one.
    Commit { id: String },
}

#[derive(Serialize, Debug, Default, PartialEq)]
pub struct FileDiff {
    /// Null if the file is new.
    pub old: Option<String>,
    /// Null if the file was deleted.
    pub new: Option<String>,
    /// Not text, or too large to show; both versions are null.
    pub binary: bool,
}

const MAX: usize = 5_000_000;

pub fn text(bytes: Vec<u8>) -> Option<String> {
    (bytes.len() <= MAX && !bytes.contains(&0)).then(|| String::from_utf8(bytes).ok()).flatten()
}

/// `None` if the patch changes no text, e.g. only permissions.
fn parse(patch: &[u8]) -> Option<FileDiff> {
    if patch.is_empty() {
        return None;
    }
    let (mut old, mut new) = (vec![], vec![]);
    let (mut created, mut deleted, mut binary) = (false, false, false);
    let mut in_text = false;
    let mut last = b' ';
    for line in patch.split_inclusive(|b| *b == b'\n') {
        if !in_text {
            in_text = line.starts_with(b"@@");
            created |= line.starts_with(b"new file mode");
            deleted |= line.starts_with(b"deleted file mode");
            binary |= line.starts_with(b"Binary files");
            continue;
        }
        let (mark, rest) = (line[0], &line[1..]);
        match mark {
            b' ' => {
                old.extend(rest);
                new.extend(rest);
            }
            b'-' => old.extend(rest),
            b'+' => new.extend(rest),
            // An empty line, if diff.suppressBlankEmpty is on.
            b'\n' => {
                old.push(b'\n');
                new.push(b'\n');
            }
            // "\ No newline at end of file", about the line before.
            b'\\' => {
                if last != b'+' {
                    old.pop();
                }
                if last != b'-' {
                    new.pop();
                }
            }
            // A second patch: the file became a link, or the other way round.
            _ => break,
        }
        last = mark;
    }
    if !in_text && !binary && !created && !deleted {
        return None;
    }
    let sides = (!binary).then(|| Some((text(old)?, text(new)?))).flatten();
    Some(match sides {
        Some((old, new)) => FileDiff { old: (!created).then_some(old), new: (!deleted).then_some(new), binary: false },
        None => FileDiff { binary: true, ..Default::default() },
    })
}

/// The commit everything is compared with: the last one, or an empty folder before it.
fn base(repo: &Repo) -> Result<String> {
    let head = repo.read(&["rev-parse", "--verify", "-q", "HEAD"])?;
    let id = if head.ok { head } else { repo.read(&["hash-object", "-t", "tree", "--stdin"])?.check()? };
    Ok(id.text().trim().to_string())
}

/// `path` and `from` (a renamed file's earlier path) are relative to the
/// repository's top folder; `file` is `path` on disk.
pub fn diff(repo: &Repo, source: &Source, path: &str, from: Option<&str>, file: &Path) -> Result<Option<FileDiff>> {
    let (base, range);
    let mut args = match source {
        Source::Unstaged => vec!["diff-files"],
        Source::Staged => {
            base = self::base(repo)?;
            vec!["diff-index", "--cached", &base]
        }
        Source::Commit { id } => {
            range = super::history::range(repo, id)?;
            [&["diff-tree", "--no-commit-id"][..], &range.iter().map(String::as_str).collect::<Vec<_>>()].concat()
        }
    };
    args.extend(["-p", "-M", "-U100000000", "--no-color", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty", "--", path]);
    args.extend(from);
    let patch = repo.read(&args)?.check()?.stdout;
    if patch.is_empty() && matches!(source, Source::Unstaged) && repo.read(&["ls-files", "--", path])?.check()?.stdout.is_empty() {
        // Git doesn't know this file yet, so there is no patch.
        let large = fs::metadata(file).map_err(|e| format!("{path}: {e}"))?.len() > MAX as u64;
        let new = if large { None } else { text(fs::read(file).map_err(|e| format!("{path}: {e}"))?) };
        return Ok(Some(FileDiff { old: None, binary: new.is_none(), new }));
    }
    Ok(parse(&patch))
}

/// A file as it is in the last commit, with the line endings it would have on
/// disk. `None` if it isn't in there, or isn't text.
pub fn committed(repo: &Repo, path: &str, file: &Path) -> Result<Option<String>> {
    let base = base(repo)?;
    if repo.read(&["ls-tree", "--name-only", "--full-tree", &base, "--", path])?.check()?.stdout.is_empty() {
        return Ok(None);
    }
    let args = ["diff-index", "-p", "-U100000000", "--no-color", "--no-ext-diff", "--no-textconv", &base, "--", path];
    let patch = repo.read(&args)?.check()?.stdout;
    if let Some(diff) = parse(&patch) {
        return Ok(diff.old);
    }
    // Without a patch they are the same.
    Ok(text(fs::read(file).map_err(|e| format!("{path}: {e}"))?))
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    fn sides(t: &TestRepo, source: Source, path: &str) -> Option<(Option<String>, Option<String>)> {
        let d = diff(&t.repo(), &source, path, None, &t.root.join(path)).unwrap()?;
        assert!(!d.binary);
        Some((d.old, d.new))
    }

    fn some(old: &str, new: &str) -> Option<(Option<String>, Option<String>)> {
        Some((Some(old.into()), Some(new.into())))
    }

    #[test]
    fn reads_the_committed_text() {
        let t = TestRepo::new();
        let read = |path: &str| committed(&t.repo(), path, &t.root.join(path)).unwrap();
        t.write("a.tex", "one\n");
        assert_eq!(read("a.tex"), None);
        t.git(&["add", "a.tex"]);
        assert_eq!(read("a.tex"), None);
        t.git(&["commit", "-qm", "first"]);
        assert_eq!(read("a.tex").as_deref(), Some("one\n"));
        t.write("a.tex", "two\n");
        assert_eq!(read("a.tex").as_deref(), Some("one\n"));
        t.git(&["add", "a.tex"]);
        assert_eq!(read("a.tex").as_deref(), Some("one\n"));
        t.write("new.tex", "x");
        assert_eq!(read("new.tex"), None);
    }

    #[test]
    fn rebuilds_both_versions_exactly() {
        let t = TestRepo::new();
        t.git(&["config", "diff.suppressBlankEmpty", "true"]);
        for (i, (old, new)) in [
            ("a\n\nb\n", "a\n\nc\n"),
            ("no end", "no end, still"),
            ("no end", "now ended\n"),
            ("ended\n", "not now"),
            ("same\nend", "changed\nend"),
            ("dos\r\nlines\r\n", "dos\r\nchanged\r\n"),
            ("-- dashes\n++ plus\n@@ at\n\\ back\n", "-- dashes\n++ plus\n@@ at\n\\ slash\n"),
            ("text\n", ""),
        ]
        .into_iter()
        .enumerate()
        {
            let file = &format!("{i}.tex");
            t.commit(file, old);
            t.write(file, new);
            assert_eq!(sides(&t, Source::Unstaged, file), some(old, new));
            assert_eq!(sides(&t, Source::Staged, file), None);
            t.git(&["add", file]);
            assert_eq!(sides(&t, Source::Staged, file), some(old, new));
        }
    }

    #[test]
    fn new_deleted_and_binary_files() {
        let t = TestRepo::new();
        t.write("a *.tex", "x\n");
        assert_eq!(sides(&t, Source::Unstaged, "a *.tex"), Some((None, Some("x\n".into()))));
        t.git(&["add", "."]);
        assert_eq!(sides(&t, Source::Staged, "a *.tex"), Some((None, Some("x\n".into()))));
        t.git(&["commit", "-qm", "x"]);
        fs::remove_file(t.root.join("a *.tex")).unwrap();
        assert_eq!(sides(&t, Source::Unstaged, "a *.tex"), Some((Some("x\n".into()), None)));
        fs::write(t.root.join("b.pdf"), b"\0\xff").unwrap();
        for _ in 0..2 {
            let source = if t.git(&["ls-files", "b.pdf"]).is_empty() { Source::Unstaged } else { Source::Staged };
            let d = diff(&t.repo(), &source, "b.pdf", None, &t.root.join("b.pdf")).unwrap().unwrap();
            assert_eq!(d, FileDiff { binary: true, ..Default::default() });
            t.git(&["add", "b.pdf"]);
        }
    }

    #[test]
    fn line_ending_conversion_is_not_a_change() {
        let t = TestRepo::new();
        t.git(&["config", "core.autocrlf", "true"]);
        t.commit("a.tex", "one\r\ntwo\r\n");
        t.write("a.tex", "one\r\n2\r\n");
        assert_eq!(sides(&t, Source::Unstaged, "a.tex"), some("one\ntwo\n", "one\n2\n"));
    }
}
