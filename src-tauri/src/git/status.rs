//! What changed since the last commit, from `git status --porcelain=v2 -z`.

use serde::Serialize;

use super::run::{Repo, Result};

#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    Added,
    Modified,
    Deleted,
    Renamed,
}

impl Change {
    pub fn from(letter: char) -> Option<Change> {
        Some(match letter {
            '.' => return None,
            'A' | 'C' => Change::Added,
            'D' => Change::Deleted,
            'R' => Change::Renamed,
            _ => Change::Modified,
        })
    }
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileStatus {
    /// Relative to the project, like every path the UI sees.
    pub path: String,
    /// Earlier path of a renamed file.
    pub from: Option<String>,
    /// Change that the next commit will contain.
    pub staged: Option<Change>,
    /// Change that it won't.
    pub unstaged: Option<Change>,
    pub conflict: bool,
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    /// Null when no branch is checked out.
    pub branch: Option<String>,
    /// Short id of the last commit; null before the first one.
    pub head: Option<String>,
    pub upstream: Option<String>,
    /// Null if the upstream branch isn't known here (yet, or any more).
    pub ahead: Option<u32>,
    pub behind: Option<u32>,
    /// Whether there is any remote to share with.
    pub remote: bool,
    /// "merge", "rebase"…: started elsewhere and not finished.
    pub unfinished: Option<&'static str>,
    pub files: Vec<FileStatus>,
    /// Staged files elsewhere in the repository, outside the open project.
    pub staged_outside: usize,
    /// Whether git knows the user's name and email.
    pub identity: bool,
    /// Programs the project itself wants git to run, and whether they may.
    pub programs: Vec<String>,
    pub allowed: bool,
}

fn parse(text: &str, prefix: &str) -> GitStatus {
    let mut status = GitStatus::default();
    let inside = |path: &str| path.strip_prefix(prefix).map(String::from);
    let mut fields = text.split('\0');
    while let Some(field) = fields.next() {
        let (kind, rest) = field.split_once(' ').unwrap_or((field, ""));
        // Fixed fields come first; the path is last and may contain spaces.
        let path = |skip: usize| rest.splitn(skip + 1, ' ').nth(skip).unwrap_or_default();
        let letters = |i: usize| rest.chars().nth(i).and_then(Change::from);
        let file = match kind {
            "#" => {
                let (name, value) = rest.split_once(' ').unwrap_or((rest, ""));
                match name {
                    "branch.oid" if value != "(initial)" => status.head = value.get(..7).map(String::from),
                    "branch.head" if value != "(detached)" => status.branch = Some(value.into()),
                    "branch.upstream" => status.upstream = Some(value.into()),
                    "branch.ab" => {
                        let mut counts = value.split(' ').map(|n| n[1..].parse().ok());
                        status.ahead = counts.next().flatten();
                        status.behind = counts.next().flatten();
                    }
                    _ => {}
                }
                continue;
            }
            "1" => (path(7), None, letters(0), letters(1), false),
            "2" => {
                let from = fields.next().unwrap_or_default();
                (path(8), Some(inside(from).unwrap_or_else(|| from.into())), letters(0), letters(1), false)
            }
            "u" => (path(9), None, None, None, true),
            // A folder is another repository inside this one.
            "?" if !rest.ends_with('/') && !rest.contains(".underleaf-save-") => {
                (rest, None, None, Some(Change::Added), false)
            }
            _ => continue,
        };
        let (path, from, staged, unstaged, conflict) = file;
        if let Some(path) = inside(path) {
            // A copy leaves its source alone, so there is nothing to link back to.
            let from = from.filter(|_| [staged, unstaged].contains(&Some(Change::Renamed)));
            status.files.push(FileStatus { path, from, staged, unstaged, conflict });
        }
    }
    status.files.sort_by(|a, b| a.path.cmp(&b.path));
    status
}

pub fn status(repo: &Repo) -> Result<GitStatus> {
    let mut args = vec!["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"];
    // Looking inside submodules would run git there, without our protection.
    args.push("--ignore-submodules=dirty");
    if !repo.prefix.is_empty() {
        args.extend(["--", &repo.prefix]);
    }
    let mut status = parse(&repo.read(&args)?.check()?.text(), &repo.prefix);
    if !repo.prefix.is_empty() {
        let staged = repo.read(&["diff", "--cached", "--name-only", "--no-ext-diff", "--ignore-submodules=dirty", "-z"])?;
        let staged = staged.check()?.text();
        status.staged_outside = staged.split_terminator('\0').filter(|p| !p.starts_with(&repo.prefix)).count();
    }
    status.unfinished = [
        ("MERGE_HEAD", "merge"),
        ("rebase-merge", "rebase"),
        ("rebase-apply", "rebase"),
        ("CHERRY_PICK_HEAD", "cherry-pick"),
        ("REVERT_HEAD", "revert"),
    ]
    .iter()
    .find(|(file, _)| repo.git_dir.join(file).exists())
    .map(|(_, name)| *name);
    let known = |key: &str, var: &str| repo.setting(key).is_some_and(|v| !v.is_empty()) || std::env::var_os(var).is_some();
    status.identity = known("user.name", "GIT_AUTHOR_NAME") && known("user.email", "GIT_AUTHOR_EMAIL");
    status.remote = !repo.remotes().is_empty();
    status.programs = repo.programs.clone();
    status.allowed = repo.allowed;
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    fn summary(s: &GitStatus) -> Vec<(&str, Option<Change>, Option<Change>)> {
        s.files.iter().map(|f| (f.path.as_str(), f.staged, f.unstaged)).collect()
    }

    #[test]
    fn reads_every_kind_of_change() {
        let t = TestRepo::new();
        assert_eq!(status(&t.repo()).unwrap().head, None);
        for f in ["both.tex", "gone.tex", "old name.tex"] {
            t.commit(f, &format!("{f}\nsome text\n"));
        }
        t.write("both.tex", "staged\n");
        t.git(&["add", "both.tex"]);
        t.write("both.tex", "and more\n");
        t.git(&["rm", "-q", "gone.tex"]);
        t.git(&["mv", "old name.tex", "new ñame.tex"]);
        t.write("sub/new.tex", "x");
        let s = status(&t.repo()).unwrap();
        assert_eq!((s.branch.as_deref(), s.head.as_ref().map(String::len)), (Some("main"), Some(7)));
        assert_eq!(
            summary(&s),
            [
                ("both.tex", Some(Change::Modified), Some(Change::Modified)),
                ("gone.tex", Some(Change::Deleted), None),
                ("new ñame.tex", Some(Change::Renamed), None),
                ("sub/new.tex", None, Some(Change::Added)),
            ]
        );
        assert_eq!(s.files[2].from.as_deref(), Some("old name.tex"));
    }

    #[test]
    fn a_project_inside_a_repository_sees_its_own_files() {
        let t = TestRepo::new();
        t.write("other.tex", "x");
        t.write("paper/main.tex", "x");
        t.git(&["add", "other.tex"]);
        let repo = Repo::open(&t.root.join("paper"), &t.allowed()).unwrap().unwrap();
        let s = status(&repo).unwrap();
        assert_eq!(summary(&s), [("main.tex", None, Some(Change::Added))]);
        assert_eq!(s.staged_outside, 1);
    }

    #[test]
    fn reports_conflicts_and_the_merge_behind_them() {
        let t = TestRepo::new();
        t.commit("a.tex", "base\n");
        t.git(&["switch", "-qc", "other"]);
        t.commit("a.tex", "theirs\n");
        t.git(&["switch", "-q", "main"]);
        t.commit("a.tex", "ours\n");
        t.try_git(&["merge", "other"]);
        let s = status(&t.repo()).unwrap();
        assert_eq!(s.unfinished, Some("merge"));
        assert!(s.files[0].conflict);
    }
}
