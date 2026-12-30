//! Everyday git, through the system's `git`.

mod branch;
mod commit;
mod diff;
mod history;
mod merge;
mod remote;
mod run;
mod status;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Manager, State};

use crate::project::{self, ProjectState};
use branch::Branch;
use diff::{FileDiff, Source};
use history::{Commit, CommitFile};
use merge::{Drafts, MergeFile, Outcome, Resolution, Started};
use run::{Repo, Result};
use status::GitStatus;

/// Held while changing the repository, so two changes never overlap.
#[derive(Default)]
pub struct GitState {
    writing: Mutex<()>,
    /// Stops the commit, fetch or push that is running.
    cancel: Mutex<Arc<AtomicBool>>,
}

impl GitState {
    fn stoppable(&self) -> Result<Arc<AtomicBool>> {
        let flag = Arc::new(AtomicBool::new(false));
        *self.cancel.lock().map_err(|e| e.to_string())? = flag.clone();
        Ok(flag)
    }
}

fn allowed_file(app: &AppHandle) -> Result<PathBuf> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("allowed-git-programs.json"))
}

fn open(app: &AppHandle, project: &ProjectState) -> Result<Option<Repo>> {
    Repo::open(&project.root()?, &allowed_file(app)?)
}

fn repo(app: &AppHandle, project: &ProjectState) -> Result<Repo> {
    open(app, project)?.ok_or("This project isn't a git repository.".into())
}

/// Check paths from the UI and make them relative to the repository's top folder.
fn in_repo(repo: &Repo, project: &ProjectState, paths: &[String]) -> Result<Vec<String>> {
    let root = project.root()?;
    paths
        .iter()
        .map(|p| {
            project::resolve(&root, p)?;
            Ok(format!("{}{p}", repo.prefix))
        })
        .collect()
}

/// Null if the project isn't in a git repository.
#[tauri::command(async)]
pub fn git_status(app: AppHandle, project: State<'_, ProjectState>) -> Result<Option<GitStatus>> {
    open(&app, &project)?.map(|r| status::status(&r)).transpose()
}

/// Let git run the hooks and other programs that came with this project, or stop it.
#[tauri::command(async)]
pub fn git_allow_programs(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, allow: bool) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    repo(&app, &project)?.allow(&allowed_file(&app)?, allow)
}

#[tauri::command(async)]
pub fn git_init(project: State<'_, ProjectState>) -> Result<()> {
    run::init(&project.root()?)
}

#[tauri::command(async)]
pub fn git_stage(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, paths: Vec<String>) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    let repo = repo(&app, &project)?;
    commit::stage(&repo, &in_repo(&repo, &project, &paths)?)
}

#[tauri::command(async)]
pub fn git_unstage(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, paths: Vec<String>) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    let repo = repo(&app, &project)?;
    commit::unstage(&repo, &in_repo(&repo, &project, &paths)?)
}

/// Bring a file back to the last commit. What it is now goes to the trash.
#[tauri::command(async)]
pub fn git_discard(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, path: String, from: Option<String>) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    let repo = repo(&app, &project)?;
    let file = project::resolve(&project.root()?, &path)?;
    let mut paths = in_repo(&repo, &project, &[Some(path.clone()), from].into_iter().flatten().collect::<Vec<_>>())?.into_iter();
    let path = paths.next().unwrap_or_default();
    // The project may be a folder inside the repository.
    let top = file.ancestors().nth(Path::new(&path).components().count()).ok_or("Invalid path")?;
    let keep = |file: &Path| trash::delete(file).map_err(|e| format!("Couldn't move your version to the trash, so nothing was discarded. {e}"));
    commit::discard(&repo, top, &path, paths.next().as_deref(), keep)
}

/// Stage `content` for a file, for including only some of its changes. False,
/// changing nothing, if its staged text is no longer `expected`.
#[tauri::command(async)]
pub fn git_stage_text(
    app: AppHandle,
    project: State<'_, ProjectState>,
    state: State<'_, GitState>,
    path: String,
    expected: String,
    content: String,
) -> Result<bool> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    let repo = repo(&app, &project)?;
    commit::stage_text(&repo, &in_repo(&repo, &project, &[path])?[0], &expected, &content)
}

#[tauri::command(async)]
pub fn git_commit(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, message: String) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    commit::commit(&repo(&app, &project)?, &message, &*state.stoppable()?)
}

/// Tell git the user's name and email, for this project.
#[tauri::command(async)]
pub fn git_set_identity(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, name: String, email: String) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    commit::set_identity(&repo(&app, &project)?, &name, &email)
}

/// Null if there is no change in the text. `from` is a renamed file's earlier path.
#[tauri::command(async)]
pub fn git_diff(app: AppHandle, project: State<'_, ProjectState>, source: Source, path: String, from: Option<String>) -> Result<Option<FileDiff>> {
    let repo = repo(&app, &project)?;
    let file = project::resolve(&project.root()?, &path)?;
    let from = from.map(|f| in_repo(&repo, &project, &[f])).transpose()?.map(|mut f| f.remove(0));
    diff::diff(&repo, &source, &format!("{}{path}", repo.prefix), from.as_deref(), &file)
}

/// A file's text in the last commit. Null if it isn't in there, or there is no repository.
#[tauri::command(async)]
pub fn git_committed(app: AppHandle, project: State<'_, ProjectState>, path: String) -> Result<Option<String>> {
    let file = project::resolve(&project.root()?, &path)?;
    let Some(repo) = open(&app, &project)? else { return Ok(None) };
    diff::committed(&repo, &format!("{}{path}", repo.prefix), &file)
}

#[tauri::command(async)]
pub fn git_branches(app: AppHandle, project: State<'_, ProjectState>) -> Result<Vec<Branch>> {
    branch::branches(&repo(&app, &project)?)
}

#[tauri::command(async)]
pub fn git_switch(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, name: String, remote: Option<String>) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    branch::switch(&repo(&app, &project)?, &name, remote.as_deref())
}

#[tauri::command(async)]
pub fn git_create_branch(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, name: String) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    branch::create(&repo(&app, &project)?, &name)
}

#[tauri::command(async)]
pub fn git_delete_branch(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, name: String) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    branch::delete(&repo(&app, &project)?, &name)
}

fn drafts(app: &AppHandle) -> Result<Drafts> {
    Ok(Drafts(app.path().app_data_dir().map_err(|e| e.to_string())?.join("merges")))
}

/// Merge another branch into the current one. `remote` is null for a branch that is here.
#[tauri::command(async)]
pub fn git_merge_branch(
    app: AppHandle,
    project: State<'_, ProjectState>,
    state: State<'_, GitState>,
    name: String,
    remote: Option<String>,
) -> Result<Started> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    merge::start_branch(&repo(&app, &project)?, &drafts(&app)?, &name, remote.as_deref())
}

/// The versions of a file in conflict.
#[tauri::command(async)]
pub fn git_merge_open(app: AppHandle, project: State<'_, ProjectState>, path: String) -> Result<MergeFile> {
    let repo = repo(&app, &project)?;
    let file = project::resolve(&project.root()?, &path)?;
    merge::open(&repo, &drafts(&app)?, &format!("{}{path}", repo.prefix), &file)
}

/// Keep a half-resolved file. `key` and `disk` are from `git_merge_open`.
#[tauri::command(async)]
pub fn git_merge_draft(app: AppHandle, key: String, disk: String, draft: String) -> Result<()> {
    drafts(&app)?.save(&key, &disk, &draft)
}

/// False, changing nothing, if the conflict or the file changed since `git_merge_open`.
#[tauri::command(async)]
pub fn git_merge_resolve(
    app: AppHandle,
    project: State<'_, ProjectState>,
    state: State<'_, GitState>,
    path: String,
    key: String,
    disk: String,
    how: Resolution,
) -> Result<bool> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    let repo = repo(&app, &project)?;
    let file = project::resolve(&project.root()?, &path)?;
    merge::resolve(&repo, &drafts(&app)?, &format!("{}{path}", repo.prefix), &file, (&key, &disk), &how)
}

/// Bring back the conflict of a file that was resolved.
#[tauri::command(async)]
pub fn git_merge_reopen(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, path: String) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    let repo = repo(&app, &project)?;
    merge::reopen(&repo, &in_repo(&repo, &project, &[path])?[0])
}

/// Commit the merge, or go on with the rebase. `message` is for a merge only.
#[tauri::command(async)]
pub fn git_merge_finish(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, message: String) -> Result<Outcome> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    merge::finish(&repo(&app, &project)?, &drafts(&app)?, &message, &*state.stoppable()?)
}

/// Go back to before the merge, rebase or stash pop.
#[tauri::command(async)]
pub fn git_merge_abort(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    merge::abort(&repo(&app, &project)?, &drafts(&app)?)
}

/// Get new commits from the remote, without changing any file.
#[tauri::command(async)]
pub fn git_fetch(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    remote::fetch(&repo(&app, &project)?, &*state.stoppable()?)
}

/// Bring fetched commits into the current branch: the second half of a pull.
#[tauri::command(async)]
pub fn git_merge_upstream(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>) -> Result<Started> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    remote::merge_upstream(&repo(&app, &project)?, &drafts(&app)?)
}

#[tauri::command(async)]
pub fn git_push(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    remote::push(&repo(&app, &project)?, &*state.stoppable()?)
}

#[tauri::command(async)]
pub fn git_set_remote(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, GitState>, url: String) -> Result<()> {
    let _writing = state.writing.lock().map_err(|e| e.to_string())?;
    remote::set_remote(&repo(&app, &project)?, &url)
}

#[tauri::command]
pub fn git_stop(state: State<'_, GitState>) -> Result<()> {
    state.cancel.lock().map_err(|e| e.to_string())?.store(true, Ordering::SeqCst);
    Ok(())
}

/// One page of commits, after skipping `skip`.
#[tauri::command(async)]
pub fn git_log(app: AppHandle, project: State<'_, ProjectState>, skip: usize) -> Result<Vec<Commit>> {
    history::log(&repo(&app, &project)?, skip)
}

#[tauri::command(async)]
pub fn git_commit_files(app: AppHandle, project: State<'_, ProjectState>, id: String) -> Result<Vec<CommitFile>> {
    history::files(&repo(&app, &project)?, &id)
}

#[cfg(test)]
mod testing {
    use std::fs;
    use std::path::PathBuf;
    use std::process::Command;

    use super::run::{GLOBAL_CONFIG, Repo};

    /// A temporary repository, with its own stand-in for the user's settings.
    pub struct TestRepo {
        pub dir: tempfile::TempDir,
        pub root: PathBuf,
    }

    impl TestRepo {
        pub fn new() -> TestRepo {
            let dir = tempfile::tempdir().unwrap();
            let base = dir.path().canonicalize().unwrap();
            let global = base.join("global");
            fs::write(&global, "[user]\nname = Ada\nemail = ada@example.org\n[init]\ndefaultBranch = main\n").unwrap();
            GLOBAL_CONFIG.set(global);
            let root = base.join("project");
            fs::create_dir(&root).unwrap();
            let t = TestRepo { dir, root };
            t.git(&["init", "-q"]);
            t
        }

        /// With one commit, pushed to a bare repository next to it.
        pub fn with_remote() -> TestRepo {
            let t = TestRepo::new();
            let remote = t.remote();
            t.git(&["init", "-q", "--bare", &remote]);
            t.git(&["remote", "add", "origin", &remote]);
            t.commit("a.tex", "one\n");
            t.git(&["push", "-qu", "origin", "main"]);
            t
        }

        pub fn remote(&self) -> String {
            self.root.with_file_name("remote.git").to_string_lossy().into_owned()
        }

        pub fn allowed(&self) -> PathBuf {
            self.dir.path().join("config/allowed.json")
        }

        pub fn repo(&self) -> Repo {
            Repo::open(&self.root, &self.allowed()).unwrap().unwrap()
        }

        /// Plain git, as in a terminal.
        pub fn try_git(&self, args: &[&str]) -> (bool, String) {
            let out = Command::new("git")
                .args(args)
                .current_dir(&self.root)
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .env("GIT_CONFIG_GLOBAL", GLOBAL_CONFIG.with_borrow(|p| p.clone()))
                .output()
                .unwrap();
            (out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned())
        }

        pub fn git(&self, args: &[&str]) -> String {
            let (ok, text) = self.try_git(args);
            assert!(ok, "git {args:?} failed");
            text
        }

        pub fn write(&self, path: &str, content: &str) {
            let full = self.root.join(path);
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            fs::write(full, content).unwrap();
        }

        pub fn commit(&self, path: &str, content: &str) {
            self.write(path, content);
            self.git(&["add", "--", path]);
            self.git(&["commit", "-qm", path]);
        }
    }
}
