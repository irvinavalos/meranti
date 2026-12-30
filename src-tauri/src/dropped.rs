//! Files dropped on the window from elsewhere. The page only gets their names,
//! and asks for them by number, so it can't name a file outside the project.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{DragDropEvent, Emitter, Manager, State, Window, WindowEvent};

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
    let names = paths.iter().map(|p| p.file_name().unwrap_or_default().to_string_lossy().into_owned()).collect();
    *window.state::<Dropped>().0.lock().unwrap() = paths.clone();
    let _ = window.emit("dropped", Drop { x: at.x, y: at.y, names });
}

/// Where the first of them is, to open it while there is no project.
#[tauri::command]
pub fn dropped_path(state: State<'_, Dropped>) -> Option<String> {
    state.0.lock().unwrap().first().map(|p| p.to_string_lossy().into_owned())
}

/// What is in one of the files dropped last.
#[tauri::command(async)]
pub fn read_dropped(state: State<'_, Dropped>, number: usize) -> Result<tauri::ipc::Response, String> {
    let path = state.0.lock().unwrap().get(number).cloned().ok_or("That file isn't there any more.")?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let meta = fs::metadata(&path).map_err(|e| format!("{name}: {e}"))?;
    // Reading a pipe would wait forever.
    if !meta.is_file() || meta.len() > MAX_SIZE {
        return Err(format!("{name} isn't a file, or is larger than 100 MB."));
    }
    fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| format!("{name}: {e}"))
}
