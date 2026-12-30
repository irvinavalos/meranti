//! Themes the user wrote, as CSS files in the app's own folder, and the fonts of this computer.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::outside;

/// More than any theme needs; keeps a wrong file from stalling the UI.
const MAX_SIZE: u64 = 512 * 1024;

#[derive(Default)]
pub struct ThemeWatch(Mutex<Option<RecommendedWatcher>>);

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Theme {
    /// The file's name without `.css`.
    name: String,
    css: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Font {
    name: String,
    /// Whether all letters are equally wide.
    mono: bool,
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("themes");
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    Ok(dir)
}

fn read_themes(dir: &Path) -> Vec<Theme> {
    let mut found: Vec<Theme> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let fits = fs::metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= MAX_SIZE);
            if !fits || path.extension()? != "css" {
                return None;
            }
            Some(Theme { name: path.file_stem()?.to_str()?.to_string(), css: fs::read_to_string(&path).ok()? })
        })
        .collect();
    found.sort_by_key(|t| t.name.to_lowercase());
    found
}

/// Under a name that is still free, so that no theme is overwritten.
fn add_theme(dir: &Path, wanted: &str, css: &str) -> std::io::Result<String> {
    for n in 1.. {
        let name = if n == 1 { wanted.to_string() } else { format!("{wanted}-{n}") };
        match fs::File::create_new(dir.join(format!("{name}.css"))) {
            Ok(mut file) => {
                file.write_all(css.as_bytes())?;
                return Ok(name);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e),
        }
    }
    unreachable!()
}

fn watch(app: AppHandle, dir: &Path) -> notify::Result<RecommendedWatcher> {
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if res.is_ok_and(|ev| !ev.kind.is_access()) {
            let _ = tx.send(());
        }
    })?;
    watcher.watch(dir, RecursiveMode::NonRecursive)?;
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(100)).is_ok() {}
            let _ = app.emit("themes-changed", ());
        }
    });
    Ok(watcher)
}

/// From then on, `themes-changed` tells the UI to ask again.
#[tauri::command(async)]
pub fn list_themes(app: AppHandle, state: State<'_, ThemeWatch>) -> Result<Vec<Theme>, String> {
    let dir = folder(&app)?;
    let mut watcher = state.0.lock().map_err(|e| e.to_string())?;
    if watcher.is_none() {
        *watcher = watch(app, &dir).map_err(|e| eprintln!("themes aren't watched: {e}")).ok();
    }
    Ok(read_themes(&dir))
}

/// Returns its name.
#[tauri::command(async)]
pub fn create_theme(app: AppHandle, css: String) -> Result<String, String> {
    add_theme(&folder(&app)?, "my-theme", &css).map_err(|e| format!("Couldn't create the theme: {e}"))
}

/// Themes from a file of settings. Returns the name of each here, which is another one if there
/// is a different theme with its name.
fn take_themes(dir: &Path, themes: &[Theme]) -> Result<Vec<String>, String> {
    let there = read_themes(dir);
    let mut names = vec![];
    for t in themes {
        let plain = !t.name.is_empty() && !t.name.starts_with('.') && !t.name.contains(['/', '\\', '\0']) && t.css.len() as u64 <= MAX_SIZE;
        if !plain {
            return Err(format!("The theme {} can't be used.", t.name));
        }
        names.push(match there.iter().find(|o| o.css == t.css) {
            Some(same) => same.name.clone(),
            None => add_theme(dir, &t.name, &t.css).map_err(|e| format!("The theme {}: {e}", t.name))?,
        });
    }
    Ok(names)
}

#[tauri::command(async)]
pub fn add_themes(app: AppHandle, themes: Vec<Theme>) -> Result<Vec<String>, String> {
    take_themes(&folder(&app)?, &themes)
}

#[tauri::command(async)]
pub fn open_themes_folder(app: AppHandle) -> Result<(), String> {
    show(&folder(&app)?, "Your themes")
}

/// Those of everything that comes with the app.
#[tauri::command(async)]
pub fn open_licences(app: AppHandle) -> Result<(), String> {
    show(&app.path().resource_dir().map_err(|e| e.to_string())?.join("licences"), "The licences")
}

fn show(dir: &Path, what: &str) -> Result<(), String> {
    outside::open(dir).map_err(|_| format!("Couldn't open a file manager. {what} are in {}", dir.display()))
}

fn parse_fonts(list: &str) -> Vec<Font> {
    let mut fonts: Vec<Font> = vec![];
    for line in list.lines() {
        let Some((name, spacing)) = line.split_once('\t') else { continue };
        // Names that start with a dot are internal to the system.
        if name.is_empty() || name.starts_with('.') {
            continue;
        }
        // Fontconfig: 90 is two widths (CJK), 100 is one, 110 fills the cell.
        let mono = matches!(spacing, "90" | "100" | "110");
        match fonts.iter_mut().find(|f| f.name == name) {
            Some(f) => f.mono |= mono,
            None => fonts.push(Font { name: name.to_string(), mono }),
        }
    }
    fonts.sort_by_key(|f| f.name.to_lowercase());
    fonts
}

#[tauri::command(async)]
pub fn list_fonts() -> Result<Vec<Font>, String> {
    let out = outside::command("fc-list")
        .args(["--format", "%{family[0]}\t%{spacing}\n"])
        .output()
        .map_err(|e| format!("Couldn't list the fonts of this computer (fc-list): {e}"))?;
    Ok(parse_fonts(&String::from_utf8_lossy(&out.stdout)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn themes_from_a_file_replace_none() {
        let dir = tempfile::tempdir().unwrap();
        let theme = |name: &str, css: &str| Theme { name: name.into(), css: css.into() };
        assert_eq!(take_themes(dir.path(), &[theme("sea", "a"), theme("sky", "b")]).unwrap(), ["sea", "sky"]);
        assert_eq!(take_themes(dir.path(), &[theme("sea", "a"), theme("sky", "c")]).unwrap(), ["sea", "sky-2"]);
        assert_eq!(read_themes(dir.path()).len(), 3);
        for bad in ["../x", "", ".x", "a\\b"] {
            assert!(take_themes(dir.path(), &[theme(bad, "z")]).is_err());
        }
    }

    #[test]
    fn themes_are_css_files_and_never_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("notes.txt"), "x").unwrap();
        fs::create_dir(dir.path().join("folder.css")).unwrap();
        assert_eq!(add_theme(dir.path(), "my-theme", "a").unwrap(), "my-theme");
        assert_eq!(add_theme(dir.path(), "my-theme", "b").unwrap(), "my-theme-2");
        let theme = |name: &str, css: &str| Theme { name: name.into(), css: css.into() };
        assert_eq!(read_themes(dir.path()), [theme("my-theme", "a"), theme("my-theme-2", "b")]);
    }

    #[test]
    fn fonts_are_listed_once() {
        let fonts = parse_fonts("Zed\t\nabc Mono\t\nabc Mono\t100\n.Hidden\t\n\t\n");
        let font = |name: &str, mono| Font { name: name.into(), mono };
        assert_eq!(fonts, [font("abc Mono", true), font("Zed", false)]);
    }
}
