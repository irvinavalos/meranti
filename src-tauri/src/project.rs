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
use tauri::{AppHandle, Emitter, State};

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

/// Folder passed on the command line: `meranti ~/papers/thesis`.
#[tauri::command]
pub fn startup_project() -> Option<String> {
    std::env::args_os()
        .nth(1)
        .map(|p| crate::outside::from_start(p.into()))
        .filter(|p| p.is_dir())
        .map(|p| p.to_string_lossy().into_owned())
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
