//! Project files: listing, reading, atomic saving and change watching.
//!
//! The UI only ever names files by their path relative to the project root.
//! `resolve` is the single gate that keeps those paths inside the root.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use regex::Regex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

/// Folder for build output inside a project. Never shown in the tree.
pub const BUILD_DIR: &str = ".meranti";
/// The last one is of versions that had another name.
const HIDDEN: &[&str] = &[".git", BUILD_DIR, ".underleaf", "node_modules", ".venv", "__pycache__"];

#[derive(Default)]
pub struct ProjectState(pub Mutex<Option<OpenProject>>);

pub struct OpenProject {
    pub root: PathBuf,
    _watcher: Option<RecommendedWatcher>,
}

impl ProjectState {
    pub fn root(&self) -> Result<PathBuf, String> {
        let guard = self.0.lock().map_err(|e| e.to_string())?;
        guard
            .as_ref()
            .map(|p| p.root.clone())
            .ok_or_else(|| "No project is open".to_string())
    }
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    /// Relative to the project root, always with forward slashes.
    pub path: String,
    pub children: Option<Vec<Entry>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInfo {
    pub root: String,
    pub name: String,
    pub tree: Vec<Entry>,
    pub documents: Vec<Document>,
}

/// Turn a UI-supplied relative path into an absolute one inside `root`.
/// Rejects `..`, absolute paths and symlinks that lead outside the project.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel_path = Path::new(rel);
    let ok = !rel.is_empty()
        && rel_path
            .components()
            .all(|c| matches!(c, Component::Normal(_)));
    if !ok {
        return Err(format!("Invalid path: {rel}"));
    }
    let full = root.join(rel_path);
    // Check the deepest part that exists, so new files work too.
    let mut existing = full.as_path();
    while existing.symlink_metadata().is_err() {
        existing = existing
            .parent()
            .ok_or_else(|| format!("Invalid path: {rel}"))?;
    }
    let real = existing.canonicalize().map_err(|e| format!("{rel}: {e}"))?;
    if !real.starts_with(root) {
        return Err(format!("{rel} is outside the project"));
    }
    Ok(full)
}

pub fn list_dir(dir: &Path, rel: &str) -> Vec<Entry> {
    let Ok(read) = fs::read_dir(dir) else {
        return vec![];
    };
    let mut entries: Vec<Entry> = read
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if HIDDEN.contains(&name.as_str()) {
                return None;
            }
            let path = if rel.is_empty() {
                name.clone()
            } else {
                format!("{rel}/{name}")
            };
            // A Python environment under any name, with its thousands of files.
            if e.path().join("pyvenv.cfg").is_file() {
                return None;
            }
            // file_type() does not follow symlinks, so link cycles can't recurse.
            let children = e
                .file_type()
                .ok()?
                .is_dir()
                .then(|| list_dir(&e.path(), &path));
            Some(Entry {
                name,
                path,
                children,
            })
        })
        .collect();
    entries.sort_by_key(|e| (e.children.is_none(), e.name.to_lowercase()));
    entries
}

/// Something that can be compiled by itself.
#[derive(Serialize)]
pub struct Document {
    pub path: String,
    /// The files it takes text from, also through others.
    pub parts: Vec<String>,
}

static CLASS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^[ \t]*\\documentclass\s*(?:\[[^\]]*\])?\s*(?:\{\s*(\w*))?").unwrap());
static COMMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(^|[^\\])((?:\\\\)*)%.*").unwrap());
static INCLUDE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\\(?:input|include|subfile|subfileinclude|((?:sub)?import))\*?\s*\{([^{}]*)\}(?:\s*\{([^{}]*)\})?").unwrap());

fn without_dots(path: &str) -> String {
    let mut parts = vec![];
    for p in path.split('/') {
        match p {
            ".." => drop(parts.pop()),
            "" | "." => {}
            _ => parts.push(p),
        }
    }
    parts.join("/")
}

/// The documents of a project, the likeliest main file first: by the usual
/// names, and then by how close it is to the root. Files that others include
/// only count if there is nothing else.
pub fn documents(root: &Path, tree: &[Entry]) -> Vec<Document> {
    fn collect(entries: &[Entry], out: &mut Vec<String>) {
        for e in entries {
            match &e.children {
                Some(c) => collect(c, out),
                None if e.name.ends_with(".tex") => out.push(e.path.clone()),
                None => {}
            }
        }
    }
    let mut paths = vec![];
    collect(tree, &mut paths);
    let texts: BTreeMap<String, String> = paths
        .into_iter()
        .filter_map(|p| {
            let text = fs::read(root.join(&p)).ok()?;
            let text = String::from_utf8_lossy(&text);
            let live: Vec<_> = text.lines().map(|l| COMMENT.replace(l, "$1$2")).collect();
            Some((p, live.join("\n")))
        })
        .collect();
    let folder = |path: &str| path.rfind('/').map_or(String::new(), |i| path[..=i].to_string());
    let parts = |main: &str| {
        let mut found: Vec<String> = vec![];
        let mut open = vec![main.to_string()];
        while let Some(file) = open.pop() {
            for m in INCLUDE.captures_iter(&texts[&file]) {
                let named = match (&m[2], m.get(1), m.get(3)) {
                    (first, Some(_), Some(second)) => format!("{first}/{}", second.as_str().trim()),
                    (first, ..) => first.trim().to_string(),
                };
                let part = [folder(main), folder(&file)]
                    .iter()
                    .flat_map(|from| ["", ".tex"].map(|end| without_dots(&format!("{from}{named}{end}"))))
                    .find(|p| texts.contains_key(p));
                if let Some(part) = part && part != main && !found.contains(&part) {
                    found.push(part.clone());
                    open.push(part);
                }
            }
        }
        found
    };
    let (mut whole, mut rest) = (vec![], vec![]);
    for (path, text) in &texts {
        let Some(class) = CLASS.captures(text) else { continue };
        let piece = class.get(1).is_some_and(|c| ["subfiles", "standalone"].contains(&c.as_str()));
        let one = Document { path: path.clone(), parts: parts(path) };
        if piece { rest.push(one) } else { whole.push(one) }
    }
    let included: BTreeSet<String> = whole.iter().flat_map(|d| d.parts.iter().cloned()).collect();
    let (used, mut found): (Vec<_>, Vec<_>) = whole.into_iter().partition(|d| included.contains(&d.path));
    if found.is_empty() {
        found = if used.is_empty() { rest } else { used };
    }
    found.sort_by_key(|d| {
        let name = d.path.rsplit('/').next().unwrap_or(&d.path);
        let usual = ["main.tex", "thesis.tex", "paper.tex"].contains(&name);
        (d.path.matches('/').count(), !usual, d.path.clone())
    });
    found
}

pub fn main_file(root: &Path) -> Option<String> {
    documents(root, &list_dir(root, "")).into_iter().next().map(|d| d.path)
}

#[tauri::command(async)]
pub fn list_documents(state: State<'_, ProjectState>) -> Result<Vec<Document>, String> {
    let root = state.root()?;
    Ok(documents(&root, &list_dir(&root, "")))
}

/// Where a file of the app's own is in a project: `new`, or `old` as long as only that is there.
pub fn own_file(root: &Path, new: &str, old: &str) -> PathBuf {
    let (new, old) = (root.join(new), root.join(old));
    if !new.exists() && old.is_file() { old } else { new }
}

/// Gives it its new name, for when it is about to be written.
pub fn rename_own_file(root: &Path, new: &str, old: &str) -> std::io::Result<PathBuf> {
    let (now, new) = (own_file(root, new, old), root.join(new));
    if now != new {
        fs::rename(now, &new)?;
    }
    Ok(new)
}

pub fn atomic_write(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    // Write through a symlink instead of replacing it with a regular file.
    let target = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let dir = target
        .parent()
        .ok_or_else(|| std::io::Error::other("path has no parent folder"))?;
    let existing = fs::metadata(&target).ok();
    let mut builder = tempfile::Builder::new();
    builder.prefix(".meranti-save-");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // New files get 0644 less the umask; tempfile would default to 0600.
        builder.permissions(fs::Permissions::from_mode(0o644));
    }
    let mut tmp = builder.tempfile_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    if let Some(meta) = existing {
        tmp.as_file().set_permissions(meta.permissions())?;
    }
    tmp.persist(&target).map_err(|e| e.error)?;
    Ok(())
}

fn is_noise(root: &Path, path: &Path) -> bool {
    let Ok(rel) = path.strip_prefix(root) else {
        return true;
    };
    rel.components().any(|c| {
        let name = c.as_os_str().to_string_lossy();
        HIDDEN.contains(&name.as_ref()) || name.starts_with(".meranti-save-")
    })
}

fn watch(app: AppHandle, root: PathBuf) -> notify::Result<RecommendedWatcher> {
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    let filter_root = root.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            if !ev.kind.is_access() && ev.paths.iter().any(|p| !is_noise(&filter_root, p)) {
                let _ = tx.send(());
            }
        }
    })?;
    watcher.watch(&root, RecursiveMode::Recursive)?;
    // Collapse bursts (a checkout touches many files) into one event. The
    // thread ends when the watcher, which owns `tx`, is dropped.
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(150)).is_ok() {}
            let _ = app.emit("files-changed", ());
        }
    });
    Ok(watcher)
}

#[tauri::command(async)]
pub fn open_project(
    app: AppHandle,
    state: State<'_, ProjectState>,
    path: String,
) -> Result<ProjectInfo, String> {
    let root = Path::new(&path)
        .canonicalize()
        .map_err(|e| format!("{path}: {e}"))?;
    if !root.is_dir() {
        return Err(format!("{path} is not a folder"));
    }
    // A failed watch (e.g. inotify limits) should not block opening a project.
    let watcher = watch(app, root.clone())
        .map_err(|e| eprintln!("file watching unavailable: {e}"))
        .ok();
    let tree = list_dir(&root, "");
    let info = ProjectInfo {
        root: root.to_string_lossy().into_owned(),
        name: root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        documents: documents(&root, &tree),
        tree,
    };
    *state.0.lock().map_err(|e| e.to_string())? = Some(OpenProject {
        root,
        _watcher: watcher,
    });
    Ok(info)
}

/// Folder or file passed on the command line: `meranti ~/papers/thesis`.
#[tauri::command]
pub fn startup_path() -> Option<String> {
    let given = std::env::args_os().nth(1)?;
    let path = crate::outside::from_start(given.clone().into());
    // One that doesn't exist is worth a message, but not an option meant for other programs.
    (path.exists() || !given.to_string_lossy().starts_with('-')).then(|| path.to_string_lossy().into_owned())
}

/// Where new projects go at first: Documents, or else the home folder.
#[tauri::command]
pub fn usual_folder(app: AppHandle) -> Option<String> {
    let home = std::env::home_dir()?;
    let documents = app.path().document_dir().ok().filter(|d| d.is_dir());
    Some(documents.unwrap_or(home).to_string_lossy().into_owned())
}

/// What to open for a path from outside the app.
#[derive(Serialize, Debug, PartialEq)]
pub struct Located {
    root: String,
    /// In the project; null if the path is a folder.
    file: Option<String>,
    /// The folder is one for everything, such as the home folder, and not a project.
    crowded: bool,
}

/// A listing of more than this would be slow, and so would watching it.
const CROWD: usize = 3000;

fn count(dir: &Path, most: usize) -> usize {
    let mut found = 0;
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        found += 1;
        if found < most && e.file_type().is_ok_and(|t| t.is_dir()) && !HIDDEN.iter().any(|h| e.file_name() == *h) && !e.path().join("pyvenv.cfg").is_file() {
            found += count(&e.path(), most - found);
        }
        if found >= most {
            break;
        }
    }
    found
}

fn locate(path: &Path, home: Option<&Path>) -> Result<Located, String> {
    let full = path.canonicalize().map_err(|_| format!("There is no {}", path.display()))?;
    let found = |root: &Path, file: Option<String>, crowded| Located { root: root.to_string_lossy().into_owned(), file, crowded };
    if full.is_dir() {
        return Ok(found(&full, None, false));
    }
    let folder = full.parent().ok_or("Invalid path")?;
    // Home, or something that home is in.
    let general = |dir: &Path| dir.parent().is_none() || home.is_some_and(|h| h.starts_with(dir)) || dir == std::env::temp_dir();
    let settled = |dir: &&Path| !general(dir) && dir.join(crate::compile::CONFIG_FILE).is_file();
    // Without settings, a chapter still belongs with the document above it.
    let document = |p: &Path| p.extension().is_some_and(|x| x == "tex") && fs::read(p).is_ok_and(|t| String::from_utf8_lossy(&t).contains("\\documentclass"));
    let has_document = |dir: &&Path| !general(dir) && fs::read_dir(dir).into_iter().flatten().flatten().any(|e| document(&e.path()));
    let around = || folder.ancestors().take(3).find(has_document).filter(|_| !document(&full));
    let chosen = folder.ancestors().find(settled);
    let root = chosen.or_else(around).unwrap_or(folder);
    let file = full.strip_prefix(root).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/");
    Ok(found(root, Some(file), general(root) || (chosen.is_none() && count(root, CROWD) >= CROWD)))
}

/// The project that a file or folder belongs to: the closest folder with Meranti's settings, or else its own.
#[tauri::command(async)]
pub fn locate_project(path: String) -> Result<Located, String> {
    let home = std::env::home_dir().and_then(|h| h.canonicalize().ok());
    locate(Path::new(&path), home.as_deref())
}

/// Copies a file to a new folder beside it that has its name, and gives the path of the copy.
fn own_folder(path: &Path) -> Result<PathBuf, String> {
    let fault = |e: std::io::Error| format!("{}: {e}", path.display());
    let (Some(parent), Some(stem), Some(name)) = (path.parent(), path.file_stem(), path.file_name()) else {
        return Err("Invalid path".into());
    };
    let stem = stem.to_string_lossy();
    for n in 1.. {
        let folder = parent.join(if n == 1 { stem.to_string() } else { format!("{stem}-{n}") });
        match fs::create_dir(&folder) {
            Ok(()) => {
                let copy = folder.join(name);
                return fs::copy(path, &copy).map(|_| copy).map_err(|e| {
                    let _ = fs::remove_dir_all(&folder); // Ours, and of no use.
                    fault(e)
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(fault(e)),
        }
    }
    unreachable!()
}

#[tauri::command(async)]
pub fn give_own_folder(path: String) -> Result<String, String> {
    own_folder(Path::new(&path)).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn list_files(state: State<'_, ProjectState>) -> Result<Vec<Entry>, String> {
    Ok(list_dir(&state.root()?, ""))
}

#[tauri::command(async)]
pub fn read_text(state: State<'_, ProjectState>, path: String) -> Result<String, String> {
    let bytes = fs::read(resolve(&state.root()?, &path)?).map_err(|e| format!("{path}: {e}"))?;
    // Refuse rather than decode lossily: saving would corrupt the original.
    String::from_utf8(bytes).map_err(|_| format!("{path} is not a UTF-8 text file"))
}

#[tauri::command(async)]
pub fn read_binary(
    state: State<'_, ProjectState>,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    let bytes = fs::read(resolve(&state.root()?, &path)?).map_err(|e| format!("{path}: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

fn save(root: &Path, path: &str, content: &str, expected: Option<&str>) -> Result<bool, String> {
    let full = resolve(root, path)?;
    if let Some(expected) = expected {
        match fs::read(&full) {
            Ok(current) if current != expected.as_bytes() => return Ok(false),
            Ok(_) => {}
            // Deleted on disk: saving recreates it, so nothing is lost.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("{path}: {e}")),
        }
    }
    atomic_write(&full, content.as_bytes()).map_err(|e| format!("{path}: {e}"))?;
    Ok(true)
}

/// Save a file. `expected` is the content the editor last saw on disk; if
/// the file has changed since, nothing is written and `false` is returned.
#[tauri::command(async)]
pub fn write_text(
    state: State<'_, ProjectState>,
    path: String,
    content: String,
    expected: Option<String>,
) -> Result<bool, String> {
    save(&state.root()?, &path, &content, expected.as_deref())
}

/// Like `resolve`, for making, moving or deleting the thing itself: a symlink
/// means the link, not what it points to. Names the tree hides are refused.
fn resolve_entry(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let path = Path::new(rel);
    if let Some(name) = rel.split('/').find(|n| HIDDEN.contains(n)) {
        return Err(format!("The name {name} is reserved"));
    }
    match (path.parent().and_then(Path::to_str), path.components().next_back()) {
        (Some(parent), Some(Component::Normal(name))) if !parent.is_empty() => Ok(resolve(root, parent)?.join(name)),
        (Some(_), Some(Component::Normal(name))) => Ok(root.join(name)),
        _ => Err(format!("Invalid path: {rel}")),
    }
}

/// A free place for something new, in a folder that exists.
fn vacant(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let full = resolve_entry(root, rel)?;
    if full.symlink_metadata().is_ok() {
        return Err(format!("{rel} already exists"));
    }
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("{rel}: {e}"))?;
    }
    Ok(full)
}

fn create(root: &Path, path: &str, folder: bool) -> Result<(), String> {
    let full = vacant(root, path)?;
    let made = if folder {
        fs::create_dir(&full)
    } else {
        fs::OpenOptions::new().write(true).create_new(true).open(&full).map(|_| ())
    };
    made.map_err(|e| format!("{path}: {e}"))
}

fn rename(root: &Path, from: &str, to: &str) -> Result<(), String> {
    let source = resolve_entry(root, from)?;
    source.symlink_metadata().map_err(|e| format!("{from}: {e}"))?;
    if Path::new(to).starts_with(from) {
        return Err(format!("{to} is inside {from}, or the same"));
    }
    fs::rename(&source, vacant(root, to)?).map_err(|e| format!("{from}: {e}"))
}

/// `texts` has what the editor holds of files that aren't saved, by their path. Links stay links.
fn duplicate(root: &Path, from: &str, to: &str, texts: &BTreeMap<String, String>) -> Result<(), String> {
    fn copy(from: &Path, to: &Path, rel: &str, texts: &BTreeMap<String, String>) -> std::io::Result<()> {
        let kind = from.symlink_metadata()?.file_type();
        if kind.is_symlink() {
            #[cfg(unix)]
            return std::os::unix::fs::symlink(fs::read_link(from)?, to);
            #[cfg(not(unix))]
            return fs::copy(from, to).map(|_| ());
        }
        if kind.is_dir() {
            fs::create_dir(to)?;
            for e in fs::read_dir(from)? {
                let name = e?.file_name();
                if !HIDDEN.iter().any(|h| name == *h) {
                    copy(&from.join(&name), &to.join(&name), &format!("{rel}/{}", name.to_string_lossy()), texts)?;
                }
            }
            return Ok(());
        }
        if !kind.is_file() {
            return Ok(()); // Reading a pipe would wait forever.
        }
        // Also for its permissions.
        fs::copy(from, to)?;
        texts.get(rel).map_or(Ok(()), |text| fs::write(to, text))
    }
    let source = resolve_entry(root, from)?;
    if Path::new(to).starts_with(from) {
        return Err(format!("{to} is inside {from}, or the same"));
    }
    let target = vacant(root, to)?;
    copy(&source, &target, from, texts).map_err(|e| {
        // Ours, and only half there.
        let _ = if target.is_dir() { fs::remove_dir_all(&target) } else { fs::remove_file(&target) };
        format!("{from}: {e}")
    })
}

/// Copy a file or folder. Never replaces another one.
#[tauri::command(async)]
pub fn duplicate_entry(state: State<'_, ProjectState>, from: String, to: String, texts: BTreeMap<String, String>) -> Result<(), String> {
    duplicate(&state.root()?, &from, &to, &texts)
}

/// Copies a file from outside to a folder of the project, and gives its new path. Never replaces
/// another; the same file again needs no copy.
pub fn add_file(root: &Path, from: &Path, folder: &str) -> Result<String, String> {
    let name = from.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let fault = |e: std::io::Error| format!("{name}: {e}");
    let (stem, ending) = name.rsplit_once('.').filter(|(s, _)| !s.is_empty()).map_or((name.as_str(), String::new()), |(s, e)| (s, format!(".{e}")));
    for n in 1.. {
        let new = if n == 1 { name.clone() } else { format!("{stem}-{n}{ending}") };
        let path = if folder.is_empty() { new } else { format!("{folder}/{new}") };
        let full = resolve_entry(root, &path)?;
        if full.canonicalize().ok().is_some_and(|f| from.canonicalize().is_ok_and(|g| f == g)) {
            return Ok(path);
        }
        match fs::OpenOptions::new().write(true).create_new(true).open(&full) {
            Ok(mut file) => {
                let copied = fs::File::open(from).and_then(|mut source| std::io::copy(&mut source, &mut file));
                return copied.map(|_| path).map_err(|e| {
                    let _ = fs::remove_file(&full); // Ours, and only half there.
                    fault(e)
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                let size = |p: &Path| fs::metadata(p).ok().filter(|m| m.is_file()).map(|m| m.len());
                if size(&full).is_some() && size(&full) == size(from) && fs::read(&full).ok() == fs::read(from).ok() {
                    return Ok(path);
                }
            }
            Err(e) => return Err(fault(e)),
        }
    }
    unreachable!()
}

/// Make an empty file or a folder, with any folders in between.
#[tauri::command(async)]
pub fn create_entry(state: State<'_, ProjectState>, path: String, folder: bool) -> Result<(), String> {
    create(&state.root()?, &path, folder)
}

/// Rename or move a file or folder. Never replaces another one.
#[tauri::command(async)]
pub fn rename_entry(state: State<'_, ProjectState>, from: String, to: String) -> Result<(), String> {
    rename(&state.root()?, &from, &to)
}

/// Move a file or folder to the system's trash. If that isn't possible, it stays.
#[tauri::command(async)]
pub fn trash_entry(state: State<'_, ProjectState>, path: String) -> Result<(), String> {
    let full = resolve_entry(&state.root()?, &path)?;
    trash::delete(full).map_err(|e| format!("Couldn't move {path} to the trash, so it wasn't deleted. {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        (dir, root)
    }

    #[test]
    fn adds_files_from_outside_without_replacing_any() {
        let (_d, root) = project();
        let other = tempfile::tempdir().unwrap();
        let at = |name: &str, text: &str| {
            fs::write(other.path().join(name), text).unwrap();
            other.path().join(name)
        };
        fs::create_dir(root.join("data")).unwrap();
        assert_eq!(add_file(&root, &at("refs.bib", "one"), "").unwrap(), "refs.bib");
        assert_eq!(add_file(&root, &at("refs.bib", "one"), "").unwrap(), "refs.bib");
        assert_eq!(add_file(&root, &at("refs.bib", "two"), "").unwrap(), "refs-2.bib");
        assert_eq!(add_file(&root, &at("refs.bib", "two"), "data").unwrap(), "data/refs.bib");
        assert_eq!(fs::read_to_string(root.join("refs.bib")).unwrap(), "one");
        // Its own file, as when dragged from a file manager.
        assert_eq!(add_file(&root, &root.join("refs-2.bib"), "").unwrap(), "refs-2.bib");
        assert!(add_file(&root, &at("a.bib", "x"), "../x").is_err());
        assert!(add_file(&root, &at("a.bib", "x"), ".git").is_err());
        assert!(add_file(&root, other.path().join("none.bib").as_path(), "").is_err());
        assert!(!root.join("none.bib").exists());
    }

    #[test]
    fn duplicates_have_the_latest_text_and_replace_nothing() {
        let (_d, root) = project();
        fs::create_dir_all(root.join("hw1/figures")).unwrap();
        fs::create_dir_all(root.join("hw1/.meranti")).unwrap();
        fs::write(root.join("hw1/main.tex"), "saved").unwrap();
        fs::write(root.join("hw1/figures/a.png"), "png").unwrap();
        std::os::unix::fs::symlink("/etc", root.join("hw1/link")).unwrap();
        let texts = BTreeMap::from([("hw1/main.tex".to_string(), "typed".to_string())]);
        duplicate(&root, "hw1", "hw2", &texts).unwrap();
        assert_eq!(fs::read_to_string(root.join("hw2/main.tex")).unwrap(), "typed");
        assert_eq!(fs::read_to_string(root.join("hw1/main.tex")).unwrap(), "saved");
        assert!(root.join("hw2/figures/a.png").is_file() && !root.join("hw2/.meranti").exists());
        assert!(root.join("hw2/link").symlink_metadata().unwrap().is_symlink());
        duplicate(&root, "hw1/main.tex", "week/3.tex", &BTreeMap::new()).unwrap();
        assert_eq!(fs::read_to_string(root.join("week/3.tex")).unwrap(), "saved");
        for (from, to) in [("hw1", "hw2"), ("hw1", "hw1/x"), ("hw1/main.tex", "../x.tex"), ("none.tex", "x.tex"), ("hw1/main.tex", ".git/x")] {
            assert!(duplicate(&root, from, to, &BTreeMap::new()).is_err(), "{from} {to}");
        }
        assert_eq!(fs::read_to_string(root.join("hw2/main.tex")).unwrap(), "typed");
    }

    #[test]
    fn a_file_belongs_to_the_project_around_it() {
        let (_d, home) = project();
        for file in ["thesis/meranti.toml", "thesis/parts/one.tex", "notes/a.tex", "loose.tex"] {
            fs::create_dir_all(home.join(file).parent().unwrap()).unwrap();
            fs::write(home.join(file), "x").unwrap();
        }
        let at = |path: &str| locate(&home.join(path), Some(&home)).map(|l| (l.root.strip_prefix(home.to_str().unwrap()).unwrap().to_string(), l.file, l.crowded));
        let file = |name: &str| Some(name.to_string());
        assert_eq!(at("thesis/parts/one.tex").unwrap(), ("/thesis".into(), file("parts/one.tex"), false));
        assert_eq!(at("notes/a.tex").unwrap(), ("/notes".into(), file("a.tex"), false));
        assert_eq!(at("notes").unwrap(), ("/notes".into(), None, false));
        // A chapter goes with its document; a document stands alone.
        fs::create_dir_all(home.join("book/parts")).unwrap();
        fs::write(home.join("book/main.tex"), "\\documentclass{book}").unwrap();
        fs::write(home.join("book/parts/two.tex"), "x").unwrap();
        assert_eq!(at("book/parts/two.tex").unwrap(), ("/book".into(), file("parts/two.tex"), false));
        fs::write(home.join("book/parts/two.tex"), "\\documentclass{article}").unwrap();
        assert_eq!(at("book/parts/two.tex").unwrap().0, "/book/parts");
        fs::remove_dir_all(home.join("book")).unwrap();
        // Settings that ended up in the home folder don't make it a project.
        fs::write(home.join("meranti.toml"), "").unwrap();
        assert_eq!(at("loose.tex").unwrap(), (String::new(), file("loose.tex"), true));
        assert_eq!(at("notes/a.tex").unwrap().0, "/notes");
        assert!(at("none.tex").unwrap_err().contains("There is no"));
        assert_eq!((count(&home, 100), count(&home, 3)), (8, 3));
        fs::create_dir(home.join("loose")).unwrap();
        assert_eq!(own_folder(&home.join("loose.tex")).unwrap(), home.join("loose-2/loose.tex"));
        assert!(home.join("loose.tex").exists());
    }

    #[test]
    fn environments_of_python_are_not_listed() {
        let (_d, root) = project();
        for dir in [".venv/lib", "env/lib", "scripts/__pycache__"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        fs::write(root.join("env/pyvenv.cfg"), "").unwrap();
        fs::write(root.join("scripts/a.py"), "").unwrap();
        let tree = list_dir(&root, "");
        assert_eq!(tree.iter().map(|e| e.path.as_str()).collect::<Vec<_>>(), ["scripts"]);
        assert_eq!(tree[0].children.as_ref().unwrap().len(), 1);
    }

    #[test]
    fn resolve_keeps_paths_inside_the_root() {
        let (_d, root) = project();
        assert!(resolve(&root, "a/new.tex").is_ok());
        for bad in ["", "../x", "a/../../x", "/etc/passwd"] {
            assert!(resolve(&root, bad).is_err(), "{bad} should be rejected");
        }
    }

    #[cfg(unix)]
    #[test]
    fn resolve_rejects_symlinks_leading_outside() {
        let (_d, root) = project();
        let (_o, outside) = project();
        std::os::unix::fs::symlink(&outside, root.join("link")).unwrap();
        assert!(resolve(&root, "link/x.tex").is_err());
    }

    #[test]
    fn save_refuses_to_clobber_outside_changes() {
        let (_d, root) = project();
        fs::write(root.join("a.tex"), "theirs").unwrap();
        assert!(!save(&root, "a.tex", "mine", Some("old")).unwrap());
        assert_eq!(fs::read_to_string(root.join("a.tex")).unwrap(), "theirs");
        assert!(save(&root, "a.tex", "mine", Some("theirs")).unwrap());
        assert_eq!(fs::read_to_string(root.join("a.tex")).unwrap(), "mine");
    }

    #[cfg(unix)]
    #[test]
    fn save_keeps_permissions_and_symlinks() {
        use std::os::unix::fs::PermissionsExt;
        let (_d, root) = project();
        fs::write(root.join("real.tex"), "x").unwrap();
        fs::set_permissions(root.join("real.tex"), fs::Permissions::from_mode(0o640)).unwrap();
        std::os::unix::fs::symlink("real.tex", root.join("link.tex")).unwrap();
        save(&root, "link.tex", "y", None).unwrap();
        assert!(root.join("link.tex").symlink_metadata().unwrap().is_symlink());
        assert_eq!(fs::read_to_string(root.join("real.tex")).unwrap(), "y");
        let mode = fs::metadata(root.join("real.tex")).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o640);
    }

    #[test]
    fn creates_and_renames_without_replacing() {
        let (_d, root) = project();
        create(&root, "parts/one.tex", false).unwrap();
        create(&root, "figures", true).unwrap();
        assert!(create(&root, "parts/one.tex", false).unwrap_err().contains("already exists"));
        fs::write(root.join("parts/one.tex"), "text").unwrap();
        fs::write(root.join("two.tex"), "other").unwrap();
        assert!(rename(&root, "parts/one.tex", "two.tex").is_err());
        assert_eq!(fs::read_to_string(root.join("two.tex")).unwrap(), "other");
        rename(&root, "parts/one.tex", "new/deep/one.tex").unwrap();
        assert_eq!(fs::read_to_string(root.join("new/deep/one.tex")).unwrap(), "text");
        rename(&root, "new", "chapters").unwrap();
        assert!(root.join("chapters/deep/one.tex").exists());
        assert!(rename(&root, "chapters", "chapters/inner").is_err());
        for bad in ["../x", "/x", "", ".", "..", "a/../../x", ".git/hooks/post-commit", ".meranti"] {
            assert!(create(&root, bad, false).is_err(), "{bad} should be rejected");
            assert!(rename(&root, "two.tex", bad).is_err(), "{bad} should be rejected");
        }
    }

    #[cfg(unix)]
    #[test]
    fn renames_a_link_but_never_reaches_through_it() {
        let (_d, root) = project();
        let (_o, outside) = project();
        fs::write(outside.join("theirs.tex"), "x").unwrap();
        std::os::unix::fs::symlink(&outside, root.join("link")).unwrap();
        assert!(rename(&root, "link/theirs.tex", "mine.tex").is_err());
        assert!(create(&root, "link/new.tex", false).is_err());
        rename(&root, "link", "renamed").unwrap();
        assert!(root.join("renamed").symlink_metadata().unwrap().is_symlink());
        assert!(outside.join("theirs.tex").exists());
    }

    #[test]
    fn tree_and_main_file() {
        let (_d, root) = project();
        fs::create_dir_all(root.join("chapters")).unwrap();
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join("chapters/one.tex"), "\\section{One}").unwrap();
        fs::write(root.join("appendix.tex"), "% \\documentclass{x}").unwrap();
        fs::write(root.join("main.tex"), "\\documentclass{article}").unwrap();
        let tree = list_dir(&root, "");
        let names: Vec<_> = tree.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["chapters", "appendix.tex", "main.tex"]);
        assert_eq!(main_file(&root).as_deref(), Some("main.tex"));
    }

    #[test]
    fn documents_and_what_they_include() {
        let (_d, root) = project();
        let put = |path: &str, text: &str| {
            fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
            fs::write(root.join(path), text).unwrap();
        };
        let found = || documents(&root, &list_dir(&root, "")).into_iter().map(|d| (d.path, d.parts.join(" "))).collect::<Vec<_>>();
        let pair = |a: &str, b: &str| (a.to_string(), b.to_string());
        put("sub.tex", "\\documentclass[hw1]{subfiles}");
        assert_eq!(found(), [pair("sub.tex", "")]);
        put("hw1.tex", "\\documentclass\n[a4paper]{article}\\input{macros}% \\input{none}\n\\subfile{sub}");
        put("macros.tex", "\\input{hw1}\\input{deep/x.tex}");
        put("deep/x.tex", "\\input{y}");
        put("deep/y.tex", "");
        put("two/main.tex", "\\documentclass{article}\\import{../deep}{y}\\input{../whole}");
        put("whole.tex", "\\documentclass{article}");
        assert_eq!(found(), [pair("hw1.tex", "macros.tex sub.tex deep/x.tex deep/y.tex"), pair("two/main.tex", "deep/y.tex whole.tex")]);
    }
}
