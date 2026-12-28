//! Unfinished merges: what is in conflict, resolving a file, finishing and
//! aborting. Also for a rebase, cherry-pick, revert or stash pop that was
//! started elsewhere.
//!
//! "Yours" is always the user's own work. In a rebase git calls that "theirs",
//! because it replays your commits on top of the other branch.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use serde::{Deserialize, Serialize};

use super::commit;
use super::diff::text;
use super::run::{Repo, Result, rebase_programs};

#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Kind {
    Merge,
    Rebase,
    CherryPick,
    Revert,
    /// `git am`, which we don't finish or abort.
    Am,
    /// Conflicts without an operation to finish, as after `git stash pop`.
    Files,
}

impl Kind {
    fn command(self) -> &'static str {
        match self {
            Kind::Merge | Kind::Files => "merge",
            Kind::Rebase => "rebase",
            Kind::CherryPick => "cherry-pick",
            Kind::Revert => "revert",
            Kind::Am => "am",
        }
    }
}

/// What the UI shows while something is unfinished.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Merge {
    pub kind: Kind,
    /// Like "Merging draft into main".
    pub title: String,
    /// Names of the two sides.
    pub yours: String,
    pub theirs: String,
    /// Suggested message of the merge commit.
    pub message: String,
    /// Files that are part of this, relative to the project. Finishing commits
    /// them as they are on disk, and aborting restores them.
    pub touched: Vec<String>,
    /// Files whose conflicts have been resolved, and can be opened again.
    pub resolved: Vec<String>,
    /// Conflicts in files outside the open project.
    pub outside: usize,
}

/// What is being combined. `theirs` and `base` are commits as git sees them.
struct Operation {
    kind: Kind,
    theirs: Option<String>,
    base: Option<String>,
    /// Name of the stash, if that is where the conflicts came from.
    stash: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
struct Entry {
    mode: String,
    id: String,
}

/// Versions 1 (base), 2 and 3 of a file in conflict.
type Stages = [Option<Entry>; 3];

fn lookup(repo: &Repo, rev: &str) -> Result<Option<String>> {
    let found = repo.read(&["rev-parse", "--verify", "-q", "--end-of-options", rev])?;
    Ok(found.ok.then(|| found.text().trim().to_string()))
}

fn names(bytes: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(bytes).split('\0').filter(|n| !n.is_empty()).map(String::from).collect()
}

fn list(repo: &Repo, args: &[&str]) -> Result<Vec<String>> {
    Ok(names(&repo.read(args)?.check()?.stdout))
}

/// Parse `ls-files -u` or `ls-files --resolve-undo`.
fn staged(repo: &Repo, which: &str) -> Result<BTreeMap<String, Stages>> {
    let mut files = BTreeMap::<String, Stages>::new();
    for line in list(repo, &["ls-files", which, "-z"])? {
        let Some((info, path)) = line.split_once('\t') else { continue };
        let mut fields = info.split(' ').map(String::from);
        let (Some(mode), Some(id), Some(stage)) = (fields.next(), fields.next(), fields.next()) else { continue };
        if let Ok(n @ 1..=3) = stage.parse::<usize>() {
            files.entry(path.into()).or_default()[n - 1] = Some(Entry { mode, id });
        }
    }
    Ok(files)
}

fn unmerged(repo: &Repo) -> Result<BTreeMap<String, Stages>> {
    staged(repo, "-u")
}

/// The stash that has all these versions; popping one with conflicts keeps it.
fn find_stash(repo: &Repo, files: &BTreeMap<String, Stages>) -> Result<Option<(String, String)>> {
    for line in list(repo, &["stash", "list", "--no-show-signature", "-z", "-n", "30", "--format=%H %gs"])? {
        let Some((id, name)) = line.split_once(' ') else { continue };
        let has = |(path, stages): (&String, &Stages)| {
            Ok::<_, super::run::GitError>(lookup(repo, &format!("{id}:{path}"))?.as_ref() == stages[2].as_ref().map(|e| &e.id))
        };
        let mut all = true;
        for file in files {
            all = all && has(file)?;
        }
        if all {
            return Ok(Some((id.into(), name.into())));
        }
    }
    Ok(None)
}

fn operation(repo: &Repo, conflicts: &BTreeMap<String, Stages>) -> Result<Option<Operation>> {
    let exists = |name: &str| repo.git_dir.join(name).exists();
    let parent = |rev: &Option<String>| match rev {
        Some(rev) => lookup(repo, &format!("{rev}^")),
        None => Ok(None),
    };
    let new = |kind, theirs, base| Ok(Some(Operation { kind, theirs, base, stash: None }));
    if exists("rebase-apply/applying") {
        new(Kind::Am, None, None)
    } else if exists("rebase-merge") || exists("rebase-apply") {
        let theirs = lookup(repo, "REBASE_HEAD")?;
        let base = parent(&theirs)?;
        new(Kind::Rebase, theirs, base)
    } else if exists("MERGE_HEAD") {
        let heads = fs::read_to_string(repo.git_dir.join("MERGE_HEAD")).unwrap_or_default();
        let one = heads.lines().count() == 1;
        new(Kind::Merge, if one { lookup(repo, "MERGE_HEAD")? } else { None }, None)
    } else if exists("CHERRY_PICK_HEAD") {
        let theirs = lookup(repo, "CHERRY_PICK_HEAD")?;
        let base = parent(&theirs)?;
        new(Kind::CherryPick, theirs, base)
    } else if exists("REVERT_HEAD") {
        let base = lookup(repo, "REVERT_HEAD")?;
        let theirs = parent(&base)?;
        new(Kind::Revert, theirs, base)
    } else if !conflicts.is_empty() {
        let (theirs, stash) = find_stash(repo, conflicts)?.unzip();
        let base = parent(&theirs)?;
        Ok(Some(Operation { kind: Kind::Files, theirs, base, stash }))
    } else {
        Ok(None)
    }
}

impl Operation {
    /// What git made of it by itself: a tree, in which conflicts have markers,
    /// and the files in conflict. Touches neither index nor files.
    fn automatic(&self, repo: &Repo) -> Result<Option<(String, Vec<String>)>> {
        let Some(theirs) = &self.theirs else { return Ok(None) };
        let base = self.base.as_ref().map(|b| format!("--merge-base={b}"));
        let mut args = vec!["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z"];
        args.extend(base.as_deref());
        if base.is_none() && self.kind != Kind::Merge {
            return Ok(None);
        }
        args.extend(["HEAD", theirs]);
        let out = repo.read(&args)?;
        let mut fields = names(&out.stdout);
        if fields.is_empty() || (!out.ok && fields.len() == 1) {
            return Ok(None);
        }
        let tree = fields.remove(0);
        Ok(Some((tree, fields)))
    }

    /// Files that this changes or that conflict, relative to the repository's top folder.
    fn touched(&self, repo: &Repo, conflicts: &BTreeMap<String, Stages>) -> Result<BTreeSet<String>> {
        let undo = staged(repo, "--resolve-undo")?;
        let mut files: BTreeSet<String> = conflicts.keys().cloned().collect();
        match self.automatic(repo)? {
            Some((tree, conflicting)) => {
                files.extend(conflicting);
                files.extend(list(repo, &["diff-tree", "-r", "--name-only", "--no-renames", "-z", "HEAD", &tree])?);
            }
            // Can't tell, so take everything that isn't as in the last commit.
            None => {
                files.extend(undo.into_keys());
                if self.kind != Kind::Files {
                    files.extend(list(repo, &["diff-index", "--cached", "--name-only", "--no-renames", "-z", "HEAD"])?);
                }
            }
        }
        Ok(files)
    }
}

/// A commit's branch, or else its number and subject.
fn name_of(repo: &Repo, id: &str) -> Result<String> {
    let at = format!("--points-at={id}");
    let refs = repo.read(&["for-each-ref", &at, "--format=%(refname:short)%00%(symref)", "refs/heads", "refs/remotes"])?;
    if let Some(name) = refs.text().lines().find_map(|l| l.strip_suffix('\0')) {
        return Ok(name.into());
    }
    subject(repo, id)
}

fn subject(repo: &Repo, id: &str) -> Result<String> {
    Ok(repo.read(&["log", "-1", "--no-show-signature", "--format=%h \"%s\"", "--end-of-options", id])?.text().trim().into())
}

fn small_file(repo: &Repo, name: &str) -> String {
    let path = repo.git_dir.join(name);
    match fs::metadata(&path) {
        Ok(m) if m.is_file() && m.len() < 1_000_000 => fs::read_to_string(path).unwrap_or_default().trim().to_string(),
        _ => String::new(),
    }
}

/// Null if nothing is unfinished.
pub fn state(repo: &Repo, branch: Option<&str>) -> Result<Option<Merge>> {
    let conflicts = unmerged(repo)?;
    let Some(op) = operation(repo, &conflicts)? else { return Ok(None) };
    let here = branch.unwrap_or("the current commit").to_string();
    let other = match (&op.stash, op.kind, &op.theirs, &op.base) {
        (Some(stash), ..) => format!("stash \"{stash}\""),
        (_, Kind::Merge, Some(id), _) => name_of(repo, id)?,
        (_, Kind::Revert, _, Some(id)) => format!("before {}", subject(repo, id)?),
        (_, _, Some(id), _) => subject(repo, id)?,
        _ => "the other version".into(),
    };
    let (yours, theirs, title) = match op.kind {
        Kind::Rebase => {
            let folder = if repo.git_dir.join("rebase-merge").exists() { "rebase-merge" } else { "rebase-apply" };
            let file = |name: &str| small_file(repo, &format!("{folder}/{name}"));
            let (head, onto) = (file("head-name"), file("onto"));
            let branch = head.strip_prefix("refs/heads/").unwrap_or("commits").to_string();
            let onto = if onto.is_empty() { "another commit".into() } else { name_of(repo, &onto)? };
            let (step, steps) = if folder == "rebase-merge" { ("msgnum", "end") } else { ("next", "last") };
            let title = format!("Rebasing {branch} onto {onto}, commit {} of {}", file(step), file(steps));
            (other, onto, title)
        }
        Kind::Merge => {
            let title = format!("Merging {other} into {here}");
            (here, other, title)
        }
        Kind::CherryPick => (here, other.clone(), format!("Copying commit {other}")),
        Kind::Revert => (here, other.clone(), format!("Undoing a commit: back to {other}")),
        Kind::Am => (here, other, "Applying patches".into()),
        Kind::Files => (here, other.clone(), format!("Combining your files with {other}")),
    };
    let inside = |path: &String| path.strip_prefix(repo.prefix.as_str()).map(String::from);
    let touched = op.touched(repo, &conflicts)?;
    let resolved = staged(repo, "--resolve-undo")?;
    // Git lists the files in conflict as comments, which a message box doesn't need.
    let message = small_file(repo, "MERGE_MSG");
    let message: Vec<_> = message.lines().filter(|l| !l.starts_with('#')).collect();
    Ok(Some(Merge {
        kind: op.kind,
        title,
        yours,
        theirs,
        message: if op.kind == Kind::Merge { message.join("\n").trim().into() } else { String::new() },
        resolved: resolved.keys().filter(|p| touched.contains(*p) && !conflicts.contains_key(*p)).filter_map(inside).collect(),
        // Popped changes are the user's own; they decide what to commit.
        touched: if op.kind == Kind::Files { vec![] } else { touched.iter().filter_map(inside).collect() },
        outside: conflicts.keys().filter(|p| !p.starts_with(&repo.prefix)).count(),
    }))
}

/// Half-resolved files, kept in the app's own data folder until the merge is over.
pub struct Drafts(pub PathBuf);

#[derive(Serialize, Deserialize)]
struct Draft {
    /// The file on disk when the draft was made.
    disk: String,
    /// Written and read by the UI only.
    draft: String,
}

impl Drafts {
    fn file(&self, key: &str) -> Result<PathBuf> {
        if key.is_empty() || !key.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
            return Err("Invalid key for a merge draft.".into());
        }
        Ok(self.0.join(format!("{key}.json")))
    }

    pub fn save(&self, key: &str, disk: &str, draft: &str) -> Result<()> {
        let file = self.file(key)?;
        let save = || {
            fs::create_dir_all(&self.0)?;
            crate::project::atomic_write(&file, &serde_json::to_vec(&Draft { disk: disk.into(), draft: draft.into() })?)
        };
        save().map_err(|e| format!("Couldn't keep the half-resolved file: {e}").into())
    }

    fn load(&self, key: &str) -> Option<Draft> {
        serde_json::from_slice(&fs::read(self.file(key).ok()?).ok()?).ok()
    }

    /// Forget everything about this repository.
    pub fn clear(&self, repo: &Repo) -> Result<()> {
        let prefix = format!("{}-", hash(repo, repo.git_dir.to_string_lossy().as_bytes())?);
        for file in fs::read_dir(&self.0).into_iter().flatten().flatten() {
            if file.file_name().to_string_lossy().starts_with(&prefix) {
                let _ = fs::remove_file(file.path());
            }
        }
        Ok(())
    }
}

fn hash(repo: &Repo, bytes: &[u8]) -> Result<String> {
    Ok(repo.write(&["hash-object", "--no-filters", "--stdin"], Some(bytes))?.check()?.text().trim().into())
}

/// Identifies this conflict, so a draft is never used for another one.
fn key(repo: &Repo, path: &str, stages: &Stages) -> Result<String> {
    let repository = hash(repo, repo.git_dir.to_string_lossy().as_bytes())?;
    Ok(format!("{repository}-{}", hash(repo, format!("{path}\0{stages:?}").as_bytes())?))
}

/// Identifies what is on disk; empty if there is no file.
fn on_disk(repo: &Repo, file: &Path) -> Result<String> {
    fs::read(file).map_or(Ok(String::new()), |bytes| hash(repo, &bytes))
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Version {
    /// Null if it isn't text or is too large to show.
    pub text: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct MergeFile {
    /// Names this conflict when saving a draft or resolving.
    pub key: String,
    /// Names the file on disk, likewise.
    pub disk: String,
    /// Whether the file on disk was changed by something else, such as an editor.
    pub edited: bool,
    /// What the UI last saved for it.
    pub draft: Option<String>,
    /// The versions can't be combined; one has to be chosen.
    pub whole: bool,
    pub base: Option<Version>,
    pub yours: Option<Version>,
    pub theirs: Option<Version>,
}

/// Which of git's versions is the user's own, and which the other one.
fn sides(kind: Kind, stages: &Stages) -> (Option<&Entry>, Option<&Entry>) {
    let (second, third) = (stages[1].as_ref(), stages[2].as_ref());
    if kind == Kind::Rebase { (third, second) } else { (second, third) }
}

fn starts(line: &str, mark: char) -> bool {
    line.starts_with(&String::from(mark).repeat(7)) && line[7..].chars().next().is_none_or(|c| c.is_whitespace())
}

/// The text without conflict markers, taking the first version each time.
/// Null if there are no markers.
fn first_versions(text: &str) -> Option<String> {
    let mut out = String::new();
    let (mut found, mut keep) = (false, true);
    for line in text.lines() {
        if starts(line, '<') {
            found = true;
        } else if found && keep && (starts(line, '|') || starts(line, '=')) {
            keep = false;
        } else if !keep && starts(line, '>') {
            keep = true;
        } else if keep {
            out.push_str(line);
            out.push('\n');
        }
    }
    found.then_some(out)
}

fn find(repo: &Repo, path: &str) -> Result<(Operation, Stages)> {
    let mut conflicts = unmerged(repo)?;
    let op = operation(repo, &conflicts)?;
    op.zip(conflicts.remove(path)).ok_or(format!("{path} has no conflict any more.").into())
}

/// `path` is relative to the repository's top folder; `file` is the same on disk.
pub fn open(repo: &Repo, drafts: &Drafts, path: &str, file: &Path) -> Result<MergeFile> {
    let (op, stages) = find(repo, path)?;
    let version = |entry: Option<&Entry>| -> Result<Option<Version>> {
        let Some(entry) = entry else { return Ok(None) };
        let plain = entry.mode.starts_with("100");
        let bytes = if plain { repo.read(&["cat-file", "blob", &entry.id])?.check()?.stdout } else { vec![0] };
        Ok(Some(Version { text: text(bytes) }))
    };
    let (yours, theirs) = sides(op.kind, &stages);
    let (base, yours, theirs) = (version(stages[0].as_ref())?, version(yours)?, version(theirs)?);
    let has_text = |v: &Option<Version>| v.as_ref().is_some_and(|v| v.text.is_some());
    let whole = !has_text(&yours) || !has_text(&theirs) || base.as_ref().is_some_and(|b| b.text.is_none());

    let key = key(repo, path, &stages)?;
    let disk = on_disk(repo, file)?;
    let draft = drafts.load(&key);
    let edited = match &draft {
        Some(draft) => draft.disk != disk,
        None => {
            let now = fs::read(file).ok().and_then(text);
            if whole {
                // Git leaves one of the versions, or nothing.
                let known = [&yours, &theirs].map(|v| v.as_ref().and_then(|v| v.text.as_deref()).map(|t| t.replace("\r\n", "\n")));
                now.is_some_and(|now| !known.contains(&Some(now.replace("\r\n", "\n"))) && known.iter().any(Option::is_some))
            } else {
                let by_git = match op.automatic(repo)? {
                    Some((tree, _)) => text(repo.read(&["cat-file", "blob", &format!("{tree}:{path}")])?.stdout),
                    None => None,
                };
                let (now, by_git) = (now.as_deref().and_then(first_versions), by_git.as_deref().and_then(first_versions));
                now.is_none() || (by_git.is_some() && now != by_git)
            }
        }
    };
    Ok(MergeFile { key, disk, edited, draft: draft.map(|d| d.draft), whole, base, yours, theirs })
}

#[derive(Deserialize, Debug)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Resolution {
    Text { text: String },
    Yours,
    Theirs,
    /// The file as it is on disk.
    Disk,
}

/// Settle a file. False, changing nothing, if the conflict or the file on disk
/// isn't what `open` returned.
pub fn resolve(repo: &Repo, drafts: &Drafts, path: &str, file: &Path, expected: (&str, &str), how: &Resolution) -> Result<bool> {
    let (op, stages) = find(repo, path)?;
    if (key(repo, path, &stages)?.as_str(), on_disk(repo, file)?.as_str()) != expected {
        return Ok(false);
    }
    let (yours, theirs) = sides(op.kind, &stages);
    let entry = match how {
        Resolution::Yours => yours.cloned(),
        Resolution::Theirs => theirs.cloned(),
        Resolution::Text { text } => {
            let id = repo.write(&["hash-object", "-w", "--stdin"], Some(text.as_bytes()))?.check()?.text();
            // Whoever made the file executable meant it.
            let modes = [yours, theirs].map(|e| e.map(|e| e.mode.clone()));
            let old = stages[0].as_ref().map(|e| e.mode.clone());
            let [mine, other] = modes;
            let mode = if mine == old { other.or(mine) } else { mine.or(other) };
            Some(Entry { mode: mode.unwrap_or("100644".into()), id: id.trim().into() })
        }
        Resolution::Disk => {
            if fs::read(file).ok().and_then(text).is_some_and(|t| first_versions(&t).is_some()) {
                return Err("The file still contains lines like <<<<<<< and >>>>>>>. Remove them first, or merge it here.".into());
            }
            commit::stage(repo, &[path.into()])?;
            return Ok(true);
        }
    };
    match entry {
        Some(Entry { mode, id }) => {
            // Settled in git first, so the text is safe whatever happens to the file.
            repo.write(&["update-index", "--add", "--cacheinfo", &format!("{mode},{id},{path}")], None)?.check()?;
            if mode != "160000" {
                let written = repo.write(&["checkout-index", "-f", "--", path], None)?;
                if !written.ok {
                    reopen(repo, path)?;
                    written.check()?;
                }
            }
        }
        None => {
            if file.symlink_metadata().is_ok() {
                fs::remove_file(file).map_err(|e| format!("Couldn't delete {path}: {e}"))?;
            }
            repo.write(&["update-index", "--force-remove", "--", path], None)?.check()?;
        }
    }
    if let Some(Draft { draft, .. }) = drafts.load(expected.0) {
        drafts.save(expected.0, &on_disk(repo, file)?, &draft)?;
    }
    Ok(true)
}

/// Bring back the conflict of a resolved file. The file on disk stays as it is.
pub fn reopen(repo: &Repo, path: &str) -> Result<()> {
    repo.write(&["update-index", "--unresolve", "--", path], None)?.check()?;
    Ok(())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Started {
    /// The current branch has all of it already.
    Nothing,
    Merged,
    /// The merge waits for the user to resolve files, and is committed by `finish`.
    Conflicts,
}

/// Bring the commit `theirs` into the current branch: move forward, or merge
/// if both sides have new commits. `name` is for the message.
pub fn start(repo: &Repo, drafts: &Drafts, theirs: &str, name: &str) -> Result<Started> {
    if operation(repo, &unmerged(repo)?)?.is_some() {
        return Err("Something else is unfinished in this repository. Finish or abort it first, in the Git tab.".into());
    }
    let contains = |a: &str, b: &str| Ok::<_, super::run::GitError>(repo.read(&["merge-base", "--is-ancestor", a, b])?.ok);
    let head = lookup(repo, "HEAD")?.is_some();
    if head && contains(theirs, "HEAD")? {
        return Ok(Started::Nothing);
    }
    // `--ff-only` also overrides a setting that asks for a merge commit every time.
    let how = if !head || contains("HEAD", theirs)? { "--ff-only" } else { "--ff" };
    let message = format!("Merge {name}");
    drafts.clear(repo)?;
    let args = ["merge", "-q", how, "--commit", "--no-squash", "--no-stat", "--no-autostash", "--no-rerere-autoupdate", "-m", &message, theirs];
    let done = repo.write(&args, None)?;
    if done.ok {
        return Ok(Started::Merged);
    }
    if !unmerged(repo)?.is_empty() {
        return Ok(Started::Conflicts);
    }
    if repo.git_dir.join("MERGE_HEAD").exists() {
        // For example a hook that said no. Go back to where we were.
        abort(repo, drafts)?;
    }
    done.check()?;
    Ok(Started::Merged)
}

/// Merge another branch into the current one. `remote` is as in `Branch`.
pub fn start_branch(repo: &Repo, drafts: &Drafts, name: &str, remote: Option<&str>) -> Result<Started> {
    let (full, name) = match remote {
        Some(remote) => (format!("refs/remotes/{remote}/{name}"), format!("{remote}/{name}")),
        None => (format!("refs/heads/{name}"), name.to_string()),
    };
    let id = lookup(repo, &full)?.ok_or(format!("There is no branch \"{name}\" any more."))?;
    start(repo, drafts, &id, &name)
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Done,
    /// There are files to resolve now.
    Conflicts,
}

/// Commit the merge, or go on with the rebase.
pub fn finish(repo: &Repo, drafts: &Drafts, message: &str, cancel: &AtomicBool) -> Result<Outcome> {
    let conflicts = unmerged(repo)?;
    let Some(op) = operation(repo, &conflicts)? else { return Err("There is nothing to finish any more.".into()) };
    if !conflicts.is_empty() {
        return Err("Some files still have conflicts. Resolve them first.".into());
    }
    if op.kind == Kind::Am {
        return Err("Underleaf can't finish applying patches. Use git in a terminal.".into());
    }
    if !repo.allowed && !rebase_programs(&repo.git_dir).is_empty() {
        return Err("This rebase would run programs that came with the project. Allow them first, or abort it.".into());
    }
    // Corrections made after resolving belong to the merge too.
    let touched = op.touched(repo, &conflicts)?;
    let unstaged = || list(repo, &["diff-files", "--name-only", "--ignore-submodules=dirty", "-z"]);
    let (part, others): (Vec<_>, Vec<_>) = unstaged()?.into_iter().partition(|p| touched.contains(p));
    commit::stage(repo, &part)?;
    let kind = op.kind.command();
    if op.kind == Kind::Merge {
        commit::commit(repo, message, cancel)?;
    } else {
        if op.kind == Kind::Rebase && !others.is_empty() {
            return Err(format!(
                "A rebase can only go on if other files are unchanged, but you also edited {}. Tick it to include it in this commit, or undo the edit.",
                others.join(", ")
            )
            .into());
        }
        let empty = repo.read(&["diff-index", "--cached", "--quiet", "--ignore-submodules=dirty", "HEAD"])?.ok;
        let how = if empty && op.kind != Kind::Rebase { "--skip" } else { "--continue" };
        let done = repo.write_until(&[kind, how], None, cancel)?;
        if !done.ok && unmerged(repo)?.is_empty() {
            done.check()?;
        } else if !done.ok {
            return Ok(Outcome::Conflicts);
        }
    }
    drafts.clear(repo)?;
    Ok(Outcome::Done)
}

/// Back to before it started. Plain `--abort` would also delete files staged
/// meanwhile, and for a rebase every uncommitted edit; those stay.
pub fn abort(repo: &Repo, drafts: &Drafts) -> Result<()> {
    let conflicts = unmerged(repo)?;
    let Some(op) = operation(repo, &conflicts)? else { return Err("There is nothing to abort any more.".into()) };
    if op.kind == Kind::Am {
        return Err("Underleaf can't abort applying patches. Use git in a terminal.".into());
    }
    if op.kind == Kind::Files {
        restore_files(repo, &op, conflicts)?;
        return drafts.clear(repo);
    }
    let touched = op.touched(repo, &conflicts)?;
    if op.kind == Kind::Rebase {
        // Going back would silently replace new files that the old commits also have.
        let new = list(repo, &["ls-files", "-o", "-z"])?;
        let staged = list(repo, &["diff-index", "--cached", "--name-only", "--no-renames", "--diff-filter=A", "-z", "HEAD"])?;
        let start = [small_file(repo, "rebase-merge/orig-head"), small_file(repo, "rebase-apply/orig-head")].concat();
        let old: BTreeSet<_> = match lookup(repo, &start)? {
            Some(id) => list(repo, &["ls-tree", "-r", "--name-only", "-z", &id])?.into_iter().collect(),
            None => BTreeSet::new(),
        };
        if let Some(path) = new.iter().chain(&staged).find(|p| old.contains(*p) && !touched.contains(*p)) {
            return Err(format!("Aborting would replace the new file {path}. Move it somewhere else first.").into());
        }
    }
    from_head(repo, touched)?;
    repo.write(&["reset", "-q", "--", "."], None)?.check()?;
    let own_edits = op.kind == Kind::Rebase
        && !repo.read(&["diff-index", "--quiet", "--ignore-submodules=dirty", "HEAD"])?.ok;
    if own_edits {
        repo.write(&["stash", "push", "-q", "-m", "Edits made during a rebase"], None)?.check()?;
    }
    let done = repo.write(&[op.kind.command(), "--abort"], None)?.check();
    if own_edits {
        repo.write(&["stash", "pop", "-q"], None)?.check()?;
    }
    done?;
    drafts.clear(repo)
}

/// Make files as in the last commit; those it doesn't have are deleted, if git knows them.
fn from_head(repo: &Repo, paths: impl IntoIterator<Item = String>) -> Result<()> {
    let committed: BTreeSet<_> = list(repo, &["ls-tree", "-r", "--name-only", "-z", "HEAD"])?.into_iter().collect();
    let (old, new): (Vec<_>, Vec<_>) = paths.into_iter().partition(|p| committed.contains(p));
    let run = |args: &[&str], paths: &[String]| {
        if paths.is_empty() {
            return Ok(()); // An empty list would mean every file.
        }
        let args = [args, &["--pathspec-from-file=-", "--pathspec-file-nul"]].concat();
        repo.write(&args, Some(paths.join("\0").as_bytes()))?.check().map(|_| ())
    };
    run(&["rm", "-q", "-f", "--ignore-unmatch"], &new)?;
    run(&["restore", "--source=HEAD", "--staged", "--worktree"], &old)
}

/// Undo a stash pop: the files as they were before, while the stash is kept.
fn restore_files(repo: &Repo, op: &Operation, mut files: BTreeMap<String, Stages>) -> Result<()> {
    let automatic = op.automatic(repo)?;
    let touched = op.touched(repo, &files)?;
    files.extend(staged(repo, "--resolve-undo")?.into_iter().filter(|(p, _)| touched.contains(p)));
    if let Some((tree, _)) = automatic {
        // Files it changed without conflict, unless you had staged something in them.
        let changed = list(repo, &["diff-index", "--cached", "--name-only", "--no-renames", "-z", &tree])?;
        from_head(repo, touched.into_iter().filter(|p| !files.contains_key(p) && !changed.contains(p)))?;
    }
    for (path, stages) in files {
        match &stages[1] {
            Some(Entry { mode, id }) => {
                repo.write(&["update-index", "--add", "--cacheinfo", &format!("{mode},{id},{path}")], None)?.check()?;
                repo.write(&["checkout-index", "-f", "--", &path], None)?.check()?;
            }
            None => {
                repo.write(&["rm", "-q", "-f", "--ignore-unmatch", "--", &path], None)?.check()?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::status::status;
    use super::super::testing::*;
    use super::*;

    static GO: AtomicBool = AtomicBool::new(false);

    fn drafts(t: &TestRepo) -> Drafts {
        Drafts(t.dir.path().join("drafts"))
    }

    fn read(t: &TestRepo, path: &str) -> String {
        fs::read_to_string(t.root.join(path)).unwrap()
    }

    fn at(t: &TestRepo, path: &str) -> MergeFile {
        open(&t.repo(), &drafts(t), path, &t.root.join(path)).unwrap()
    }

    fn settle(t: &TestRepo, path: &str, how: Resolution) -> bool {
        let f = at(t, path);
        resolve(&t.repo(), &drafts(t), path, &t.root.join(path), (&f.key, &f.disk), &how).unwrap()
    }

    fn text_of(v: &Option<Version>) -> &str {
        v.as_ref().unwrap().text.as_deref().unwrap()
    }

    fn merge(t: &TestRepo) -> Merge {
        status(&t.repo()).unwrap().merge.unwrap()
    }

    /// Branches main and other: a.tex and gone.tex conflict, clean.tex and
    /// added.tex don't, and mine.tex isn't involved.
    fn diverged() -> TestRepo {
        let t = TestRepo::new();
        for f in ["a.tex", "gone.tex", "clean.tex", "mine.tex"] {
            t.commit(f, "one\ntwo\nthree\n");
        }
        t.git(&["switch", "-qc", "other"]);
        t.commit("clean.tex", "one\ntwo\n3\n");
        t.commit("added.tex", "new\n");
        t.git(&["rm", "-q", "gone.tex"]);
        t.commit("a.tex", "one\nTHEIRS\nthree\n");
        t.git(&["switch", "-q", "main"]);
        t.commit("gone.tex", "one\ntwo\nmore\n");
        t.commit("a.tex", "one\nMINE\nthree\n");
        t
    }

    #[test]
    fn resolves_and_commits_a_merge() {
        let t = diverged();
        assert!(!t.try_git(&["merge", "other"]).0);
        let m = merge(&t);
        assert_eq!((m.yours.as_str(), m.theirs.as_str(), m.message.as_str()), ("main", "other", "Merge branch 'other'"));
        assert_eq!(m.touched, ["a.tex", "added.tex", "clean.tex", "gone.tex"]);

        let f = at(&t, "a.tex");
        assert!(!f.whole && !f.edited, "{f:?}");
        assert_eq!((text_of(&f.base), text_of(&f.yours), text_of(&f.theirs)), ("one\ntwo\nthree\n", "one\nMINE\nthree\n", "one\nTHEIRS\nthree\n"));
        assert!(finish(&t.repo(), &drafts(&t), "x", &GO).is_err());
        assert!(settle(&t, "a.tex", Resolution::Text { text: "one\nBOTH\nthree\n".into() }));
        assert_eq!(read(&t, "a.tex"), "one\nBOTH\nthree\n");

        let g = at(&t, "gone.tex");
        assert!(g.whole && g.theirs.is_none() && !g.edited);
        assert!(settle(&t, "gone.tex", Resolution::Theirs));
        assert!(!t.root.join("gone.tex").exists());
        assert_eq!(merge(&t).resolved, ["a.tex", "gone.tex"]);

        // A correction after resolving is committed too; other work isn't.
        t.write("clean.tex", "corrected\n");
        t.write("mine.tex", "not yet\n");
        assert_eq!(finish(&t.repo(), &drafts(&t), "Merge other", &GO).unwrap(), Outcome::Done);
        assert_eq!(t.git(&["show", "HEAD:a.tex"]), "one\nBOTH\nthree\n");
        assert_eq!(t.git(&["show", "HEAD:clean.tex"]), "corrected\n");
        assert_eq!(t.git(&["status", "--porcelain"]), " M mine.tex\n");
        assert_eq!(t.git(&["log", "-1", "--format=%s|%p"]).split(' ').count(), 3);
        assert!(status(&t.repo()).unwrap().merge.is_none());
    }

    #[test]
    fn merges_a_branch() {
        let t = diverged();
        let start = |name: &str| start_branch(&t.repo(), &drafts(&t), name, None);
        t.git(&["switch", "-qc", "side", "HEAD~2"]);
        t.commit("side.tex", "x\n");
        t.git(&["switch", "-q", "main"]);
        t.write("mine.tex", "uncommitted\n");
        assert_eq!(start("side").unwrap(), Started::Merged);
        assert_eq!(t.git(&["log", "-1", "--format=%s"]), "Merge side\n");
        assert_eq!(start("side").unwrap(), Started::Nothing);
        assert!(start("nowhere").is_err());

        // Changes ticked for the next commit would end up in the merge.
        t.git(&["add", "mine.tex"]);
        assert!(start("other").unwrap_err().message.contains("Commit them first"));
        t.git(&["reset", "-q"]);
        // Nor may an uncommitted edit be overwritten.
        t.write("clean.tex", "uncommitted\n");
        assert!(start("other").is_err());
        assert_eq!(read(&t, "clean.tex"), "uncommitted\n");
        t.git(&["checkout", "-q", "clean.tex"]);
        assert_eq!(start("other").unwrap(), Started::Conflicts);
        assert_eq!(merge(&t).message, "Merge other");
        abort(&t.repo(), &drafts(&t)).unwrap();
        assert_eq!(t.git(&["status", "--porcelain"]), " M mine.tex\n");
    }

    #[test]
    fn a_merge_that_a_hook_refuses_leaves_nothing_behind() {
        use std::os::unix::fs::PermissionsExt;
        let t = TestRepo::new();
        t.commit("a.tex", "one\n");
        t.git(&["switch", "-qc", "other"]);
        t.commit("b.tex", "x\n");
        t.git(&["switch", "-q", "main"]);
        t.commit("c.tex", "x\n");
        t.write(".git/hooks/pre-merge-commit", "#!/bin/sh\necho refused >&2; exit 1\n");
        let hook = t.root.join(".git/hooks/pre-merge-commit");
        fs::set_permissions(hook, fs::Permissions::from_mode(0o755)).unwrap();
        t.repo().allow(&t.allowed(), true).unwrap();
        let e = start_branch(&t.repo(), &drafts(&t), "other", None).unwrap_err();
        assert!(e.detail.unwrap().contains("refused"));
        assert_eq!((t.git(&["status", "--porcelain"]), t.root.join("b.tex").exists()), (String::new(), false));
    }

    #[test]
    fn aborting_a_merge_keeps_everything_else() {
        let t = diverged();
        t.write("mine.tex", "uncommitted\n");
        t.write("notes.tex", "untracked\n");
        t.try_git(&["merge", "other"]);
        settle(&t, "a.tex", Resolution::Theirs);
        settle(&t, "gone.tex", Resolution::Theirs);
        // Ticked during the merge: git's own abort would delete these.
        t.git(&["add", "notes.tex", "mine.tex"]);
        t.write("clean.tex", "edited since\n");
        abort(&t.repo(), &drafts(&t)).unwrap();
        assert_eq!(t.git(&["status", "--porcelain"]), " M mine.tex\n?? notes.tex\n");
        assert_eq!((read(&t, "mine.tex"), read(&t, "notes.tex")), ("uncommitted\n".into(), "untracked\n".into()));
        assert_eq!((read(&t, "a.tex"), read(&t, "gone.tex")), ("one\nMINE\nthree\n".into(), "one\ntwo\nmore\n".into()));
        assert!(status(&t.repo()).unwrap().merge.is_none());
    }

    #[test]
    fn a_draft_survives_and_belongs_to_one_conflict() {
        let t = diverged();
        t.try_git(&["merge", "other"]);
        let f = at(&t, "a.tex");
        drafts(&t).save(&f.key, &f.disk, "half done").unwrap();
        let again = at(&t, "a.tex");
        assert_eq!((again.draft.as_deref(), again.edited), (Some("half done"), false));

        assert!(settle(&t, "a.tex", Resolution::Text { text: "done\n".into() }));
        reopen(&t.repo(), "a.tex").unwrap();
        let again = at(&t, "a.tex");
        assert_eq!((again.draft.as_deref(), again.edited), (Some("half done"), false));
        assert_eq!(text_of(&again.theirs), "one\nTHEIRS\nthree\n");

        abort(&t.repo(), &drafts(&t)).unwrap();
        t.try_git(&["merge", "other"]);
        assert_eq!(at(&t, "a.tex").draft, None);
        assert!(drafts(&t).save("../x", "", "").is_err());
    }

    #[test]
    fn edits_made_elsewhere_are_noticed() {
        let t = diverged();
        t.try_git(&["merge", "other"]);
        let f = at(&t, "a.tex");
        let marked = read(&t, "a.tex");
        t.write("a.tex", &marked.replace("three", "3"));
        let how = Resolution::Yours;
        assert!(!resolve(&t.repo(), &drafts(&t), "a.tex", &t.root.join("a.tex"), (&f.key, &f.disk), &how).unwrap());
        assert_eq!(read(&t, "a.tex"), marked.replace("three", "3"));
        assert!(at(&t, "a.tex").edited);
        let f = at(&t, "a.tex");
        let e = resolve(&t.repo(), &drafts(&t), "a.tex", &t.root.join("a.tex"), (&f.key, &f.disk), &Resolution::Disk);
        assert!(e.unwrap_err().message.contains("<<<"));

        t.write("a.tex", "by hand\n");
        assert!(at(&t, "a.tex").edited);
        assert!(settle(&t, "a.tex", Resolution::Disk));
        assert_eq!(t.git(&["show", ":a.tex"]), "by hand\n");

        // Git's other ways of writing conflicts are no edits.
        for style in ["diff3", "zdiff3"] {
            t.git(&["reset", "-q", "--hard"]);
            t.try_git(&["-c", &format!("merge.conflictStyle={style}"), "merge", "other"]);
            assert!(!at(&t, "a.tex").edited, "{style}");
        }
    }

    #[test]
    fn a_rebase_goes_on_and_names_the_sides_by_who_made_them() {
        let t = diverged();
        t.commit("a.tex", "one\nMINE AGAIN\nthree\n");
        t.try_git(&["rebase", "other"]);
        assert_eq!(merge(&t).title, "Rebasing main onto other, commit 1 of 3");
        assert!(settle(&t, "gone.tex", Resolution::Yours));
        assert_eq!(finish(&t.repo(), &drafts(&t), "", &GO).unwrap(), Outcome::Conflicts);
        let (m, f) = (merge(&t), at(&t, "a.tex"));
        assert!(m.yours.ends_with("\"a.tex\"") && m.theirs == "other", "{m:?}");
        assert_eq!((text_of(&f.yours), text_of(&f.theirs), f.edited), ("one\nMINE\nthree\n", "one\nTHEIRS\nthree\n", false));
        // Nothing of this commit remains, so it is left out.
        assert!(settle(&t, "a.tex", Resolution::Theirs));
        t.write("mine.tex", "edit\n");
        assert!(finish(&t.repo(), &drafts(&t), "", &GO).unwrap_err().message.contains("mine.tex"));
        t.git(&["checkout", "-q", "mine.tex"]);
        assert_eq!(finish(&t.repo(), &drafts(&t), "", &GO).unwrap(), Outcome::Conflicts);
        assert!(settle(&t, "a.tex", Resolution::Yours));
        assert_eq!(finish(&t.repo(), &drafts(&t), "", &GO).unwrap(), Outcome::Done);
        assert_eq!(read(&t, "a.tex"), "one\nMINE AGAIN\nthree\n");
        assert_eq!(status(&t.repo()).unwrap().branch.as_deref(), Some("main"));
    }

    #[test]
    fn aborting_a_rebase_keeps_uncommitted_edits() {
        let t = diverged();
        let before = t.git(&["rev-parse", "HEAD"]);
        t.try_git(&["rebase", "other"]);
        t.write("mine.tex", "edited during the rebase\n");
        t.write("notes.tex", "new\n");
        abort(&t.repo(), &drafts(&t)).unwrap();
        assert_eq!(t.git(&["rev-parse", "HEAD"]), before);
        assert_eq!(t.git(&["status", "--porcelain"]), " M mine.tex\n?? notes.tex\n");
        assert_eq!(read(&t, "mine.tex"), "edited during the rebase\n");
        assert_eq!(t.git(&["stash", "list"]), "");
    }

    #[test]
    fn a_rebase_never_runs_the_projects_commands_unasked() {
        let t = diverged();
        let ran = t.dir.path().join("ran");
        t.try_git(&["rebase", "--exec", &format!("touch '{}'", ran.display()), "other"]);
        settle(&t, "gone.tex", Resolution::Yours);
        let _ = fs::remove_file(&ran);
        assert!(t.repo().programs.iter().any(|p| p.contains("touch")));
        assert!(finish(&t.repo(), &drafts(&t), "", &GO).unwrap_err().message.contains("programs"));
        assert!(!ran.exists());
        abort(&t.repo(), &drafts(&t)).unwrap();
        assert!(!ran.exists());
    }

    #[test]
    fn looking_at_a_merge_never_runs_the_projects_programs() {
        let t = diverged();
        t.try_git(&["merge", "other"]);
        let ran = t.dir.path().join("ran");
        let trap = format!("touch '{}'; exit 1", ran.display());
        t.write(".git/info/attributes", "*.tex merge=x filter=x diff=x\n");
        for key in ["merge.x.driver", "filter.x.clean", "filter.x.smudge", "diff.x.textconv", "diff.external"] {
            t.git(&["config", key, &trap]);
        }
        // The trap works: plain git falls into it.
        t.try_git(&["merge-tree", "--write-tree", "HEAD", "MERGE_HEAD"]);
        assert!(ran.exists());
        fs::remove_file(&ran).unwrap();
        merge(&t);
        assert!(!at(&t, "a.tex").edited);
        settle(&t, "a.tex", Resolution::Yours);
        settle(&t, "gone.tex", Resolution::Yours);
        abort(&t.repo(), &drafts(&t)).unwrap();
        start_branch(&t.repo(), &drafts(&t), "other", None).unwrap();
        settle(&t, "a.tex", Resolution::Theirs);
        settle(&t, "gone.tex", Resolution::Yours);
        finish(&t.repo(), &drafts(&t), "x", &GO).unwrap();
        assert!(!ran.exists());
    }

    #[test]
    fn a_stash_pop_can_be_resolved_or_undone() {
        let t = diverged();
        t.write("a.tex", "one\nSTASHED\nthree\n");
        t.write("clean.tex", "stashed\n");
        t.git(&["stash", "push", "-q", "-m", "half an idea"]);
        t.commit("a.tex", "one\nNOW\nthree\n");
        t.write("mine.tex", "uncommitted\n");
        for undo in [true, false] {
            t.try_git(&["stash", "pop"]);
            let (m, f) = (merge(&t), at(&t, "a.tex"));
            assert!(m.kind == Kind::Files && m.theirs.contains("half an idea"), "{m:?}");
            assert_eq!((text_of(&f.yours), text_of(&f.theirs), f.edited), ("one\nNOW\nthree\n", "one\nSTASHED\nthree\n", false));
            if undo {
                abort(&t.repo(), &drafts(&t)).unwrap();
                assert_eq!(t.git(&["status", "--porcelain"]), " M mine.tex\n");
                assert_eq!(read(&t, "a.tex"), "one\nNOW\nthree\n");
            } else {
                settle(&t, "a.tex", Resolution::Theirs);
                assert!(status(&t.repo()).unwrap().merge.is_none());
            }
            assert_eq!(t.git(&["stash", "list"]).lines().count(), 1);
        }
    }

    #[test]
    fn cherry_picks_and_reverts_can_be_finished_and_aborted() {
        let t = diverged();
        // Keeping yours leaves nothing to commit, so that commit is skipped.
        for how in [Resolution::Yours, Resolution::Theirs] {
            t.try_git(&["cherry-pick", "other"]);
            settle(&t, "gone.tex", Resolution::Yours);
            assert_eq!(merge(&t).kind, Kind::CherryPick);
            assert!(!at(&t, "a.tex").edited);
            settle(&t, "a.tex", how);
            assert_eq!(finish(&t.repo(), &drafts(&t), "", &GO).unwrap(), Outcome::Done);
        }
        t.commit("a.tex", "one\nNOW\nthree\n");
        t.write("mine.tex", "uncommitted\n");
        t.try_git(&["revert", "--no-edit", "HEAD~1"]);
        assert_eq!(merge(&t).kind, Kind::Revert);
        assert!(!at(&t, "a.tex").edited);
        abort(&t.repo(), &drafts(&t)).unwrap();
        assert_eq!((read(&t, "a.tex"), read(&t, "mine.tex")), ("one\nNOW\nthree\n".into(), "uncommitted\n".into()));
    }

    #[test]
    fn renames_binaries_and_files_added_twice() {
        let t = TestRepo::new();
        t.commit("old.tex", "one\ntwo\nthree\nfour\n");
        fs::write(t.root.join("fig.pdf"), b"\0base").unwrap();
        t.git(&["add", "."]);
        t.git(&["commit", "-qm", "fig"]);
        t.git(&["switch", "-qc", "other"]);
        t.git(&["mv", "old.tex", "theirs.tex"]);
        fs::write(t.root.join("fig.pdf"), b"\0theirs").unwrap();
        t.write("both.tex", "theirs\n");
        t.git(&["add", "."]);
        t.git(&["commit", "-qm", "theirs"]);
        t.git(&["switch", "-q", "main"]);
        t.git(&["mv", "old.tex", "mine.tex"]);
        fs::write(t.root.join("fig.pdf"), b"\0mine").unwrap();
        t.write("both.tex", "mine\n");
        t.git(&["add", "."]);
        t.git(&["commit", "-qm", "mine"]);
        for undo in [true, false] {
            t.try_git(&["merge", "other"]);
            let both = at(&t, "both.tex");
            assert!(!both.whole && both.base.is_none() && !both.edited);
            let fig = at(&t, "fig.pdf");
            assert!(fig.whole && !fig.edited && fig.yours.unwrap().text.is_none());
            if undo {
                abort(&t.repo(), &drafts(&t)).unwrap();
                assert_eq!(t.git(&["status", "--porcelain"]), "");
                continue;
            }
            settle(&t, "fig.pdf", Resolution::Theirs);
            assert_eq!(fs::read(t.root.join("fig.pdf")).unwrap(), b"\0theirs");
            settle(&t, "both.tex", Resolution::Yours);
            let gone = at(&t, "old.tex");
            assert!(gone.whole && gone.yours.is_none() && gone.theirs.is_none() && !gone.edited);
            settle(&t, "old.tex", Resolution::Yours);
            settle(&t, "mine.tex", Resolution::Yours);
            settle(&t, "theirs.tex", Resolution::Yours);
            assert!(!t.root.join("theirs.tex").exists());
            finish(&t.repo(), &drafts(&t), "x", &GO).unwrap();
            assert_eq!(t.git(&["ls-files"]), "both.tex\nfig.pdf\nmine.tex\n");
        }
    }

    #[test]
    fn a_checkout_with_other_line_endings_is_not_an_edit() {
        let t = TestRepo::new();
        t.git(&["config", "core.autocrlf", "true"]);
        t.commit("a.tex", "one\r\ntwo\r\n");
        t.git(&["switch", "-qc", "other"]);
        t.commit("a.tex", "one\r\ntheirs\r\n");
        t.git(&["switch", "-q", "main"]);
        t.commit("a.tex", "one\r\nmine\r\n");
        t.try_git(&["merge", "other"]);
        assert!(!at(&t, "a.tex").edited);
        settle(&t, "a.tex", Resolution::Text { text: "one\nboth\n".into() });
        assert_eq!(read(&t, "a.tex"), "one\r\nboth\r\n");
    }
}
