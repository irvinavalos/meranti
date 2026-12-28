//! Fetching, pulling and pushing. Never forces, never leaves a half-done merge.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use serde::Serialize;

use super::run::{Repo, Result, explain};

/// The current branch and where it is pushed to and pulled from.
struct Tracking {
    branch: String,
    /// Remote and full branch name there, if the branch has an upstream.
    upstream: Option<(String, String)>,
}

fn tracking(repo: &Repo) -> Result<Tracking> {
    let head = repo.read(&["symbolic-ref", "-q", "--short", "HEAD"])?;
    if !head.ok {
        return Err("No branch is checked out. Switch to a branch first.".into());
    }
    let branch = head.text().trim().to_string();
    let get = |name: &str| repo.setting(&format!("branch.{branch}.{name}")).map(String::from);
    // "." means it follows another branch in this repository.
    let upstream = get("remote").filter(|r| r != ".").zip(get("merge"));
    Ok(Tracking { branch, upstream })
}

/// The remote to use when the branch doesn't say.
fn usual_remote(repo: &Repo) -> Result<String> {
    let mut remotes = repo.remotes();
    match remotes.len() {
        0 => Err("This project has no remote to share it with yet.".into()),
        1 => Ok(remotes.remove(0)),
        _ if remotes.iter().any(|r| r == "origin") => Ok("origin".into()),
        _ => Err("This project has several remotes and none is called origin. Push this branch once with git in a terminal to choose one.".into()),
    }
}

/// Whether a remote is a folder that may have come with the project. Pushing
/// to a folder runs that folder's own hooks.
pub fn comes_along(top: &Path, url: &str) -> bool {
    let path = match url.strip_prefix("file://") {
        Some(path) => path,
        None => {
            let host = url.split('/').next().unwrap_or_default().contains(':');
            if host {
                return false;
            }
            url
        }
    };
    let real = |p: PathBuf| p.canonicalize().unwrap_or(p);
    !path.starts_with('/') || real(path.into()).starts_with(real(top.into()))
}

pub fn fetch(repo: &Repo, cancel: &AtomicBool) -> Result<()> {
    let remote = match tracking(repo).ok().and_then(|t| t.upstream) {
        Some((remote, _)) => remote,
        None => usual_remote(repo)?,
    };
    repo.write_until(&["fetch", "-q", "--no-recurse-submodules", "--", &remote], None, cancel)?.check()?;
    Ok(())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Pulled {
    Nothing,
    Updated,
}

/// Bring in what was fetched: move forward, or merge if both sides have new
/// commits. A merge that would conflict isn't started.
pub fn merge_upstream(repo: &Repo) -> Result<Pulled> {
    let known = repo.read(&["rev-parse", "--verify", "-q", "@{upstream}"])?;
    if !known.ok {
        return Err("This branch isn't on the remote, so there is nothing to pull.".into());
    }
    let theirs = known.text().trim().to_string();
    let contains = |a: &str, b: &str| Ok::<_, super::run::GitError>(repo.read(&["merge-base", "--is-ancestor", a, b])?.ok);
    let head = repo.read(&["rev-parse", "--verify", "-q", "HEAD"])?.ok;
    if head && contains(&theirs, "HEAD")? {
        return Ok(Pulled::Nothing);
    }
    let forward = !head || contains("HEAD", &theirs)?;
    if !forward {
        let trial = repo.write(&["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "HEAD", &theirs], None)?;
        let text = trial.text();
        // The first field is the merged tree, the rest are files in conflict.
        let files: Vec<_> = text.split('\0').skip(1).filter(|f| !f.is_empty()).collect();
        if !trial.ok && !files.is_empty() {
            return Err(format!(
                "You and the remote changed the same places in {}. Underleaf can't combine those yet, so nothing was changed.",
                files.join(", ")
            )
            .into());
        }
        trial.check()?;
    }
    let name = repo.read(&["rev-parse", "--abbrev-ref", "@{upstream}"])?.text();
    let message = format!("Merge {}", name.trim());
    let merging = || repo.git_dir.join("MERGE_HEAD").exists();
    let already = merging();
    let how = if forward { "--ff-only" } else { "--ff" };
    let done = repo.write(&["merge", "-q", how, "--commit", "--no-squash", "--no-stat", "--no-autostash", "-m", &message, &theirs], None)?;
    if !done.ok && !already && merging() {
        // For example a hook that said no. Go back to where we were.
        repo.write(&["merge", "--abort"], None)?.check()?;
    }
    done.check()?;
    Ok(Pulled::Updated)
}

pub fn push(repo: &Repo, cancel: &AtomicBool) -> Result<()> {
    let Tracking { branch, upstream } = tracking(repo)?;
    if !repo.read(&["rev-parse", "--verify", "-q", "HEAD"])?.ok {
        return Err("There is nothing to push yet. Commit something first.".into());
    }
    let own = |key: &str| repo.setting(key).map(String::from);
    // People who push to their own fork set one of these.
    let elsewhere = own(&format!("branch.{branch}.pushremote")).or_else(|| own("remote.pushdefault"));
    let here = format!("refs/heads/{branch}");
    let (remote, there, follow) = match (upstream, elsewhere) {
        (Some((from, _)), Some(to)) if from != to => (to, here.clone(), false),
        (Some((remote, there)), _) => (remote, there, false),
        (None, to) => (to.map_or_else(|| usual_remote(repo), Ok)?, here.clone(), true),
    };
    if !repo.allowed || repo.programs.is_empty() {
        let urls = repo.read(&["remote", "get-url", "--push", "--all", "--", &remote])?.check()?.text();
        if urls.lines().any(|url| comes_along(&repo.top, url)) {
            return Err("The remote is a folder that belongs to this project, and pushing would run that folder's own programs.".into());
        }
    }
    let refs = format!("{here}:{there}");
    let mut args = vec!["push", "-q", "--no-recurse-submodules"];
    if follow {
        args.push("-u");
    }
    args.extend(["--", &remote, &refs]);
    let done = repo.write_until(&args, None, cancel)?;
    if !done.ok && done.stderr.contains("[rejected]") {
        let mut e = explain(&done.stderr);
        e.message = "The remote has commits that you don't have yet. Pull first, then push again.".into();
        return Err(e);
    }
    done.check()?;
    Ok(())
}

/// Connect the project to an online repository, or correct its address.
pub fn set_remote(repo: &Repo, url: &str) -> Result<()> {
    let url = url.trim();
    if url.is_empty() || url.starts_with('-') || url.contains(char::is_whitespace) {
        return Err("Enter the address of the online repository.".into());
    }
    if repo.remotes().is_empty() {
        repo.write(&["remote", "add", "--", "origin", url], None)?.check()?;
    } else {
        repo.write(&["remote", "set-url", "--", &usual_remote(repo)?, url], None)?.check()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    static GO: AtomicBool = AtomicBool::new(false);

    /// Someone else's clone, which pushes `content` to `a.tex` or a new file.
    fn colleague(t: &TestRepo, path: &str, content: &str) {
        let clone = t.root.with_file_name("colleague");
        let at = clone.to_str().unwrap().to_string();
        if !clone.exists() {
            t.git(&["clone", "-q", &t.remote(), &at]);
        }
        std::fs::write(clone.join(path), content).unwrap();
        for args in [&["add", "."][..], &["commit", "-qm", "theirs"], &["push", "-q"]] {
            t.git(&[&["-C", &at], args].concat());
        }
    }

    fn read(t: &TestRepo, path: &str) -> String {
        std::fs::read_to_string(t.root.join(path)).unwrap()
    }

    #[test]
    fn first_push_creates_the_branch_and_follows_it() {
        let t = TestRepo::with_remote();
        t.git(&["switch", "-qc", "new"]);
        t.commit("b.tex", "x");
        push(&t.repo(), &GO).unwrap();
        assert_eq!(t.git(&["rev-parse", "@{u}"]), t.git(&["rev-parse", "HEAD"]));
    }

    #[test]
    fn pulls_forward_and_merges_what_does_not_conflict() {
        let t = TestRepo::with_remote();
        colleague(&t, "a.tex", "one\ntheirs\n");
        fetch(&t.repo(), &GO).unwrap();
        assert_eq!(merge_upstream(&t.repo()).unwrap(), Pulled::Updated);
        assert_eq!(read(&t, "a.tex"), "one\ntheirs\n");
        assert_eq!(merge_upstream(&t.repo()).unwrap(), Pulled::Nothing);

        colleague(&t, "b.tex", "theirs");
        t.commit("c.tex", "mine");
        let e = push(&t.repo(), &GO).unwrap_err();
        assert!(e.message.contains("Pull first"), "{e:?}");
        fetch(&t.repo(), &GO).unwrap();
        merge_upstream(&t.repo()).unwrap();
        assert_eq!((read(&t, "b.tex"), read(&t, "c.tex")), ("theirs".into(), "mine".into()));
        assert_eq!(t.git(&["log", "-1", "--format=%s"]), "Merge origin/main\n");
        push(&t.repo(), &GO).unwrap();
    }

    #[test]
    fn a_pull_that_would_conflict_changes_nothing() {
        let t = TestRepo::with_remote();
        colleague(&t, "a.tex", "theirs\n");
        t.commit("a.tex", "mine\n");
        t.write("notes.tex", "not committed");
        fetch(&t.repo(), &GO).unwrap();
        let before = t.git(&["rev-parse", "HEAD"]);
        let e = merge_upstream(&t.repo()).unwrap_err();
        assert!(e.message.contains("a.tex"), "{e:?}");
        assert_eq!((t.git(&["rev-parse", "HEAD"]), read(&t, "a.tex")), (before, "mine\n".into()));
        assert_eq!(t.git(&["status", "--porcelain"]), "?? notes.tex\n");
    }

    #[test]
    fn a_pull_never_overwrites_uncommitted_work() {
        let t = TestRepo::with_remote();
        colleague(&t, "a.tex", "theirs\n");
        t.write("a.tex", "not committed\n");
        fetch(&t.repo(), &GO).unwrap();
        let e = merge_upstream(&t.repo()).unwrap_err();
        assert!(e.message.contains("Commit"), "{e:?}");
        assert_eq!(read(&t, "a.tex"), "not committed\n");
    }

    #[test]
    fn connection_problems_are_explained() {
        let t = TestRepo::with_remote();
        t.git(&["remote", "set-url", "origin", "https://nowhere.invalid/x.git"]);
        assert!(fetch(&t.repo(), &GO).unwrap_err().message.contains("internet"));
        t.git(&["remote", "remove", "origin"]);
        assert!(push(&t.repo(), &GO).unwrap_err().message.contains("no remote"));
        assert!(set_remote(&t.repo(), "--upload-pack=x").is_err());
        set_remote(&t.repo(), "/a/typo").unwrap();
        assert!(push(&t.repo(), &GO).unwrap_err().message.contains("no repository"));
        set_remote(&t.repo(), &t.remote()).unwrap();
        push(&t.repo(), &GO).unwrap();
    }

    #[test]
    fn a_remote_that_came_with_the_project_is_not_pushed_to() {
        let t = TestRepo::with_remote();
        t.git(&["init", "-q", "--bare", "inner.git"]);
        for url in ["inner.git", "../remote.git", t.root.join("inner.git").to_str().unwrap()] {
            t.git(&["remote", "set-url", "origin", url]);
            assert!(push(&t.repo(), &GO).is_err(), "{url}");
        }
        // Hidden behind a rewrite, which the list of programs doesn't show.
        t.git(&["remote", "set-url", "origin", "https://example.org/x"]);
        t.git(&["config", &format!("url.{}.insteadOf", t.root.join("inner.git").display()), "https://example.org/x"]);
        assert!(push(&t.repo(), &GO).unwrap_err().message.contains("belongs to this project"));

        t.git(&["remote", "set-url", "origin", "../remote.git"]);
        t.repo().allow(&t.allowed(), true).unwrap();
        t.commit("b.tex", "x");
        push(&t.repo(), &GO).unwrap();
        assert!(!comes_along(&t.root, "git@github.com:me/x.git"));
        assert!(!comes_along(&t.root, "https://github.com/me/x"));
    }
}
