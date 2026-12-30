//! Files dropped on the window from elsewhere, or chosen in the system's dialog. The page only gets their names,
//! and asks for them by number, so it can't name a file outside the project.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, State, Window, WindowEvent};
use tauri_plugin_dialog::DialogExt;

use crate::project::{self, ProjectState};

const MAX_SIZE: u64 = 100_000_000;

#[derive(Default)]
pub struct Dropped(Mutex<Vec<PathBuf>>);

#[derive(Serialize, Clone)]
struct Drop {
    /// In the page's own pixels.
    x: f64,
    y: f64,
    names: Vec<String>,
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::DragDrop(DragDropEvent::Drop { paths, position }) = event else { return };
    if paths.is_empty() {
        return; // Text.
    }
    let at = position.to_logical::<f64>(window.scale_factor().unwrap_or(1.0));
    let names = names(paths);
    *window.state::<Dropped>().0.lock().unwrap() = paths.clone();
    let _ = window.emit("dropped", Drop { x: at.x, y: at.y, names });
}

/// Where the first of them is, to open it while there is no project.
#[tauri::command]
pub fn dropped_path(state: State<'_, Dropped>) -> Option<String> {
    state.0.lock().unwrap().first().map(|p| p.to_string_lossy().into_owned())
}

/// Asks for files, which then count as dropped, and gives their names.
#[tauri::command(async)]
pub fn choose_files(app: AppHandle, state: State<'_, Dropped>) -> Vec<String> {
    let chosen = app.dialog().file().set_title("Add files to the project").blocking_pick_files().unwrap_or_default();
    let paths: Vec<PathBuf> = chosen.into_iter().filter_map(|p| p.into_path().ok()).collect();
    let names = names(&paths);
    *state.0.lock().unwrap() = paths;
    names
}

/// Copies one of the files to a folder of the project, and gives its path there.
#[tauri::command(async)]
pub fn add_dropped(state: State<'_, Dropped>, project: State<'_, ProjectState>, number: usize, folder: String) -> Result<String, String> {
    project::add_file(&project.root()?, &checked(&state, number)?, &folder)
}

/// What is in one of the files.
#[tauri::command(async)]
pub fn read_dropped(state: State<'_, Dropped>, number: usize) -> Result<tauri::ipc::Response, String> {
    let path = checked(&state, number)?;
    fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| format!("{}: {e}", path.display()))
}

fn names(paths: &[PathBuf]) -> Vec<String> {
    paths.iter().map(|p| p.file_name().unwrap_or_default().to_string_lossy().into_owned()).collect()
}

/// One of the files dropped last, if it can be read at once.
fn checked(state: &Dropped, number: usize) -> Result<PathBuf, String> {
    let path = state.0.lock().unwrap().get(number).cloned().ok_or("That file isn't there any more.")?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let meta = fs::metadata(&path).map_err(|e| format!("{name}: {e}"))?;
    // Reading a pipe would wait forever.
    if !meta.is_file() || meta.len() > MAX_SIZE {
        return Err(format!("{name} isn't a file, or is larger than 100 MB."));
    }
    Ok(path)
}
