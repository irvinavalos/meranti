//! Downloading common packages ahead of time, for working offline. Tectonic
//! downloads what a document uses, so this compiles documents that use a lot.

use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

/// What the user sees while each is downloading, and the document.
const DOCUMENTS: &[(&str, &str)] = &[
    ("Articles", include_str!("common/writing.tex")),
    ("Maths", include_str!("common/maths.tex")),
    ("Drawings and plots", include_str!("common/drawing.tex")),
    ("Slides", include_str!("common/slides.tex")),
    ("Theses and bibliographies", include_str!("common/thesis.tex")),
];
const REFERENCES: &str = include_str!("common/refs.bib");
const CLASSES: &[&str] = &[
    "book", "letter", "scrartcl", "scrreprt", "scrbook", "memoir", "IEEEtran", "acmart", "elsarticle", "revtex4-2",
    "llncs", "amsart", "standalone",
];

#[derive(Default)]
pub struct PackagesState {
    running: Mutex<()>,
    cancel: Mutex<Arc<AtomicBool>>,
}

#[derive(Serialize, Clone)]
pub struct Progress {
    done: usize,
    total: usize,
    name: String,
}

#[derive(Serialize)]
pub struct Downloaded {
    cancelled: bool,
    /// Names of the documents that didn't work.
    failed: Vec<String>,
}

fn class_document(class: &str) -> String {
    let title = if matches!(class, "letter" | "standalone") {
        ""
    } else {
        "\\title{T}\\author{A}\\maketitle\\section{S}"
    };
    format!("\\documentclass{{{class}}}\n\\begin{{document}}\n{title} Text $x$\n\\end{{document}}\n")
}

/// Continues after a failure, as each document brings its own packages.
fn download(tools: &Path, cancel: &AtomicBool, mut report: impl FnMut(Progress)) -> Result<Downloaded, String> {
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    fs::write(dir.path().join("refs.bib"), REFERENCES).map_err(|e| e.to_string())?;
    let mut documents: Vec<_> = DOCUMENTS.iter().map(|(n, d)| (n.to_string(), d.to_string())).collect();
    documents.extend(CLASSES.iter().map(|c| (format!("Class {c}"), class_document(c))));

    for (name, main, others) in crate::templates::documents() {
        for (path, text) in others {
            fs::write(dir.path().join(path), text).map_err(|e| e.to_string())?;
        }
        documents.push((format!("Template {name}"), main.to_string()));
    }

    let total = documents.len();
    let mut failed = vec![];
    for (done, (name, text)) in documents.into_iter().enumerate() {
        report(Progress { done, total, name: name.clone() });
        fs::write(dir.path().join("common.tex"), text).map_err(|e| e.to_string())?;
        let mut cmd = super::tectonic(tools);
        cmd.args(["-X", "compile", "--untrusted", "common.tex"]).current_dir(dir.path());
        let result = super::run(cmd, cancel, |_| {}).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => super::NO_TECTONIC.to_string(),
            _ => format!("Couldn't start the LaTeX engine: {e}"),
        })?;
        match result {
            None => return Ok(Downloaded { cancelled: true, failed }),
            Some((true, _)) => {}
            Some((false, output)) if super::no_bundle(&output) => {
                return Err("Couldn't reach the package server. Check your internet connection, then try again.".into());
            }
            Some((false, output)) => {
                eprintln!("downloading packages, {name}: {output}");
                failed.push(name);
            }
        }
    }
    Ok(Downloaded { cancelled: false, failed })
}

/// Runs beside normal compiling. Reports to the UI as `packages-progress`.
#[tauri::command(async)]
pub fn download_packages(app: AppHandle, state: State<'_, PackagesState>) -> Result<Downloaded, String> {
    let Ok(_turn) = state.running.try_lock() else {
        return Err("The packages are already being downloaded.".into());
    };
    let mine = Arc::new(AtomicBool::new(false));
    *state.cancel.lock().map_err(|e| e.to_string())? = mine.clone();
    download(&super::tools(&app)?, &mine, |p| {
        let _ = app.emit("packages-progress", p);
    })
}

#[tauri::command]
pub fn cancel_packages(state: State<'_, PackagesState>) {
    if let Ok(current) = state.cancel.lock() {
        current.store(true, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Needs the bundled tools and, the first time, a network and some minutes.
    #[test]
    #[ignore]
    fn common_documents_compile() {
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        let mut seen = 0;
        let result = download(&tools, &AtomicBool::new(false), |_| seen += 1).unwrap();
        assert!(!result.cancelled && result.failed.is_empty(), "{:?}", result.failed);
        assert_eq!(seen, DOCUMENTS.len() + CLASSES.len() + crate::templates::documents().count());
        assert!(download(&tools, &AtomicBool::new(true), |_| {}).unwrap().cancelled);
    }
}
