//! Choosing what goes into a commit, and making it.

use std::path::Path;
use std::sync::atomic::AtomicBool;

use super::merge;
use super::run::{GitError, Repo, Result};

/// Null-separated paths for `--pathspec-from-file`, so any number fits.
fn list(paths: &[String]) -> Vec<u8> {
    paths.join("\0").into_bytes()
}

/// Paths here are relative to the repository's top folder.
pub fn stage(repo: &Repo, paths: &[String]) -> Result<()> {
    if paths.is_empty() {
        return Ok(()); // An empty list would mean every file.
    }
    repo.write(&["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], Some(&list(paths)))?.check()?;
    Ok(())
}

pub fn unstage(repo: &Repo, paths: &[String]) -> Result<()> {
    if paths.is_empty() {
        return Ok(());
    }
    repo.write(&["reset", "-q", "--pathspec-from-file=-", "--pathspec-file-nul"], Some(&list(paths)))?.check()?;
    Ok(())
}

fn in_last_commit(repo: &Repo, path: &str) -> Result<bool> {
    // It fails if there is no commit at all.
    let found = repo.read(&["ls-tree", "--name-only", "--full-tree", "HEAD", "--", path])?;
    Ok(found.ok && !found.stdout.is_empty())
}

/// Bring a file back to the last commit, or take it away if it is new. `keep` gets what is there
/// now, and what is staged if that differs from both; if it fails nothing changes. `top` is the
/// repository's folder, and `from` the earlier path of a renamed file.
pub fn discard(repo: &Repo, top: &Path, path: &str, from: Option<&str>, keep: impl Fn(&Path) -> std::result::Result<(), String>) -> Result<()> {
    if merge::state(repo, None)?.is_some() {
        return Err("Finish or stop the merge first.".into());
    }
    let there = |path: &str| top.join(path).symlink_metadata().ok();
    if there(path).is_some_and(|m| m.is_dir()) {
        return Err(format!("{path} is a folder now.").into());
    }
    // Git would silently remove a file, or a link, that has the name of a folder it needs.
    for p in [Some(path), from].into_iter().flatten() {
        let above = Path::new(p).ancestors().skip(1).filter(|a| !a.as_os_str().is_empty());
        if let Some(way) = above.filter(|a| top.join(a).symlink_metadata().is_ok_and(|m| !m.is_dir())).last() {
            return Err(format!("{} isn't a folder any more, so {p} can't be there. Rename it first.", way.display()).into());
        }
    }
    if let Some(from) = from.filter(|f| there(f).is_some()) {
        return Err(format!("There is another {from} by now, which would be replaced. Rename one of them first.").into());
    }
    let mut back = vec![];
    for p in [Some(path), from].into_iter().flatten() {
        if in_last_commit(repo, p)? {
            back.push(p.to_string());
        }
    }
    let blob = |name: String| Ok::<_, GitError>(Some(repo.read(&["cat-file", "blob", &name])?).filter(|o| o.ok).map(|o| o.stdout));
    let staged = blob(format!(":{path}"))?;
    let same_on_disk = staged.is_some() && std::fs::read(top.join(path)).ok() == staged;
    let mut kept = false;
    if let Some(text) = staged.filter(|_| !same_on_disk)
        && blob(format!("HEAD:{}", from.unwrap_or(path)))?.as_ref() != Some(&text)
    {
        keep_staged(top, path, &text, &keep)?;
        kept = true;
    }
    if there(path).is_some() {
        keep(&top.join(path))?;
        kept = true;
    }
    let restore = || -> Result<()> {
        unstage(repo, &[Some(path), from].into_iter().flatten().map(String::from).collect::<Vec<_>>())?;
        if !back.is_empty() {
            repo.write(&["checkout", "-q", "HEAD", "--pathspec-from-file=-", "--pathspec-file-nul"], Some(&list(&back)))?.check()?;
        }
        Ok(())
    };
    restore().map_err(|e| if kept { GitError { message: format!("{} Your version of {path} is in the trash.", e.message), ..e } } else { e })
}

/// What was ticked for the commit is nowhere on disk, so it gets a file first.
fn keep_staged(top: &Path, path: &str, text: &[u8], keep: &impl Fn(&Path) -> std::result::Result<(), String>) -> Result<()> {
    let fault = |e: std::io::Error| format!("Your ticked changes couldn't be kept, so nothing was discarded. {e}");
    // On the same disk, as each has its own trash. The name keeps it out of the lists of files.
    let folder = tempfile::Builder::new().prefix(".meranti-save-").tempdir_in(top).map_err(fault)?;
    let file = folder.path().join(format!("ticked {}", path.rsplit('/').next().unwrap_or(path)));
    std::fs::write(&file, text).map_err(fault)?;
    Ok(keep(&file)?)
}

/// Stage `content` as the whole text of a file, whatever is on disk. If the
/// staged text is no longer `expected`, does nothing and returns `false`.
pub fn stage_text(repo: &Repo, path: &str, expected: &str, content: &str) -> Result<bool> {
    let entry = repo.read(&["ls-files", "-s", "-z", "--", path])?.check()?.text();
    let mut fields = entry.split([' ', '\t']);
    let (Some(mode), Some(id), Some("0")) = (fields.next(), fields.next(), fields.next()) else {
        return Ok(false);
    };
    if repo.read(&["cat-file", "blob", id])?.check()?.stdout != expected.as_bytes() {
        return Ok(false);
    }
    let new = repo.write(&["hash-object", "-w", "--stdin"], Some(content.as_bytes()))?.check()?.text();
    repo.write(&["update-index", "--cacheinfo", &format!("{mode},{},{path}", new.trim())], None)?.check()?;
    Ok(true)
}

/// Hooks may take long, so this can be stopped.
pub fn commit(repo: &Repo, message: &str, cancel: &AtomicBool) -> Result<()> {
    if message.trim().is_empty() {
        return Err("Describe the change before committing.".into());
    }
    repo.write_until(&["commit", "-q", "--cleanup=whitespace", "-F", "-"], Some(message.as_bytes()), cancel)?.check()?;
    Ok(())
}

pub fn set_identity(repo: &Repo, name: &str, email: &str) -> Result<()> {
    let (name, email) = (name.trim(), email.trim());
    if name.is_empty() || email.is_empty() || name.starts_with('-') || email.starts_with('-') {
        return Err("Enter both a name and an email.".into());
    }
    repo.write(&["config", "--local", "user.name", name], None)?.check()?;
    repo.write(&["config", "--local", "user.email", email], None)?.check()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    static GO: AtomicBool = AtomicBool::new(false);

    fn paths(p: &[&str]) -> Vec<String> {
        p.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn commits_exactly_the_chosen_files() {
        let t = TestRepo::new();
        for f in ["a.tex", "b *.tex", "c.tex"] {
            t.write(f, "one\n");
        }
        // No commit yet, which some git commands treat differently.
        stage(&t.repo(), &paths(&["a.tex", "b *.tex", "c.tex"])).unwrap();
        unstage(&t.repo(), &paths(&["b *.tex"])).unwrap();
        commit(&t.repo(), "First\n\n# not a comment", &GO).unwrap();
        assert_eq!(t.git(&["ls-files"]), "a.tex\nc.tex\n");
        assert_eq!(t.git(&["log", "--format=%B"]).trim(), "First\n\n# not a comment");

        std::fs::remove_file(t.root.join("a.tex")).unwrap();
        stage(&t.repo(), &paths(&["a.tex"])).unwrap();
        stage(&t.repo(), &[]).unwrap();
        commit(&t.repo(), "Second", &GO).unwrap();
        assert_eq!(t.git(&["ls-files"]), "c.tex\n");
        assert!(commit(&t.repo(), " \n", &GO).is_err());
    }

    #[test]
    fn discarding_keeps_a_copy_and_touches_nothing_else() {
        use std::cell::RefCell;
        let t = TestRepo::new();
        let read = |path: &str| std::fs::read_to_string(t.root.join(path)).ok();
        let kept = RefCell::new(vec![]);
        let keep = |file: &Path| {
            kept.borrow_mut().push(std::fs::read_to_string(file).unwrap());
            std::fs::remove_file(file).map_err(|e| e.to_string())
        };
        // Before the first commit everything is new.
        t.write("early.tex", "early\n");
        t.git(&["add", "early.tex"]);
        discard(&t.repo(), &t.root, "early.tex", None, keep).unwrap();
        assert_eq!((read("early.tex"), t.git(&["ls-files"])), (None, String::new()));

        for f in ["a *.tex", "a b.tex", "gone.tex", "old.tex"] {
            t.commit(f, &format!("{f}, line one\nline two\nline three\n"));
        }
        t.write("a *.tex", "staged\n");
        t.git(&["add", "a *.tex"]);
        t.write("a *.tex", "mine\n");
        t.write("a b.tex", "other\n");
        std::fs::remove_file(t.root.join("gone.tex")).unwrap();
        t.git(&["mv", "old.tex", "new.tex"]);
        t.write("unknown.tex", "unknown\n");

        let fails = discard(&t.repo(), &t.root, "a *.tex", None, |_| Err("no trash".into())).unwrap_err();
        assert_eq!((fails.message.as_str(), read("a *.tex").unwrap().as_str()), ("no trash", "mine\n"));
        discard(&t.repo(), &t.root, "a *.tex", None, keep).unwrap();
        discard(&t.repo(), &t.root, "gone.tex", None, keep).unwrap();
        discard(&t.repo(), &t.root, "new.tex", Some("old.tex"), keep).unwrap();
        discard(&t.repo(), &t.root, "unknown.tex", None, keep).unwrap();
        assert!(read("a *.tex").unwrap().starts_with("a *.tex, line one"));
        assert!(read("gone.tex").is_some() && read("old.tex").is_some());
        assert_eq!((read("new.tex"), read("unknown.tex")), (None, None));
        // A star in a name isn't a pattern.
        assert_eq!(read("a b.tex").unwrap(), "other\n");
        assert_eq!(t.git(&["status", "--porcelain"]).trim(), "M \"a b.tex\"");
        // What was only staged is kept too.
        assert_eq!(kept.borrow()[1..3], ["staged\n", "mine\n"]);
        assert_eq!(kept.borrow().len(), 5);
        t.write("new.tex", "ticked\n");
        t.git(&["add", "new.tex"]);
        std::fs::remove_file(t.root.join("new.tex")).unwrap();
        discard(&t.repo(), &t.root, "new.tex", None, keep).unwrap();
        assert_eq!(kept.borrow().last().unwrap(), "ticked\n");
        assert!(std::fs::read_dir(&t.root).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".meranti-save-")));

        // A failure after that says where the text is.
        t.write(".git/index.lock", "");
        t.write("a *.tex", "mine\n");
        let fails = discard(&t.repo(), &t.root, "a *.tex", None, keep).unwrap_err();
        assert!(fails.message.ends_with("Your version of a *.tex is in the trash."), "{fails:?}");
        std::fs::remove_file(t.root.join(".git/index.lock")).unwrap();
        discard(&t.repo(), &t.root, "a *.tex", None, keep).unwrap();

        // Something else took the name of its folder.
        t.commit("figs/x.tex", "x\n");
        std::fs::rename(t.root.join("figs"), t.root.join("pics")).unwrap();
        t.write("figs", "precious\n");
        assert!(discard(&t.repo(), &t.root, "figs/x.tex", None, keep).is_err());
        assert_eq!(read("figs").unwrap(), "precious\n");
        std::fs::remove_file(t.root.join("figs")).unwrap();
        std::os::unix::fs::symlink("pics", t.root.join("figs")).unwrap();
        assert!(discard(&t.repo(), &t.root, "figs/x.tex", None, keep).is_err());
        assert_eq!(read("pics/x.tex").unwrap(), "x\n");

        // Something else has the old name by now.
        t.git(&["mv", "old.tex", "new.tex"]);
        t.write("old.tex", "precious\n");
        assert!(discard(&t.repo(), &t.root, "new.tex", Some("old.tex"), keep).is_err());
        assert_eq!(read("old.tex").unwrap(), "precious\n");
    }

    #[test]
    fn stages_part_of_a_file() {
        let t = TestRepo::new();
        t.write("tool.sh", "one\ntwo\n");
        t.git(&["add", "."]);
        t.git(&["update-index", "--chmod=+x", "tool.sh"]);
        t.git(&["commit", "-qm", "x"]);
        t.write("tool.sh", "ONE\nTWO\n");
        assert!(!stage_text(&t.repo(), "tool.sh", "something else", "x").unwrap());
        assert!(stage_text(&t.repo(), "tool.sh", "one\ntwo\n", "ONE\ntwo\n").unwrap());
        assert_eq!(t.git(&["show", ":tool.sh"]), "ONE\ntwo\n");
        assert!(t.git(&["ls-files", "-s"]).starts_with("100755"));
        assert_eq!(std::fs::read_to_string(t.root.join("tool.sh")).unwrap(), "ONE\nTWO\n");
        t.write("unknown.tex", "x");
        assert!(!stage_text(&t.repo(), "unknown.tex", "", "x").unwrap());
    }

    #[test]
    fn a_failing_hook_explains_itself() {
        use std::os::unix::fs::PermissionsExt;
        let t = TestRepo::new();
        t.write(".git/hooks/pre-commit", "#!/bin/sh\necho Spelling is wrong >&2\nexit 1\n");
        std::fs::set_permissions(t.root.join(".git/hooks/pre-commit"), std::fs::Permissions::from_mode(0o755)).unwrap();
        t.write("a.tex", "x");
        t.repo().allow(&t.allowed(), true).unwrap();
        stage(&t.repo(), &paths(&["a.tex"])).unwrap();
        let e = commit(&t.repo(), "x", &GO).unwrap_err();
        assert!(e.message.contains("Spelling is wrong"), "{e:?}");
    }
}
