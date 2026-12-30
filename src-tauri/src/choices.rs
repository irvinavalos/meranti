//! Settings, snippets and preambles as a file, to take them to another computer or give them to
//! someone. The UI knows what is in it; the places come from the system's own dialog.

use std::fs;

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

use crate::project;

const MAX_SIZE: u64 = 20_000_000;

/// A dialog that starts at home: in an AppImage, the system would start in a folder of the app.
pub fn from_home(app: &AppHandle, title: &str) -> FileDialogBuilder<tauri::Wry> {
    let dialog = app.dialog().file().set_title(title);
    match app.path().home_dir() {
        Ok(home) => dialog.set_directory(home),
        Err(_) => dialog,
    }
}

/// Returns where it went; `None` if the user didn't choose a place.
#[tauri::command(async)]
pub fn save_choices(app: AppHandle, name: String, text: String) -> Result<Option<String>, String> {
    let dialog = from_home(&app, "Save as a file").add_filter("Meranti settings", &["json"]).set_file_name(name);
    let Some(to) = dialog.blocking_save_file() else { return Ok(None) };
    let mut to = to.into_path().map_err(|e| e.to_string())?;
    if to.extension().is_none() {
        to.set_extension("json");
        // The dialog asked about the name without the ending.
        if to.exists() {
            return Err(format!("{} already exists. Choose it by its full name to replace it.", to.display()));
        }
    }
    project::atomic_write(&to, text.as_bytes()).map_err(|e| format!("{}: {e}", to.display()))?;
    Ok(Some(to.to_string_lossy().into_owned()))
}

/// What is in a file that the user chooses.
#[tauri::command(async)]
pub fn open_choices(app: AppHandle) -> Result<Option<String>, String> {
    let dialog = from_home(&app, "A file that was saved with Meranti").add_filter("Meranti settings", &["json"]);
    let Some(from) = dialog.blocking_pick_file() else { return Ok(None) };
    let from = from.into_path().map_err(|e| e.to_string())?;
    let failed = |e| format!("{}: {e}", from.display());
    if fs::metadata(&from).map_err(failed)?.len() > MAX_SIZE {
        return Err(format!("{} is too large to be a file of settings.", from.display()));
    }
    fs::read_to_string(&from).map(Some).map_err(failed)
}
