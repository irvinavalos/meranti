//! Past commits of the current branch, and what each one changed.

use serde::Serialize;

use super::run::{Repo, Result};
use super::status::Change;

/// Commits per page.
const PAGE: usize = 100;

#[derive(Serialize, Debug)]
pub struct Commit {
    pub id: String,
    pub author: String,
    /// Seconds since 1970.
    pub time: i64,
    /// Branches and tags at this commit.
    pub refs: Vec<String>,
    pub subject: String,
    pub body: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct CommitFile {
    /// Relative to the project.
    pub path: String,
    pub from: Option<String>,
    pub change: Change,
}

/// Newest first. For a project inside a larger repository, only commits that touch it.
pub fn log(repo: &Repo, skip: usize) -> Result<Vec<Commit>> {
    if !repo.read(&["rev-parse", "--verify", "-q", "HEAD"])?.ok {
        return Ok(vec![]);
    }
    let (count, skip) = (format!("-n{PAGE}"), format!("--skip={skip}"));
    // Checking signatures would start a program for each commit.
    let mut args = vec!["log", "-z", "--no-show-signature", "--no-color", "--decorate=short", &count, &skip];
    args.push("--format=tformat:%H%x00%an%x00%at%x00%D%x00%s%x00%b");
    args.push("HEAD");
    args.push("--");
    if !repo.prefix.is_empty() {
        args.push(&repo.prefix);
    }
    let text = repo.read(&args)?.check()?.text();
    let fields: Vec<&str> = text.split('\0').collect();
    Ok(fields
        .chunks_exact(6)
        .map(|f| Commit {
            id: f[0].into(),
            author: f[1].into(),
            time: f[2].parse().unwrap_or_default(),
            refs: f[3]
                .split(", ")
                .map(|r| r.trim_start_matches("HEAD -> ").trim_start_matches("tag: "))
                .filter(|r| !r.is_empty() && *r != "HEAD" && !r.ends_with("/HEAD"))
                .map(String::from)
                .collect(),
            subject: f[4].into(),
            body: f[5].trim().into(),
        })
        .collect())
}

/// What to compare a commit with: its (first) parent, or nothing for the first commit.
pub fn range(repo: &Repo, id: &str) -> Result<Vec<String>> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Unknown commit.".into());
    }
    let parent = repo.read(&["rev-parse", "--verify", "-q", &format!("{id}^1")])?;
    Ok(if parent.ok { vec![parent.text().trim().into(), id.into()] } else { vec!["--root".into(), id.into()] })
}

pub fn files(repo: &Repo, id: &str) -> Result<Vec<CommitFile>> {
    let range = range(repo, id)?;
    let mut args = vec!["diff-tree", "-r", "-M", "--no-commit-id", "--name-status", "--no-ext-diff", "-z"];
    args.extend(range.iter().map(String::as_str));
    args.push("--");
    if !repo.prefix.is_empty() {
        args.push(&repo.prefix);
    }
    let text = repo.read(&args)?.check()?.text();
    let inside = |p: &str| p.strip_prefix(&repo.prefix).unwrap_or(p).to_string();
    let mut fields = text.split_terminator('\0');
    let mut files = vec![];
    while let (Some(kind), Some(path)) = (fields.next(), fields.next()) {
        let change = kind.chars().next().and_then(Change::from).unwrap_or(Change::Modified);
        files.push(if change == Change::Renamed {
            CommitFile { path: inside(fields.next().unwrap_or(path)), from: Some(inside(path)), change }
        } else {
            CommitFile { path: inside(path), from: None, change }
        });
    }
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::super::diff::{Source, diff};
    use super::super::testing::*;
    use super::*;

    #[test]
    fn lists_commits_and_what_they_changed() {
        let t = TestRepo::new();
        assert!(log(&t.repo(), 0).unwrap().is_empty());
        t.commit("a.tex", "one\ntwo\nthree\n");
        t.git(&["tag", "sent"]);
        t.git(&["mv", "a.tex", "b.tex"]);
        t.write("b.tex", "one\ntwo\nthree\nfour\n");
        t.git(&["commit", "-qam", "Rename, extend\n\nLonger\nexplanation"]);

        let all = log(&t.repo(), 0).unwrap();
        let subjects: Vec<_> = all.iter().map(|c| (c.subject.as_str(), c.body.as_str(), c.refs.join(" "))).collect();
        assert_eq!(subjects, [("Rename, extend", "Longer\nexplanation", "main".into()), ("a.tex", "", "sent".into())]);
        assert_eq!((all[0].author.as_str(), all[0].time > 1_700_000_000), ("Ada", true));
        assert_eq!(log(&t.repo(), 1).unwrap().len(), 1);

        let changed = files(&t.repo(), &all[0].id).unwrap();
        assert_eq!(changed, [CommitFile { path: "b.tex".into(), from: Some("a.tex".into()), change: Change::Renamed }]);
        let at = |i: usize, path: &str, from| {
            diff(&t.repo(), &Source::Commit { id: all[i].id.clone() }, path, from, &t.root.join(path)).unwrap().unwrap()
        };
        let d = at(0, "b.tex", Some("a.tex"));
        assert_eq!((d.old.as_deref(), d.new.as_deref()), (Some("one\ntwo\nthree\n"), Some("one\ntwo\nthree\nfour\n")));
        assert_eq!(files(&t.repo(), &all[1].id).unwrap()[0].change, Change::Added);
        assert_eq!(at(1, "a.tex", None).old, None);
        assert!(files(&t.repo(), "--output=x").is_err());
    }

    #[test]
    fn a_merge_shows_what_it_brought_in() {
        let t = TestRepo::new();
        t.commit("a.tex", "a");
        t.git(&["switch", "-qc", "side"]);
        t.commit("b.tex", "b");
        t.git(&["switch", "-q", "main"]);
        t.commit("c.tex", "c");
        t.git(&["merge", "-q", "side"]);
        let merge = log(&t.repo(), 0).unwrap().remove(0);
        let paths: Vec<_> = files(&t.repo(), &merge.id).unwrap().into_iter().map(|f| f.path).collect();
        assert_eq!(paths, ["b.tex"]);
    }
}
