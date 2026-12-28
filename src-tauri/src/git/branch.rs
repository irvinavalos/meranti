//! Listing, switching, creating and deleting branches.

use serde::Serialize;

use super::run::{Repo, Result};

#[derive(Serialize, Debug, PartialEq)]
pub struct Branch {
    pub name: String,
    /// The remote it is on, if there is no branch of this name here yet.
    pub remote: Option<String>,
    pub current: bool,
}

/// Most recently used first.
pub fn branches(repo: &Repo) -> Result<Vec<Branch>> {
    let format = "--format=%(refname)%00%(HEAD)%00%(symref)";
    let refs = repo.read(&["for-each-ref", "--sort=-committerdate", format, "refs/heads", "refs/remotes"])?;
    let mut remotes = repo.remotes();
    remotes.sort_by_key(|r| std::cmp::Reverse(r.len())); // A remote's name may contain a slash.
    let (mut here, mut elsewhere) = (vec![], vec![]);
    for line in refs.check()?.text().lines() {
        let mut fields = line.split('\0');
        let (Some(name), head, Some("")) = (fields.next(), fields.next(), fields.next()) else {
            continue; // origin/HEAD only points at another branch.
        };
        if let Some(name) = name.strip_prefix("refs/heads/") {
            here.push(Branch { name: name.into(), remote: None, current: head == Some("*") });
        } else if let Some(name) = name.strip_prefix("refs/remotes/") {
            let split = remotes.iter().find_map(|r| Some((r, name.strip_prefix(r.as_str())?.strip_prefix('/')?)));
            if let Some((remote, name)) = split {
                elsewhere.push(Branch { name: name.into(), remote: Some(remote.clone()), current: false });
            }
        }
    }
    elsewhere.retain(|b| !here.iter().any(|h| h.name == b.name));
    here.extend(elsewhere);
    Ok(here)
}

/// Switch to a branch; one that is only on a `remote` is created here first.
pub fn switch(repo: &Repo, name: &str, remote: Option<&str>) -> Result<()> {
    // Git itself refuses to create such a name, but a repository may contain one.
    if name.starts_with('-') || !branches(repo)?.iter().any(|b| b.name == name && b.remote.as_deref() == remote) {
        return Err(format!("There is no branch \"{name}\" any more.").into());
    }
    let mut args = vec!["switch", "-q", "--no-guess", "--no-recurse-submodules"];
    let start;
    match remote {
        Some(remote) => {
            start = format!("refs/remotes/{remote}/{name}");
            args.extend(["--track", "-c", name, &start]);
        }
        None => args.push(name),
    }
    repo.write(&args, None)?.check()?;
    Ok(())
}

/// Start a new branch from the current commit and switch to it.
pub fn create(repo: &Repo, name: &str) -> Result<()> {
    let name = name.trim();
    if !repo.read(&["check-ref-format", "--branch", name])?.ok || name.starts_with('-') || name.starts_with('@') {
        return Err("A branch name can't contain spaces or any of ~ ^ : ? * [ \\, start with - or @, or end with a dot or slash.".into());
    }
    repo.write(&["switch", "-q", "--no-recurse-submodules", "-c", name], None)?.check()?;
    Ok(())
}

/// Delete a branch, unless that would lose commits.
pub fn delete(repo: &Repo, name: &str) -> Result<()> {
    repo.write(&["branch", "-q", "-d", "--", name], None)?.check()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    fn names(t: &TestRepo) -> Vec<(String, Option<String>)> {
        let mut all: Vec<_> = branches(&t.repo()).unwrap().into_iter().map(|b| (b.name, b.remote)).collect();
        all.sort();
        all
    }

    #[test]
    fn switches_between_branches_here_and_on_a_remote() {
        let t = TestRepo::with_remote();
        t.git(&["switch", "-qc", "draft/two"]);
        t.commit("two.tex", "x");
        t.git(&["push", "-q", "origin", "draft/two"]);
        t.git(&["switch", "-q", "main"]);
        t.git(&["branch", "-qD", "draft/two"]);
        t.git(&["remote", "set-head", "origin", "main"]);
        assert_eq!(names(&t), [("draft/two".into(), Some("origin".into())), ("main".into(), None)]);

        switch(&t.repo(), "draft/two", Some("origin")).unwrap();
        assert!(t.root.join("two.tex").exists());
        assert_eq!(t.git(&["rev-parse", "--abbrev-ref", "@{u}"]).trim(), "origin/draft/two");
        assert_eq!(names(&t), [("draft/two".into(), None), ("main".into(), None)]);
        assert!(switch(&t.repo(), "nowhere", None).is_err());
    }

    #[test]
    fn switching_never_overwrites_uncommitted_work() {
        let t = TestRepo::new();
        t.commit("a.tex", "one\n");
        create(&t.repo(), "other").unwrap();
        t.commit("a.tex", "two\n");
        t.write("a.tex", "unsaved\n");
        let e = switch(&t.repo(), "main", None).unwrap_err();
        assert!(e.message.contains("Commit"), "{e:?}");
        assert_eq!(std::fs::read_to_string(t.root.join("a.tex")).unwrap(), "unsaved\n");
    }

    #[test]
    fn creates_and_deletes_without_losing_commits() {
        let t = TestRepo::new();
        t.commit("a.tex", "one\n");
        for bad in ["", "two words", "-d", "a..b", "@{-1}", "x."] {
            assert!(create(&t.repo(), bad).is_err(), "{bad}");
        }
        create(&t.repo(), "idea").unwrap();
        t.commit("b.tex", "x");
        t.git(&["switch", "-q", "main"]);
        assert!(delete(&t.repo(), "idea").unwrap_err().message.contains("commits"));
        t.git(&["merge", "-q", "idea"]);
        delete(&t.repo(), "idea").unwrap();
        assert_eq!(names(&t), [("main".into(), None)]);
    }
}
