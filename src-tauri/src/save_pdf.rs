//! Putting the PDF where the user wants it, which is usually outside the project.
//! The place comes from the system's own dialog, never from the UI.

use std::fs;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::compile::CompileState;
use crate::project::{self, ProjectState};

/// Copies the PDF at `from` to `to`, and returns where it went.
fn copy(from: &Path, to: PathBuf) -> Result<PathBuf, String> {
    let named = to.extension().is_some_and(|x| x.eq_ignore_ascii_case("pdf"));
    let mut name = to.into_os_string();
    if !named {
        name.push(".pdf");
    }
    let to = PathBuf::from(name);
    // The dialog asked about the name without the ending.
    if !named && to.exists() {
        return Err(format!("{} already exists. Choose it by its full name to replace it.", to.display()));
    }
    let pdf = fs::read(from).map_err(|e| format!("{}: {e}", from.display()))?;
    project::atomic_write(&to, &pdf).map_err(|e| format!("{}: {e}", to.display()))?;
    Ok(to)
}

/// `None` if the user didn't choose a place.
#[tauri::command(async)]
pub fn save_pdf(app: AppHandle, state: State<'_, ProjectState>, builds: State<'_, CompileState>, path: String, name: String) -> Result<Option<String>, String> {
    let root = state.root()?;
    let from = project::resolve(&root, &path)?;
    let dialog = app.dialog().file().set_title("Save the PDF").add_filter("PDF", &["pdf"]).set_directory(&root).set_file_name(name);
    let Some(to) = dialog.blocking_save_file() else { return Ok(None) };
    let to = to.into_path().map_err(|e| e.to_string())?;
    let to = builds.between_builds(|| copy(&from, to))?;
    Ok(Some(to.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pdf_is_copied_with_its_ending_and_never_over_another_unasked() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name);
        fs::write(at("main.pdf"), "new").unwrap();
        fs::write(at("old.pdf"), "old").unwrap();
        assert_eq!(copy(&at("main.pdf"), at("Week 2.v1")).unwrap(), at("Week 2.v1.pdf"));
        assert_eq!(fs::read_to_string(at("Week 2.v1.pdf")).unwrap(), "new");
        assert!(copy(&at("main.pdf"), at("old")).unwrap_err().contains("already exists"));
        assert_eq!(fs::read_to_string(at("old.pdf")).unwrap(), "old");
        // The dialog has asked about this one.
        copy(&at("main.pdf"), at("old.pdf")).unwrap();
        assert_eq!(fs::read_to_string(at("old.pdf")).unwrap(), "new");
        assert!(copy(&at("none.pdf"), at("x.pdf")).is_err());
    }
}
