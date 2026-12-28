//! Choosing what goes into a commit, and making it.

use super::run::{Repo, Result};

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

pub fn commit(repo: &Repo, message: &str) -> Result<()> {
    if message.trim().is_empty() {
        return Err("Describe the change before committing.".into());
    }
    repo.write(&["commit", "-q", "--cleanup=whitespace", "-F", "-"], Some(message.as_bytes()))?.check()?;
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
        commit(&t.repo(), "First\n\n# not a comment").unwrap();
        assert_eq!(t.git(&["ls-files"]), "a.tex\nc.tex\n");
        assert_eq!(t.git(&["log", "--format=%B"]).trim(), "First\n\n# not a comment");

        std::fs::remove_file(t.root.join("a.tex")).unwrap();
        stage(&t.repo(), &paths(&["a.tex"])).unwrap();
        stage(&t.repo(), &[]).unwrap();
        commit(&t.repo(), "Second").unwrap();
        assert_eq!(t.git(&["ls-files"]), "c.tex\n");
        assert!(commit(&t.repo(), " \n").is_err());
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
        let e = commit(&t.repo(), "x").unwrap_err();
        assert!(e.message.contains("Spelling is wrong"), "{e:?}");
    }
}
