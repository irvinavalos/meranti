//! Running the system `git`, without letting a project run its own programs.
//!
//! A repository can name programs for git to start: hooks, filters, credential
//! helpers and more, even during `git status`. Your own (global) settings are
//! trusted; the ones that came with the project are switched off until you
//! allow them. See `docs/decisions.md`.

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde::Serialize;

/// What went wrong in plain words, with git's own output behind it.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct GitError {
    pub message: String,
    pub detail: Option<String>,
}

impl From<String> for GitError {
    fn from(message: String) -> Self {
        GitError { message, detail: None }
    }
}

impl From<&str> for GitError {
    fn from(message: &str) -> Self {
        message.to_string().into()
    }
}

pub type Result<T> = std::result::Result<T, GitError>;

pub struct Output {
    pub ok: bool,
    pub stdout: Vec<u8>,
    pub stderr: String,
}

impl Output {
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.stdout).into_owned()
    }

    /// Turn a failure into an error that says what to do.
    pub fn check(self) -> Result<Output> {
        if self.ok { Ok(self) } else { Err(explain(&format!("{}{}", self.stderr, self.text()))) }
    }
}

/// Known git failures in plain words; anything else shows git's last line.
pub fn explain(output: &str) -> GitError {
    const KNOWN: &[(&[&str], &str)] = &[
        (&["detected dubious ownership"], "This repository belongs to another user of this computer, so git won't open it."),
        (&["index.lock"], "Another git program is using this repository. Wait for it to finish, then try again."),
        (&["Please tell me who you are", "empty ident name", "unable to auto-detect email"], "Git doesn't know your name and email yet."),
        (&["would be overwritten by checkout", "untracked working tree files would be"], "You have uncommitted changes in files that are different there. Commit them first."),
        (&["would be overwritten by merge"], "You have uncommitted changes in files that the other side also changed, or changes ticked for the next commit. Commit them first, then try again."),
        (&["could not read Username", "could not read Password", "Authentication failed", "HTTP Basic: Access denied", "Invalid username or"], "The server wants a login, and git has none saved for it. Sign in once in a terminal, for example with `gh auth login` for GitHub."),
        (&["Permission denied (publickey", "Too many authentication failures"], "The server didn't accept your SSH key. Check that the key is added to your account there, and that it is unlocked (`ssh-add`)."),
        (&["Host key verification failed"], "This computer hasn't connected to that server before, or its identity changed. Connect once with ssh in a terminal to check it."),
        (&["Could not resolve host", "Could not resolve hostname", "Failed to connect", "Network is unreachable", "Connection timed out", "Connection refused"], "Couldn't reach the server. Check your internet connection and try again; your commits are safe on this computer."),
        (&["Repository not found", "does not appear to be a git repository", "repository not found"], "There is no repository at the remote's address, or you don't have access to it."),
        (&["returned error: 403", "denied to"], "You don't have permission to change that repository."),
        (&["[remote rejected]"], "The server refused the push. It may protect this branch; see the details."),
        (&["while merging", "while rebasing", "while cherry-picking", "while reverting", "in the middle of", "have not concluded your", "you need to resolve your current index"], "Something else is unfinished in this repository. Finish or abort it first, in the Git tab."),
        (&["refusing to merge unrelated histories"], "These two have no commit in common, so they can't be combined."),
        (&["not fully merged"], "This branch has commits that aren't in any other branch, so it was kept."),
        (&["gpg failed to sign", "failed to write commit object"], "The commit couldn't be signed. Check your signing key, or turn off commit signing in git's settings."),
    ];
    let detail = output.trim();
    let message = KNOWN
        .iter()
        .find(|(signs, _)| signs.iter().any(|s| detail.contains(s)))
        .map(|(_, m)| m.to_string())
        .unwrap_or_else(|| {
            let line = detail
                .lines()
                .find(|l| l.starts_with("fatal: ") || l.starts_with("error: "))
                .or(detail.lines().last())
                .unwrap_or("no explanation given");
            format!("Git failed: {}", line.trim_start_matches("fatal: ").trim_start_matches("error: "))
        });
    GitError { message, detail: (!detail.is_empty()).then(|| detail.to_string()) }
}

#[cfg(test)]
thread_local! {
    /// Stands in for the user's own git settings, which tests must not read.
    pub static GLOBAL_CONFIG: std::cell::RefCell<PathBuf> = std::cell::RefCell::new("/dev/null".into());
}

/// `git` that never waits for a terminal and never looks at another repository.
fn git(dir: &Path) -> Command {
    let mut cmd = crate::outside::command("git");
    cmd.current_dir(dir);
    for var in [
        "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR",
        "GIT_NAMESPACE", "GIT_PREFIX", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GPG_TTY", "LANGUAGE",
    ] {
        cmd.env_remove(var);
    }
    cmd.env("LC_ALL", "C.UTF-8")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .env("GIT_PAGER", "cat")
        .env("GIT_LITERAL_PATHSPECS", "1");
    #[cfg(test)]
    cmd.env("GIT_CONFIG_SYSTEM", "/dev/null")
        .env("GIT_CONFIG_GLOBAL", GLOBAL_CONFIG.with_borrow(|p| p.clone()));
    cmd
}

fn set_config(cmd: &mut Command, config: &[(String, String)]) {
    cmd.env("GIT_CONFIG_COUNT", config.len().to_string());
    for (i, (key, value)) in config.iter().enumerate() {
        cmd.env(format!("GIT_CONFIG_KEY_{i}"), key).env(format!("GIT_CONFIG_VALUE_{i}"), value);
    }
}

fn drain(mut r: impl Read + Send + 'static) -> mpsc::Receiver<Vec<u8>> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut buf = [0; 16384];
        while let Ok(n @ 1..) = r.read(&mut buf) {
            if tx.send(buf[..n].to_vec()).is_err() {
                break;
            }
        }
    });
    rx
}

fn execute(mut cmd: Command, input: Option<&[u8]>, cancel: &AtomicBool) -> Result<Output> {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // SAFETY: setsid is async-signal-safe. Without a terminal, ssh and gpg
        // fail or use a graphical prompt instead of asking where nobody looks.
        unsafe {
            cmd.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
    }
    let mut child = cmd
        .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => "Git isn't installed. Install it, then reopen this project.".to_string(),
            _ => format!("Couldn't start git: {e}"),
        })?;
    if let (Some(mut stdin), Some(input)) = (child.stdin.take(), input) {
        let input = input.to_vec();
        std::thread::spawn(move || {
            let _ = stdin.write_all(&input);
        });
    }
    let out = drain(child.stdout.take().expect("piped"));
    let err = drain(child.stderr.take().expect("piped"));
    let mut asked_to_stop: Option<Instant> = None;
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        if cancel.load(Ordering::SeqCst) {
            // Ask first, so git can remove its lock files.
            let force = asked_to_stop.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(2);
            #[cfg(unix)]
            // SAFETY: plain syscall; the child leads its own session and isn't reaped yet.
            unsafe {
                libc::kill(-(child.id() as i32), if force { libc::SIGKILL } else { libc::SIGTERM });
            }
            #[cfg(not(unix))]
            let _ = (force, child.kill());
        }
        std::thread::sleep(Duration::from_millis(5));
    };
    if asked_to_stop.is_some() {
        return Err("Stopped.".into());
    }
    let stdout: Vec<u8> = out.iter().flatten().collect();
    // A shared ssh connection may keep stderr open long after git is done.
    let mut stderr = vec![];
    while let Ok(part) = err.recv_timeout(Duration::from_millis(500)) {
        stderr.extend(part);
    }
    Ok(Output { ok: status.success(), stdout, stderr: String::from_utf8_lossy(&stderr).into_owned() })
}

struct Setting {
    /// Set by the project's own configuration, not by the user's.
    local: bool,
    key: String,
    value: String,
}

fn parse_config(bytes: &[u8]) -> Vec<Setting> {
    let text = String::from_utf8_lossy(bytes);
    let mut fields = text.split('\0');
    let mut settings = vec![];
    while let (Some(scope), Some(entry)) = (fields.next(), fields.next()) {
        let (key, value) = entry.split_once('\n').unwrap_or((entry, ""));
        settings.push(Setting {
            local: !matches!(scope, "system" | "global"),
            key: key.to_string(),
            value: value.to_string(),
        });
    }
    settings
}

/// If git would start a program because of this setting, the harmless value
/// to use instead. Editors, pagers, aliases and diff tools are missing because
/// `git` above and the flags we pass never use them.
fn harmless(key: &str, value: &str) -> Option<&'static str> {
    let section = key.split('.').next().unwrap_or_default();
    let name = key.rsplit('.').next().unwrap_or_default();
    Some(match (section, name) {
        ("core", "hookspath") => "/dev/null",
        ("core", "sshcommand") => "ssh",
        ("core", "askpass" | "alternaterefscommand" | "gitproxy") => "",
        ("filter", "clean" | "smudge" | "process") => "",
        // Git's ordinary text merge. An empty driver would drop their changes.
        ("merge", "driver") => "git merge-file --marker-size=%L %A %O %B",
        ("hook", "command") => "",
        ("gc", "recentobjectshook") => "",
        ("gpg", "program") => match key {
            "gpg.ssh.program" => "ssh-keygen",
            "gpg.x509.program" => "gpgsm",
            _ => "gpg",
        },
        ("gpg", "defaultkeycommand") => "false",
        // A plain name like `store` is one of git's installed helpers.
        ("credential", "helper") if value.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') => return None,
        ("credential", "helper") => "",
        ("remote", "uploadpack") => "git-upload-pack",
        ("remote", "receivepack") => "git-receive-pack",
        ("remote", "vcs") => "",
        ("protocol", "allow") if value != "never" => "never",
        _ => return None,
    })
}

/// Settings that undo everything `harmless` recognises in the project's own.
fn guard(settings: &[Setting]) -> Vec<(String, String)> {
    let mut config = vec![];
    let mut helpers_reset = false;
    for s in settings.iter().filter(|s| s.local) {
        let Some(neutral) = harmless(&s.key, &s.value) else { continue };
        let set = |key: &str, value: &str| (key.to_string(), value.to_string());
        if s.key.starts_with("credential.") {
            // Helpers add up; an empty one clears the list, then the user's own return.
            config.push(set(&s.key, ""));
            if !helpers_reset {
                helpers_reset = true;
                config.push(set("credential.helper", ""));
            }
            continue;
        }
        if let Some(hook) = s.key.strip_prefix("hook.").and_then(|k| k.strip_suffix(".command")) {
            config.push((format!("hook.{hook}.enabled"), "false".into()));
        }
        let own = settings.iter().rev().find(|o| !o.local && o.key == s.key);
        if own.is_none() && s.key.starts_with("filter.") {
            let filter = s.key.rsplit_once('.').map_or("", |(f, _)| f);
            config.push((format!("{filter}.required"), "false".into()));
        }
        config.push(set(&s.key, own.map_or(neutral, |o| &o.value)));
    }
    if helpers_reset {
        config.extend(
            settings
                .iter()
                .filter(|s| !s.local && s.key.starts_with("credential.") && s.key.ends_with(".helper"))
                .map(|s| (s.key.clone(), s.value.clone())),
        );
    }
    config
}

pub struct Repo {
    /// The repository's top folder.
    pub top: PathBuf,
    /// Path from `top` to the open project: empty or ending in a slash.
    pub prefix: String,
    pub git_dir: PathBuf,
    /// Programs the project itself wants git to run, for showing to the user.
    pub programs: Vec<String>,
    /// Identifies `programs` with their content, so a change asks again.
    fingerprint: String,
    pub allowed: bool,
    settings: Vec<Setting>,
}

/// How a command behaves; `Read` is for anything the user didn't ask for.
#[derive(Clone, Copy, PartialEq)]
enum Mode {
    /// Changes nothing, runs no hooks and doesn't use the network.
    Read,
    Act,
}

/// Commands that an unfinished rebase would run when it goes on.
pub fn rebase_programs(git_dir: &Path) -> Vec<String> {
    let todo = fs::read(git_dir.join("rebase-merge/git-rebase-todo")).unwrap_or_default();
    String::from_utf8_lossy(&todo)
        .lines()
        .filter_map(|l| l.trim_start().split_once(char::is_whitespace))
        .filter(|(word, _)| matches!(*word, "exec" | "x"))
        .map(|(_, command)| format!("rebase step: {command}"))
        .collect()
}

fn is_executable(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::metadata(path).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    path.is_file()
}

static NEVER: AtomicBool = AtomicBool::new(false);

fn quiet() -> Vec<(String, String)> {
    [("core.fsmonitor", "false"), ("safe.bareRepository", "explicit")]
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .to_vec()
}

impl Repo {
    /// The repository `root` is in, or `None`. `allowed` is the file listing
    /// projects whose own programs may run.
    pub fn open(root: &Path, allowed: &Path) -> Result<Option<Repo>> {
        let ask = |dir: &Path, args: &[&str]| {
            let mut cmd = git(dir);
            set_config(&mut cmd, &quiet());
            cmd.args(args);
            execute(cmd, None, &NEVER)
        };
        let place = ask(root, &["rev-parse", "--show-toplevel", "--show-prefix", "--absolute-git-dir"])?;
        if ["not a git repository", "must be run in a work tree", "cannot use bare repository"]
            .iter()
            .any(|s| place.stderr.contains(s))
        {
            return Ok(None);
        }
        let place = place.check()?.text();
        let mut lines = place.lines().map(String::from);
        let mut next = || lines.next().ok_or("Git gave an unexpected answer.");
        let (top, prefix, git_dir) = (PathBuf::from(next()?), next()?, PathBuf::from(next()?));

        let settings = parse_config(&ask(&top, &["config", "--list", "--show-scope", "-z"])?.check()?.stdout);
        if settings.iter().any(|s| s.local && s.key == "core.worktree") {
            // Submodules do this; a project aimed at some other folder must not.
            let back = ask(&top, &["rev-parse", "--absolute-git-dir"])?;
            if !top.join(".git").exists() || back.text().trim_end() != git_dir.to_string_lossy() {
                return Err("This repository's files are set to be in another folder, which Meranti doesn't support.".into());
            }
        }

        let mut programs = vec![];
        let mut contents = String::new();
        for s in settings.iter().filter(|s| s.local) {
            if s.key == "core.hookspath" || harmless(&s.key, &s.value).is_none() {
                continue; // Hooks are listed by name below.
            }
            programs.push(format!("{} = {}", s.key, s.value));
        }
        for s in settings.iter().filter(|s| s.local && s.key.starts_with("remote.")) {
            if (s.key.ends_with(".url") || s.key.ends_with(".pushurl")) && super::remote::comes_along(&top, &s.value) {
                programs.push(format!("hooks of the remote folder {}, when you push", s.value));
            }
        }
        programs.extend(rebase_programs(&git_dir));
        let own_hooks_path = |s: &&Setting| !s.local && s.key == "core.hookspath";
        let project_hooks = settings.iter().any(|s| s.local && s.key == "core.hookspath")
            || !settings.iter().any(|s| own_hooks_path(&s));
        if project_hooks {
            let dir = ask(&top, &["rev-parse", "--git-path", "hooks"])?.check()?.text();
            let mut hooks: Vec<_> = fs::read_dir(top.join(dir.trim_end()))
                .map(|read| read.flatten().map(|e| e.path()).collect())
                .unwrap_or_default();
            hooks.retain(|p| {
                let name = p.file_name().unwrap_or_default().to_string_lossy();
                name.chars().all(|c| c.is_ascii_lowercase() || c == '-') && is_executable(p)
            });
            hooks.sort();
            for path in hooks {
                programs.push(format!("{} hook", path.file_name().unwrap_or_default().to_string_lossy()));
                contents.push_str(&format!("{:?}\n", fs::read(&path).unwrap_or_default()));
            }
        }
        let mut repo = Repo {
            top,
            prefix,
            git_dir,
            programs,
            fingerprint: String::new(),
            allowed: true,
            settings,
        };
        if !repo.programs.is_empty() {
            let all = format!("{}\n{contents}", repo.programs.join("\n"));
            repo.fingerprint = repo.write(&["hash-object", "--stdin"], Some(all.as_bytes()))?.check()?.text().trim().into();
            repo.allowed = read_allowed(allowed).get(&repo.key()) == Some(&repo.fingerprint);
        }
        Ok(Some(repo))
    }

    fn key(&self) -> String {
        self.git_dir.to_string_lossy().into_owned()
    }

    /// Remember whether the project's own programs may run.
    pub fn allow(&self, file: &Path, yes: bool) -> Result<()> {
        let mut all = read_allowed(file);
        if yes {
            all.insert(self.key(), self.fingerprint.clone());
        } else {
            all.remove(&self.key());
        }
        let save = || {
            fs::create_dir_all(file.parent().unwrap_or(file))?;
            crate::project::atomic_write(file, &serde_json::to_vec_pretty(&all)?)
        };
        save().map_err(|e| format!("Couldn't remember this choice: {e}").into())
    }

    fn command(&self, mode: Mode) -> Command {
        let mut cmd = git(&self.top);
        let mut config = quiet();
        if !self.allowed {
            config.extend(guard(&self.settings));
            // Hooks may come from the default folder, without any setting.
            let own = self.settings.iter().rev().find(|s| !s.local && s.key == "core.hookspath");
            config.push(("core.hooksPath".into(), own.map_or("/dev/null".into(), |s| s.value.clone())));
            // Git uses the first proxy it finds, so a later setting can't undo one.
            cmd.env("GIT_PROXY_COMMAND", "").env("GIT_ALLOW_PROTOCOL", "https:http:ssh:file");
        }
        if mode == Mode::Read {
            config.push(("core.hooksPath".into(), "/dev/null".into()));
            cmd.env("GIT_OPTIONAL_LOCKS", "0").env("GIT_NO_LAZY_FETCH", "1");
        }
        set_config(&mut cmd, &config);
        cmd
    }

    /// Look something up. Runs in the repository's top folder, like all calls.
    pub fn read(&self, args: &[&str]) -> Result<Output> {
        let mut cmd = self.command(Mode::Read);
        cmd.args(args);
        execute(cmd, None, &NEVER)
    }

    /// Change the repository, because the user asked for it.
    pub fn write(&self, args: &[&str], input: Option<&[u8]>) -> Result<Output> {
        self.write_until(args, input, &NEVER)
    }

    pub fn write_until(&self, args: &[&str], input: Option<&[u8]>, cancel: &AtomicBool) -> Result<Output> {
        let mut cmd = self.command(Mode::Act);
        cmd.args(args);
        execute(cmd, input, cancel)
    }

    pub fn remotes(&self) -> Vec<String> {
        let mut names: Vec<_> = self
            .settings
            .iter()
            .filter_map(|s| s.key.strip_prefix("remote.")?.strip_suffix(".url").map(String::from))
            .collect();
        names.sort();
        names.dedup();
        names
    }

    /// Last value of a setting, by its lowercase name.
    pub fn setting(&self, key: &str) -> Option<&str> {
        self.settings.iter().rev().find(|s| s.key == key).map(|s| s.value.as_str())
    }
}

/// Make `root` a repository.
pub fn init(root: &Path) -> Result<()> {
    let run = |args: &[&str]| {
        let mut cmd = git(root);
        set_config(&mut cmd, &quiet());
        cmd.args(args);
        execute(cmd, None, &NEVER)
    };
    if run(&["config", "init.defaultBranch"])?.ok {
        run(&["init", "-q"])?.check()?;
    } else {
        run(&["init", "-q", "-b", "main"])?.check()?;
    }
    Ok(())
}

fn read_allowed(file: &Path) -> std::collections::BTreeMap<String, String> {
    fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    /// Every way we know to make plain git run something, planted in one repo.
    fn plant(t: &TestRepo) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let ran = t.dir.path().join("ran");
        let trap = t.dir.path().join("trap");
        fs::write(&trap, format!("#!/bin/sh\necho \"$0 $@\" >> '{}'\ncat\n", ran.display())).unwrap();
        fs::set_permissions(&trap, fs::Permissions::from_mode(0o755)).unwrap();
        let trap = trap.to_str().unwrap();
        for hook in ["pre-commit", "post-index-change", "post-checkout", "commit-msg", "post-commit"] {
            fs::copy(trap, t.root.join(".git/hooks").join(hook)).unwrap();
        }
        for (key, value) in [
            ("core.fsmonitor", trap),
            ("filter.x.clean", trap),
            ("filter.x.smudge", trap),
            ("filter.x.required", "true"),
            ("diff.external", trap),
            ("diff.x.textconv", trap),
            ("diff.x.command", trap),
            ("hook.evil.command", trap),
            ("hook.evil.event", "post-index-change"),
            ("credential.helper", &format!("!{trap}")),
        ] {
            t.git(&["config", "--add", key, value]);
        }
        t.git(&["config", "--add", "hook.evil.event", "pre-commit"]);
        t.write(".git/info/attributes", "*.tex filter=x diff=x\n");
        let _ = fs::remove_file(&ran);
        ran
    }

    #[test]
    fn a_projects_own_programs_never_run_unasked() {
        let t = TestRepo::new();
        t.commit("a.tex", "one\n");
        let ran = plant(&t);
        t.write("a.tex", "two\n");
        let repo = t.repo();
        assert!(!repo.allowed);
        assert!(repo.programs.iter().any(|p| p == "pre-commit hook"), "{:?}", repo.programs);
        repo.read(&["status", "--porcelain"]).unwrap().check().unwrap();
        repo.write(&["add", "a.tex"], None).unwrap().check().unwrap();
        repo.write(&["commit", "-qm", "x"], None).unwrap().check().unwrap();
        repo.write(&["switch", "-qc", "other"], None).unwrap().check().unwrap();
        assert!(!ran.exists(), "ran: {}", fs::read_to_string(&ran).unwrap());
    }

    #[test]
    fn a_submodules_programs_never_run() {
        let t = TestRepo::new();
        t.commit("a.tex", "one\n");
        t.git(&["init", "-q", "sub"]);
        t.git(&["-C", "sub", "commit", "-q", "--allow-empty", "-m", "x"]);
        t.write(".gitmodules", "[submodule \"sub\"]\npath = sub\nurl = ./sub\nignore = none\n");
        t.git(&["-c", "advice.addEmbeddedRepo=false", "add", "."]);
        t.git(&["commit", "-qm", "sub"]);
        t.git(&["branch", "other"]);
        let ran = t.dir.path().join("ran");
        t.git(&["-C", "sub", "config", "core.fsmonitor", &format!("echo x >> '{}'; false", ran.display())]);
        t.write("sub/new.tex", "x");
        t.write("a.tex", "two\n");
        // The trap works: plain git falls into it.
        t.git(&["status"]);
        assert!(ran.exists());
        fs::remove_file(&ran).unwrap();

        let repo = t.repo();
        let mut hit = vec![];
        let mut check = |what: &str| {
            if fs::remove_file(&ran).is_ok() {
                hit.push(what.to_string());
            }
        };
        super::super::status::status(&repo).unwrap();
        check("status");
        use super::super::{branch, commit, diff, history};
        for source in [diff::Source::Unstaged, diff::Source::Staged] {
            diff::diff(&repo, &source, "a.tex", None, &t.root.join("a.tex")).unwrap();
            diff::diff(&repo, &source, "sub", None, &t.root.join("sub")).unwrap();
        }
        check("diff");
        commit::stage(&repo, &["a.tex".into(), "sub".into()]).unwrap();
        check("stage");
        commit::unstage(&repo, &["sub".into()]).unwrap();
        check("unstage");
        commit::commit(&repo, "x", &NEVER).unwrap();
        check("commit");
        branch::switch(&repo, "other", None).unwrap();
        check("switch");
        history::log(&repo, 0).unwrap();
        check("log");
        repo.write(&["merge", "-q", "main"], None).unwrap().check().unwrap();
        check("merge");
        assert!(hit.is_empty(), "ran during: {hit:?}");
    }

    #[test]
    fn allowed_programs_run_until_they_change() {
        let t = TestRepo::new();
        t.commit("a.tex", "one\n");
        let ran = plant(&t);
        t.repo().allow(&t.allowed(), true).unwrap();
        let repo = t.repo();
        assert!(repo.allowed);
        t.write("b.txt", "x");
        repo.write(&["add", "b.txt"], None).unwrap().check().unwrap();
        repo.write(&["commit", "-qm", "x"], None).unwrap().check().unwrap();
        assert!(fs::read_to_string(&ran).unwrap().contains("pre-commit"));

        t.write(".git/hooks/pre-commit", "#!/bin/sh\necho changed\n");
        assert!(!t.repo().allowed);
        t.repo().allow(&t.allowed(), true).unwrap();
        t.repo().allow(&t.allowed(), false).unwrap();
        assert!(!t.repo().allowed);
    }

    #[test]
    fn guarding_keeps_the_users_own_settings() {
        let set = |local, key: &str, value: &str| Setting { local, key: key.into(), value: value.into() };
        let config = guard(&[
            set(false, "credential.https://x.helper", "!mine"),
            set(false, "core.sshcommand", "ssh -i mine"),
            set(true, "core.sshcommand", "evil"),
            set(true, "credential.helper", "!evil"),
            set(true, "merge.x.driver", "evil"),
            set(true, "user.name", "me"),
        ]);
        let find = |k: &str| config.iter().rev().find(|(key, _)| key == k).map(|(_, v)| v.as_str());
        assert_eq!(find("core.sshcommand"), Some("ssh -i mine"));
        assert_eq!(find("credential.helper"), Some(""));
        assert_eq!(config.last().unwrap(), &("credential.https://x.helper".into(), "!mine".into()));
        assert!(find("merge.x.driver").unwrap().starts_with("git merge-file"));
        assert_eq!(find("user.name"), None);
    }

    #[test]
    fn finds_the_repository_around_a_project() {
        let t = TestRepo::new();
        t.write("papers/one/main.tex", "x");
        let repo = Repo::open(&t.root.join("papers/one"), &t.allowed()).unwrap().unwrap();
        assert_eq!((repo.top, repo.prefix.as_str()), (t.root.clone(), "papers/one/"));
        let plain = tempfile::tempdir().unwrap();
        assert!(Repo::open(plain.path(), &t.allowed()).unwrap().is_none());
    }

    #[test]
    fn refuses_a_repository_aimed_at_another_folder() {
        let t = TestRepo::new();
        t.git(&["config", "core.worktree", t.root.parent().unwrap().to_str().unwrap()]);
        assert!(Repo::open(&t.root, &t.allowed()).is_err());
    }

    #[test]
    fn stopping_ends_the_command() {
        let t = TestRepo::new();
        let mut cmd = Command::new("sleep");
        cmd.arg("30").current_dir(&t.root);
        let started = Instant::now();
        assert!(execute(cmd, None, &AtomicBool::new(true)).is_err());
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
