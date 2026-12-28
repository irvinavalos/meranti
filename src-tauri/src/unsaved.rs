//! Copies of text that isn't saved yet, to get it back after a crash. They are
//! kept with the app's own data; the project itself is never touched.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::project::ProjectState;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Unsaved {
    text: String,
    /// What was on disk when it was last read or written.
    saved: String,
}

type Files = HashMap<String, Unsaved>;

#[derive(Serialize, Deserialize)]
struct Kept {
    root: PathBuf,
    files: Files,
}

/// The copies of one project. Only one window has them at a time, as those of
/// another that is still open aren't lost.
struct Store {
    root: PathBuf,
    file: PathBuf,
    lock: File,
}

impl Drop for Store {
    /// Closing the file isn't enough: a program that is just being started holds it for a moment too.
    fn drop(&mut self) {
        let _ = self.lock.unlock();
    }
}

#[derive(Default)]
pub struct UnsavedState(Mutex<Option<Store>>);

/// FNV-1a, as the standard hash may differ in the next version.
fn hash(path: &Path) -> u64 {
    path.as_os_str().as_encoded_bytes().iter().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x0100_0000_01b3))
}

impl Store {
    /// None if another window has this project open.
    fn open(dir: &Path, root: &Path) -> std::io::Result<Option<Store>> {
        fs::create_dir_all(dir)?;
        let name = format!("{:016x}", hash(root));
        let lock = File::options().create(true).write(true).truncate(false).open(dir.join(format!("{name}.lock")))?;
        if lock.try_lock().is_err() {
            return Ok(None);
        }
        Ok(Some(Store { root: root.into(), file: dir.join(format!("{name}.json")), lock }))
    }

    fn read(&self) -> Files {
        let kept = fs::read(&self.file).ok().and_then(|b| serde_json::from_slice::<Kept>(&b).ok());
        kept.filter(|k| k.root == self.root).map(|k| k.files).unwrap_or_default()
    }

    fn write(&self, files: Files) -> std::io::Result<()> {
        if files.is_empty() {
            return match fs::remove_file(&self.file) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
                _ => Ok(()),
            };
        }
        // Only for the user's eyes, which is how these are made.
        let mut tmp = tempfile::NamedTempFile::new_in(self.file.parent().unwrap())?;
        tmp.write_all(&serde_json::to_vec(&Kept { root: self.root.clone(), files })?)?;
        tmp.as_file().sync_all()?;
        tmp.persist(&self.file).map_err(|e| e.error)?;
        Ok(())
    }
}

/// What was unsaved in the open project when it was last left without being closed.
#[tauri::command(async)]
pub fn lost_text(app: AppHandle, project: State<'_, ProjectState>, state: State<'_, UnsavedState>) -> Result<Files, String> {
    let root = project.root()?;
    let mut store = state.0.lock().unwrap();
    if store.as_ref().is_none_or(|s| s.root != root) {
        *store = None; // Lets go of the last one first.
        let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("unsaved");
        *store = Store::open(&dir, &root).map_err(|e| format!("Unsaved text can't be kept for after a crash: {e}"))?;
    }
    Ok(store.as_ref().map(Store::read).unwrap_or_default())
}

/// Keeps these instead of what was kept before. `root` is the project they are from.
#[tauri::command(async)]
pub fn keep_text(state: State<'_, UnsavedState>, root: PathBuf, files: Files) -> Result<(), String> {
    match state.0.lock().unwrap().as_ref().filter(|s| s.root == root) {
        Some(store) => store.write(files).map_err(|e| format!("Unsaved text can't be kept for after a crash: {e}")),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_text_for_one_window_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let open = |root: &str| Store::open(dir.path(), Path::new(root)).unwrap();
        let files = Files::from([("a.tex".into(), Unsaved { text: "new\r\n😀".into(), saved: "old".into() })]);
        let one = open("/p/one").unwrap();
        assert!(one.read().is_empty());
        one.write(files.clone()).unwrap();
        assert!(open("/p/one").is_none());
        assert!(open("/p/two").unwrap().read().is_empty());
        drop(one);
        let again = open("/p/one").unwrap();
        assert_eq!(again.read(), files);
        again.write(Files::new()).unwrap();
        again.write(Files::new()).unwrap();
        assert!(again.read().is_empty());
        let copy = again.lock.try_clone().unwrap();
        drop(again);
        assert!(open("/p/one").is_some());
        drop(copy);
    }
}
