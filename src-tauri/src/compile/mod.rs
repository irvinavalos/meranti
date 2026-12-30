//! Compiling a project with either the bundled Tectonic or an installed TeX Live.

mod log;
pub mod packages;

use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::project::{self, BUILD_DIR, ProjectState};
use log::{Diagnostic, Severity};

pub const CONFIG_FILE: &str = "meranti.toml";
/// Read as long as a project has no other, and renamed when the settings change.
pub const OLD_CONFIG_FILE: &str = "underleaf.toml";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum EngineKind {
    #[default]
    Tectonic,
    Texlive,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Settings {
    #[serde(default)]
    pub engine: EngineKind,
    /// Main file relative to the project root; `None` means detect it.
    pub main: Option<String>,
    /// Language for checking spelling, like `en-GB`; `None` leaves it to the app's settings.
    #[serde(default)]
    pub language: Option<String>,
    /// Sets of snippets that are on; `None` means those the user has on by default.
    #[serde(default)]
    pub snippets: Option<Vec<String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileResult {
    pub cancelled: bool,
    /// Project-relative path of the PDF, if this run produced one.
    pub pdf: Option<String>,
    pub diagnostics: Vec<Diagnostic>,
    pub log: String,
    pub millis: u64,
    /// What the user can do about a failure the diagnostics don't explain.
    pub hint: Option<String>,
    /// Whether having downloaded common packages might have helped.
    pub offer_packages: bool,
    /// False if a quick build changed numbering that this PDF doesn't show yet.
    pub settled: bool,
    /// Nothing is wrong, but there is no text yet and so no page.
    pub empty: bool,
}

/// One build at a time; starting a build cancels the previous one.
#[derive(Default)]
pub struct CompileState {
    running: Mutex<()>,
    cancel: Mutex<Arc<AtomicBool>>,
}

impl CompileState {
    /// Runs `job` while no build is writing.
    pub fn between_builds<T>(&self, job: impl FnOnce() -> T) -> T {
        let _turn = self.running.lock().unwrap_or_else(|e| e.into_inner());
        job()
    }
}

struct Job<'a> {
    /// Name of the main file, whose folder is the working directory.
    file: &'a str,
    out: &'a Path,
    tools: &'a Path,
    source: &'a str,
    /// Files in the project that an earlier build elsewhere made, and that
    /// would be read in place of the ones in `out`.
    leftovers: &'a [PathBuf],
    /// Do a single pass with the files an earlier build left in `out`.
    quick: bool,
}

trait Engine {
    fn command(&self, job: &Job) -> Command;
    fn diagnostics(&self, stderr: &str, tex_log: &str) -> Vec<Diagnostic>;
    fn missing(&self) -> &'static str;
    fn hint(&self, stderr: &str, tex_log: &str) -> Option<&'static str>;
}

const NO_TECTONIC: &str = "The bundled LaTeX engine is missing. Run `pnpm fetch-tools`, then rebuild Meranti.";

fn tectonic(tools: &Path) -> Command {
    let mut cmd = crate::outside::command(tools.join("tectonic"));
    // Tectonic looks for `tectonic-biber` on PATH before plain `biber`.
    let mut path = vec![tools.to_path_buf()];
    path.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()));
    if let Ok(path) = std::env::join_paths(path) {
        cmd.env("PATH", path);
    }
    cmd
}

/// What to do about things Tectonic can't do at all.
fn beyond_tectonic(stderr: &str) -> Option<&'static str> {
    if stderr.lines().any(|l| l.contains("image inclusion failed for") && l.to_lowercase().contains(".eps\"")) {
        return Some(
            "The built-in engine can't include this EPS image. Convert it to PDF, or switch this project to TeX Live.",
        );
    }
    stderr.contains("failed to create linebreak iterator").then_some(
        "The built-in engine can't break lines in this language (such as Korean, Chinese, Japanese or Thai). Switch this project to TeX Live, with its packages for that language installed.",
    )
}

/// Whether Tectonic had nothing cached and no connection either.
fn no_bundle(stderr: &str) -> bool {
    stderr.contains("this bundle isn't cached") || stderr.contains("couldn't get it from the internet")
}

/// Whether there is no PDF only because the document has no text, as when it is new.
/// Takes out what the engine says about that, which reads like a fault.
fn no_text_yet(tex_log: &str, diagnostics: &mut Vec<Diagnostic>) -> bool {
    let of_that = |d: &Diagnostic| d.message.contains(".xdv\"") && (d.message.starts_with("cannot open") || d.message.starts_with("did not produce"));
    if !tex_log.contains("No pages of output.") || diagnostics.iter().any(|d| d.severity == Severity::Error && !of_that(d)) {
        return false;
    }
    diagnostics.retain(|d| !of_that(d));
    true
}

struct Tectonic;
struct TexLive;

impl Engine for Tectonic {
    fn command(&self, job: &Job) -> Command {
        let mut cmd = tectonic(job.tools);
        cmd.args(["-X", "compile", "--synctex", "--keep-logs", "--keep-intermediates"])
            .args(["-Z", "continue-on-errors", "--outdir"])
            .arg(job.out);
        if job.quick {
            // `--untrusted` would ignore the search path. Without it, running
            // commands stays off unless asked for; a test covers that.
            let mut search = std::ffi::OsString::from("search-path=");
            search.push(job.out);
            cmd.args(["--reruns", "0", "-Z"]).arg(search);
            for file in job.leftovers {
                cmd.arg("--hide").arg(file);
            }
        } else {
            cmd.arg("--untrusted");
        }
        cmd.arg(job.file);
        cmd
    }

    fn diagnostics(&self, stderr: &str, tex_log: &str) -> Vec<Diagnostic> {
        let mut d = log::parse_tectonic(stderr, tex_log);
        d.extend(log::parse_tex_log(tex_log, false));
        d
    }

    fn missing(&self) -> &'static str {
        NO_TECTONIC
    }

    fn hint(&self, stderr: &str, tex_log: &str) -> Option<&'static str> {
        if no_bundle(stderr) {
            return Some(
                "Meranti needs the internet once to download its basic LaTeX files. Connect and compile again, or switch this project to TeX Live.",
            );
        }
        let missing_package = [stderr, tex_log]
            .iter()
            .any(|t| t.contains(".sty' not found") || t.contains(".cls' not found"));
        missing_package.then_some(
            "A package wasn't found. Packages are downloaded the first time you use them, so check your internet connection, or switch this project to TeX Live.",
        )
    }
}

impl TexLive {
    /// Honour the common `% !TEX program = lualatex` comment.
    fn program_flag(source: &str) -> &'static str {
        let program = source.lines().take(20).find_map(|l| {
            let l = l.trim_start_matches(['%', ' ']).to_lowercase();
            l.strip_prefix("!tex")
                .filter(|r| r.contains("program"))
                .and_then(|r| r.split_once('='))
                .map(|(_, p)| p.trim().to_string())
        });
        match program.as_deref() {
            Some("xelatex") => "-pdfxe",
            Some("lualatex") => "-pdflua",
            _ => "-pdf",
        }
    }
}

impl Engine for TexLive {
    fn command(&self, job: &Job) -> Command {
        let mut cmd = crate::outside::command("latexmk");
        // -norc: a project's .latexmkrc is Perl code, and opening someone
        // else's project must not run it.
        cmd.args(["-norc", Self::program_flag(job.source), "-f", "-synctex=1"])
            .args(["-interaction=nonstopmode", "-file-line-error", "-no-shell-escape"])
            .arg(format!("-outdir={}", job.out.display()))
            .arg(job.file)
            // Stop TeX from wrapping log lines at 79 columns.
            .env("max_print_line", "10000");
        cmd
    }

    fn diagnostics(&self, _stderr: &str, tex_log: &str) -> Vec<Diagnostic> {
        log::parse_tex_log(tex_log, true)
    }

    fn missing(&self) -> &'static str {
        "TeX Live's `latexmk` isn't installed. Install TeX Live, or switch this project to the built-in engine."
    }

    fn hint(&self, _stderr: &str, tex_log: &str) -> Option<&'static str> {
        (tex_log.contains(".sty' not found") || tex_log.contains(".cls' not found")).then_some(
            "Your TeX Live installation doesn't have this package. Install it, or switch this project to the built-in engine, which downloads packages by itself.",
        )
    }
}

pub fn load_settings(root: &Path) -> Result<Settings, String> {
    let path = project::own_file(root, CONFIG_FILE, OLD_CONFIG_FILE);
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    match fs::read_to_string(&path) {
        Ok(text) => {
            let doc: toml_edit::DocumentMut =
                text.parse().map_err(|e| format!("{name}: {e}"))?;
            let engine = match doc.get("engine").and_then(|v| v.as_str()) {
                None | Some("tectonic") => EngineKind::Tectonic,
                Some("texlive") => EngineKind::Texlive,
                Some(other) => {
                    return Err(format!(
                        "{name}: unknown engine \"{other}\"; use \"tectonic\" or \"texlive\""
                    ));
                }
            };
            let main = doc.get("main").and_then(|v| v.as_str()).map(String::from);
            let language = doc.get("language").and_then(|v| v.as_str()).map(String::from);
            let snippets = doc.get("snippets").and_then(|v| v.as_array());
            let snippets = snippets.map(|all| all.iter().filter_map(|v| v.as_str()).map(String::from).collect());
            Ok(Settings { engine, main, language, snippets })
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Settings::default()),
        Err(e) => Err(format!("{name}: {e}")),
    }
}

pub fn store_settings(root: &Path, settings: &Settings) -> Result<(), String> {
    let text = fs::read_to_string(project::own_file(root, CONFIG_FILE, OLD_CONFIG_FILE)).unwrap_or_default();
    // Edit in place so comments and unknown keys survive.
    let mut doc: toml_edit::DocumentMut = text.parse().map_err(|e| format!("{CONFIG_FILE}: {e}"))?;
    doc["engine"] = toml_edit::value(match settings.engine {
        EngineKind::Tectonic => "tectonic",
        EngineKind::Texlive => "texlive",
    });
    match &settings.language {
        Some(language) => doc["language"] = toml_edit::value(language),
        None => {
            doc.remove("language");
        }
    }
    match &settings.snippets {
        // Written on one line, so only if it isn't there already.
        Some(ids) => {
            let there = doc.get("snippets").and_then(|v| v.as_array());
            if !there.is_some_and(|all| all.iter().map(|v| v.as_str()).eq(ids.iter().map(|id| Some(id.as_str())))) {
                doc["snippets"] = toml_edit::value(ids.iter().collect::<toml_edit::Array>());
            }
        }
        None => {
            doc.remove("snippets");
        }
    }
    match &settings.main {
        Some(main) => doc["main"] = toml_edit::value(main),
        None => {
            // Comments above a line belong to it, so hand them to the other one.
            let above = |doc: &toml_edit::DocumentMut, key: &str| {
                let prefix = doc.key(key).and_then(|k| k.leaf_decor().prefix()).and_then(|p| p.as_str());
                prefix.unwrap_or_default().to_string()
            };
            let comments = above(&doc, "main") + &above(&doc, "engine");
            doc.remove("main");
            if let Some(mut key) = doc.key_mut("engine") {
                key.leaf_decor_mut().set_prefix(comments);
            }
        }
    }
    let path = project::rename_own_file(root, CONFIG_FILE, OLD_CONFIG_FILE).map_err(|e| format!("{OLD_CONFIG_FILE}: {e}"))?;
    project::atomic_write(&path, doc.to_string().as_bytes()).map_err(|e| format!("{CONFIG_FILE}: {e}"))
}

/// TeX won't create folders for `\include{chapters/one}`, so mirror them.
fn mirror_folders(from: &Path, to: &Path, root: &Path) {
    let Ok(read) = fs::read_dir(from) else { return };
    for e in read.flatten() {
        let name = e.file_name();
        let hidden = name.to_string_lossy().starts_with('.') || name == "node_modules";
        if !hidden && e.file_type().is_ok_and(|t| t.is_dir()) && e.path() != *root {
            let _ = fs::create_dir_all(to.join(&name));
            mirror_folders(&e.path(), &to.join(&name), root);
        }
    }
}

/// Where the files of a document go. They are named after it, so documents
/// from different folders need different places.
fn out_dir(root: &Path, engine: EngineKind, main: &str) -> PathBuf {
    let out = root.join(BUILD_DIR).join(match engine {
        EngineKind::Tectonic => "tectonic",
        EngineKind::Texlive => "texlive",
    });
    Path::new(main).parent().map_or(out.clone(), |folder| out.join(folder))
}

fn prepare_out_dir(root: &Path, engine: EngineKind, main: &str) -> std::io::Result<PathBuf> {
    let base = root.join(BUILD_DIR);
    fs::create_dir_all(&base)?;
    let ignore = base.join(".gitignore");
    if !ignore.exists() {
        // Ignores the whole folder without touching the project's own file.
        fs::write(ignore, "*\n")?;
    }
    let out = out_dir(root, engine, main);
    fs::create_dir_all(&out)?;
    Ok(out)
}

/// What LaTeX writes in one pass and reads in the next.
const CARRIED: &[&str] =
    &["aux", "bbl", "bcf", "toc", "lof", "lot", "loa", "lol", "out", "brf", "nav", "snm", "ind", "gls", "acr"];

/// The carried files below `out`, by path relative to it.
fn carried(out: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    fn walk(dir: &Path, out: &Path, found: &mut BTreeMap<PathBuf, Vec<u8>>) {
        for e in fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = e.path();
            if e.file_type().is_ok_and(|t| t.is_dir()) {
                walk(&path, out, found);
            } else if path.extension().and_then(|x| x.to_str()).is_some_and(|x| CARRIED.contains(&x))
                && let (Ok(name), Ok(text)) = (path.strip_prefix(out), fs::read(&path))
            {
                found.insert(name.to_path_buf(), text);
            }
        }
    }
    let mut found = BTreeMap::new();
    walk(out, out, &mut found);
    found
}

pub fn kill_tree(child: &mut Child) {
    // latexmk and tectonic start helpers, so signal the whole group.
    #[cfg(unix)]
    // SAFETY: plain syscall; the child leads its own group and isn't reaped yet.
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
}

/// Run to completion, or return `None` if cancelled. Output is stdout+stderr.
/// `on_line` hears each line of the output while it still runs.
fn run(mut cmd: Command, cancel: &AtomicBool, on_line: impl Fn(&str) + Send + 'static) -> std::io::Result<Option<(bool, String)>> {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    // Drain both pipes on threads so a chatty engine can't block on a full one.
    let mut errors = child.stderr.take().expect("piped");
    let err = std::thread::spawn(move || {
        let mut buf = vec![];
        let _ = errors.read_to_end(&mut buf);
        buf
    });
    let mut output = BufReader::new(child.stdout.take().expect("piped"));
    let out = std::thread::spawn(move || {
        let mut buf = vec![];
        let mut start = 0;
        while output.read_until(b'\n', &mut buf).is_ok_and(|n| n > 0) {
            on_line(&String::from_utf8_lossy(&buf[start..]));
            start = buf.len();
        }
        buf
    });
    let status = loop {
        if cancel.load(Ordering::SeqCst) {
            kill_tree(&mut child);
            child.wait()?;
            return Ok(None);
        }
        if let Some(status) = child.try_wait()? {
            break status;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    let mut text = String::from_utf8_lossy(&out.join().unwrap_or_default()).into_owned();
    text.push_str(&String::from_utf8_lossy(&err.join().unwrap_or_default()));
    Ok(Some((status.success(), text)))
}

/// Make a path printed by the engine relative to the project root.
fn project_path(root: &Path, dir: &Path, file: &str) -> Option<String> {
    let mut path = dir.join(file);
    if !path.exists() {
        // Tectonic prints `\input{parts/x}` without its extension.
        path = dir.join(format!("{file}.tex"));
    }
    let path = path.canonicalize().ok()?;
    Some(path.strip_prefix(root).ok()?.to_string_lossy().replace('\\', "/"))
}

/// A quick build does one pass, if an earlier build left something to go on.
/// Its numbering can be one step behind; a full build starts from nothing.
/// Without `main` it is the one from the settings, or else the likeliest.
fn build(root: &Path, main: Option<String>, tools: &Path, cancel: &AtomicBool, quick: bool) -> Result<CompileResult, String> {
    build_telling(root, main, tools, cancel, quick, |_| {})
}

/// The same; `on_download` gets the number of files the engine has begun to download.
fn build_telling(root: &Path, main: Option<String>, tools: &Path, cancel: &AtomicBool, quick: bool, on_download: impl Fn(usize) + Send + 'static) -> Result<CompileResult, String> {
    let settings = load_settings(root)?;
    let main = match main.or(settings.main) {
        Some(m) => m,
        None => project::main_file(root)
            .ok_or("No main file found. A main file contains \\documentclass.")?,
    };
    let main_path = project::resolve(root, &main)?;
    let source = fs::read(&main_path).map_err(|e| format!("{main}: {e}"))?;
    let dir = main_path.parent().ok_or("Invalid main file")?;
    let file = main_path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid main file")?;
    let stem = Path::new(file).file_stem().and_then(|s| s.to_str()).unwrap_or(file);

    let out = prepare_out_dir(root, settings.engine, &main).map_err(|e| format!("Build folder: {e}"))?;
    mirror_folders(dir, &out, root);
    let engine: &dyn Engine = match settings.engine {
        EngineKind::Tectonic => &Tectonic,
        EngineKind::Texlive => &TexLive,
    };
    let quick = quick && settings.engine == EngineKind::Tectonic && out.join(format!("{stem}.aux")).exists();
    let before = if quick { carried(&out) } else { BTreeMap::new() };
    let leftovers: Vec<PathBuf> = before.keys().filter(|f| dir.join(f).exists()).cloned().collect();
    let mut cmd = engine.command(&Job {
        file,
        leftovers: &leftovers,
        quick,
        out: &out,
        tools,
        source: &String::from_utf8_lossy(&source),
    });
    cmd.current_dir(dir);

    let started = Instant::now();
    let started_at = SystemTime::now();
    let downloads = AtomicUsize::new(0);
    let on_line = move |line: &str| {
        if line.starts_with("note: downloading ") {
            on_download(downloads.fetch_add(1, Ordering::Relaxed) + 1);
        }
    };
    let result = run(cmd, cancel, on_line).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => engine.missing().to_string(),
        _ => format!("Couldn't start the LaTeX engine: {e}"),
    })?;
    let millis = started.elapsed().as_millis() as u64;
    let Some((success, output)) = result else {
        return Ok(CompileResult {
            cancelled: true,
            pdf: None,
            diagnostics: vec![],
            log: String::new(),
            millis,
            hint: None,
            offer_packages: false,
            settled: true,
            empty: false,
        });
    };

    let settled = !quick || carried(&out) == before;

    let modified = |p: &Path| fs::metadata(p).and_then(|m| m.modified()).ok();
    // A log older than this run describes a previous one. latexmk skips
    // running TeX when nothing changed, and then the old log still applies.
    let log_path = out.join(format!("{stem}.log"));
    let fresh_log = settings.engine == EngineKind::Texlive
        || modified(&log_path).is_some_and(|t| t + Duration::from_secs(1) >= started_at);
    let tex_log = if fresh_log {
        String::from_utf8_lossy(&fs::read(&log_path).unwrap_or_default()).into_owned()
    } else {
        String::new()
    };
    let mut diagnostics = engine.diagnostics(&output, &tex_log);
    for d in &mut diagnostics {
        d.file = d.file.as_deref().and_then(|f| project_path(root, dir, f));
    }
    if quick {
        // `settled` says so already.
        diagnostics.retain(|d| !d.message.contains("Rerun to get"));
    }
    diagnostics.sort_by_key(|d| match d.severity {
        Severity::Error => 0,
        Severity::Warning => 1,
        Severity::Info => 2,
    });
    let pdf_path = out.join(format!("{stem}.pdf"));
    let has_pdf = modified(&pdf_path)
        .is_some_and(|t| success || t + Duration::from_secs(1) >= started_at);
    let empty = !has_pdf && no_text_yet(&tex_log, &mut diagnostics);
    let mut hint = engine.hint(&output, &tex_log).map(String::from);
    // Tectonic says the same about a package that doesn't exist and one it can't reach.
    let offer_packages = settings.engine == EngineKind::Tectonic && hint.is_some();
    if settings.engine == EngineKind::Tectonic {
        hint = hint.or_else(|| beyond_tectonic(&output).map(String::from));
    }
    if hint.is_none() && !has_pdf && !empty && !diagnostics.iter().any(|d| d.severity == Severity::Error) {
        hint = Some("Compiling failed without naming a line. The full log has the details.".into());
    }
    Ok(CompileResult {
        cancelled: false,
        pdf: has_pdf.then(|| {
            let rel = pdf_path.strip_prefix(root).unwrap_or(&pdf_path);
            rel.to_string_lossy().replace('\\', "/")
        }),
        diagnostics,
        log: if tex_log.is_empty() { output } else { format!("{output}\n\n{tex_log}") },
        millis,
        hint,
        offer_packages,
        settled,
        empty,
    })
}

fn tools(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().resource_dir().map_err(|e| e.to_string())?.join("binaries"))
}

#[tauri::command(async)]
pub fn compile(
    app: AppHandle,
    project: State<'_, ProjectState>,
    state: State<'_, CompileState>,
    main: Option<String>,
    quick: bool,
) -> Result<CompileResult, String> {
    let root = project.root()?;
    let tools = tools(&app)?;
    let mine = Arc::new(AtomicBool::new(false));
    {
        let mut current = state.cancel.lock().map_err(|e| e.to_string())?;
        current.store(true, Ordering::SeqCst);
        *current = mine.clone();
    }
    let _turn = state.running.lock().unwrap_or_else(|e| e.into_inner());
    // The first time takes long, and would look stuck.
    build_telling(&root, main, &tools, &mine, quick, move |files| _ = app.emit("compile-downloads", files))
}

/// The PDF of an earlier build, if there is one.
#[tauri::command(async)]
pub fn built_pdf(project: State<'_, ProjectState>, main: String) -> Result<Option<String>, String> {
    let root = project.root()?;
    project::resolve(&root, &main)?;
    let pdf = out_dir(&root, load_settings(&root)?.engine, &main).join(Path::new(&main).with_extension("pdf").file_name().ok_or("Invalid main file")?);
    Ok(pdf.is_file().then(|| pdf.strip_prefix(&root).unwrap_or(&pdf).to_string_lossy().replace('\\', "/")))
}

#[tauri::command]
pub fn cancel_compile(state: State<'_, CompileState>) {
    if let Ok(current) = state.cancel.lock() {
        current.store(true, Ordering::SeqCst);
    }
}

#[tauri::command(async)]
pub fn get_settings(project: State<'_, ProjectState>) -> Result<Settings, String> {
    load_settings(&project.root()?)
}

#[tauri::command(async)]
pub fn set_settings(project: State<'_, ProjectState>, settings: Settings) -> Result<(), String> {
    let root = project.root()?;
    if let Some(main) = &settings.main {
        project::resolve(&root, main)?;
    }
    store_settings(&root, &settings)
}

#[cfg(test)]
pub use tests::{build_for_test, compiled_sample};

#[cfg(test)]
mod tests {
    use super::*;

    /// A temporary copy of a sample, already built.
    pub fn compiled_sample(name: &str, engine: &str) -> (tempfile::TempDir, PathBuf) {
        let engine = if engine == "texlive" { EngineKind::Texlive } else { EngineKind::Tectonic };
        let (dir, root) = sample(name);
        store_settings(&root, &Settings { engine, ..Default::default() }).unwrap();
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        build(&root, None, &tools, &AtomicBool::new(false), false).unwrap();
        (dir, root)
    }

    pub fn build_for_test(root: &Path) -> CompileResult {
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        build(root, None, &tools, &AtomicBool::new(false), false).unwrap()
    }

    fn sample(name: &str) -> (tempfile::TempDir, PathBuf) {
        fn copy(from: &Path, to: &Path) {
            fs::create_dir_all(to).unwrap();
            for e in fs::read_dir(from).unwrap().flatten() {
                let dest = to.join(e.file_name());
                if e.path().is_dir() { copy(&e.path(), &dest) } else { fs::copy(e.path(), dest).map(|_| ()).unwrap() }
            }
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        copy(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../samples").join(name), &root);
        (dir, root)
    }

    fn compile_with(name: &str, engine: EngineKind) -> CompileResult {
        let (_d, root) = sample(name);
        store_settings(&root, &Settings { engine, ..Default::default() }).unwrap();
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        build(&root, None, &tools, &AtomicBool::new(false), false).unwrap()
    }

    #[test]
    fn hears_lines_while_a_program_runs_and_keeps_them_all() {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", "echo err >&2; echo one; printf two"]);
        let (tell, heard) = std::sync::mpsc::channel();
        let (ok, text) = run(cmd, &AtomicBool::new(false), move |l| tell.send(l.to_string()).unwrap()).unwrap().unwrap();
        assert_eq!((ok, text.as_str()), (true, "one\ntwoerr\n"));
        assert_eq!(heard.iter().collect::<Vec<_>>(), ["one\n", "two"]);
    }

    #[test]
    #[ignore]
    fn a_document_without_text_is_not_a_fault() {
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        for engine in [EngineKind::Tectonic, EngineKind::Texlive] {
            store_settings(&root, &Settings { engine, ..Default::default() }).unwrap();
            let result = |text: &str| {
                fs::write(root.join("main.tex"), text).unwrap();
                build(&root, None, &tools, &AtomicBool::new(false), false).unwrap()
            };
            let r = result(include_str!("../../templates/blank.tex"));
            assert!(r.empty && r.pdf.is_none() && r.hint.is_none() && r.diagnostics.is_empty(), "{engine:?} {:?} {:?}", r.hint, r.diagnostics);
            // A mistake counts, also without a page.
            let r = result("\\documentclass{article}\n\\begin{document}\n\\nosuchthing\n\\end{document}\n");
            assert!(!r.empty && r.diagnostics.iter().any(|d| d.severity == Severity::Error), "{engine:?} {:?}", r.diagnostics);
        }
    }

    // The engine tests need the real tools (and, the first time, a network):
    //   cargo test -- --ignored
    #[test]
    #[ignore]
    fn samples_compile_with_tectonic() {
        for name in ["article", "thesis", "tikz", "biblatex", "momentum"] {
            let r = compile_with(name, EngineKind::Tectonic);
            assert!(r.pdf.is_some(), "{name}: {}", r.log);
            assert!(!r.diagnostics.iter().any(|d| d.severity == Severity::Error), "{name}: {:?}", r.diagnostics);
        }
    }

    #[test]
    #[ignore]
    fn samples_compile_with_texlive() {
        for name in ["article", "thesis", "tikz"] {
            let r = compile_with(name, EngineKind::Texlive);
            assert!(r.pdf.is_some(), "{name}: {}", r.log);
            assert!(!r.diagnostics.iter().any(|d| d.severity == Severity::Error), "{name}: {:?}", r.diagnostics);
        }
    }

    #[test]
    #[ignore]
    fn every_sheet_compiles_with_both_engines() {
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        for course in ["algebra", "combinatorics", "stochastic"] {
            let (_d, root) = sample(course);
            let sheets = project::documents(&root, &project::list_dir(&root, ""));
            assert_eq!(sheets.len(), 6, "{course}");
            for engine in [EngineKind::Tectonic, EngineKind::Texlive] {
                store_settings(&root, &Settings { engine, ..Default::default() }).unwrap();
                for sheet in &sheets {
                    let r = build(&root, Some(sheet.path.clone()), &tools, &AtomicBool::new(false), false).unwrap();
                    let bad: Vec<_> = r.diagnostics.iter().filter(|d| d.severity != Severity::Info).collect();
                    assert!(r.pdf.is_some() && bad.is_empty(), "{engine:?} {course}/{}: {bad:?}", sheet.path);
                }
            }
        }
    }

    #[test]
    #[ignore]
    fn both_engines_locate_the_same_errors() {
        for engine in [EngineKind::Tectonic, EngineKind::Texlive] {
            let r = compile_with("errors", engine);
            let at = |s: Severity| -> Vec<_> {
                r.diagnostics.iter().filter(|d| d.severity == s)
                    .map(|d| (d.file.clone().unwrap_or_default(), d.line)).collect()
            };
            assert_eq!(
                at(Severity::Error),
                [("main.tex".into(), Some(4)), ("parts/broken.tex".into(), Some(4))],
                "{engine:?}"
            );
            assert!(at(Severity::Warning).contains(&("main.tex".into(), Some(5))), "{engine:?}: {:?}", r.diagnostics);
        }
    }

    #[test]
    #[ignore]
    fn quick_builds_continue_from_the_last_one() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        let go = |quick| build(&root, None, &tools, &AtomicBool::new(false), quick).unwrap();
        let write = |body: &str| {
            let text = format!("\\documentclass{{article}}\\begin{{document}}{body}\\end{{document}}");
            fs::write(root.join("main.tex"), text).unwrap();
        };
        let undefined = |r: &CompileResult| r.diagnostics.iter().any(|d| d.message.contains("undefined"));
        // Left by another program, and wrong.
        fs::write(root.join("main.aux"), "\\relax\n").unwrap();
        write("\\section{A}\\label{a} \\ref{a}");
        assert!(go(true).settled, "without an earlier build it is a full one");

        write("\\section{A}\\label{a} \\ref{a} more");
        let r = go(true);
        assert!(r.pdf.is_some() && r.settled && !undefined(&r), "{:?}", r.diagnostics);

        write("\\section{A}\\label{a} \\ref{a} \\section{B}\\label{b} \\ref{b}");
        let r = go(true);
        assert!(!r.settled && undefined(&r), "{:?}", r.diagnostics);
        let r = go(true);
        assert!(r.settled && !undefined(&r), "{:?}", r.diagnostics);
    }

    #[test]
    #[ignore]
    fn no_build_runs_commands() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        let trap = root.join("ran");
        let (a, b) = (trap.display(), trap.display());
        let text = format!(
            "\\documentclass{{article}}\\begin{{document}}\\immediate\\write18{{touch {a}}}\\openin5=\"|touch {b}\" x\\end{{document}}"
        );
        fs::write(root.join("main.tex"), text).unwrap();
        for quick in [false, true] {
            let r = build(&root, None, &tools, &AtomicBool::new(false), quick).unwrap();
            assert!(r.pdf.is_some(), "{}", r.log);
            assert!(!trap.exists(), "quick: {quick}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn cancelling_stops_the_process() {
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(100));
            flag.store(true, Ordering::SeqCst);
        });
        let started = Instant::now();
        let mut cmd = Command::new("sh");
        cmd.args(["-c", "sleep 20; true"]);
        assert!(run(cmd, &cancel, |_| {}).unwrap().is_none());
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn documents_with_the_same_name_have_their_own_files() {
        let root = Path::new("p");
        let at = |main| out_dir(root, EngineKind::Tectonic, main);
        assert_eq!(at("main.tex"), Path::new("p/.meranti/tectonic"));
        assert_eq!(at("hw1/main.tex"), Path::new("p/.meranti/tectonic/hw1"));
    }

    #[test]
    fn settings_keep_comments() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(CONFIG_FILE), "# mine\nengine = \"tectonic\"\n").unwrap();
        let s = Settings { engine: EngineKind::Texlive, main: Some("a.tex".into()), language: Some("de".into()), snippets: Some(vec!["logic".into(), "mine".into()]) };
        store_settings(dir.path(), &s).unwrap();
        assert_eq!(load_settings(dir.path()).unwrap(), s);
        assert!(fs::read_to_string(dir.path().join(CONFIG_FILE)).unwrap().contains("# mine"));
        fs::write(dir.path().join(CONFIG_FILE), "# one\nmain = \"a.tex\"\n# two\nengine = \"tectonic\"\n").unwrap();
        store_settings(dir.path(), &Settings::default()).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join(CONFIG_FILE)).unwrap(), "# one\n# two\nengine = \"tectonic\"\n");
    }

    #[test]
    fn settings_of_the_old_name_are_read_and_renamed_when_they_change() {
        let dir = tempfile::tempdir().unwrap();
        let (old, new) = (dir.path().join(OLD_CONFIG_FILE), dir.path().join(CONFIG_FILE));
        fs::write(&old, "# mine\nengine = \"texlive\"\n").unwrap();
        let s = load_settings(dir.path()).unwrap();
        assert_eq!(s.engine, EngineKind::Texlive);
        assert!(old.exists() && !new.exists());
        store_settings(dir.path(), &s).unwrap();
        assert!(!old.exists() && fs::read_to_string(&new).unwrap().contains("# mine"));
        // With both, such as after a merge, the new one counts, and the other is left alone.
        fs::write(&old, "engine = \"tectonic\"\n").unwrap();
        assert_eq!(load_settings(dir.path()).unwrap(), s);
        store_settings(dir.path(), &s).unwrap();
        assert!(old.exists());
    }

    #[test]
    fn magic_comment_selects_the_program() {
        assert_eq!(TexLive::program_flag("% !TEX program = lualatex\n"), "-pdflua");
        assert_eq!(TexLive::program_flag("%!TeX TS-program = xelatex\n"), "-pdfxe");
        assert_eq!(TexLive::program_flag("\\documentclass{article}"), "-pdf");
    }
}
