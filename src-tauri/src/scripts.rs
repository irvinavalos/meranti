//! Running a script of the project, such as one that computes data for plots.
//! Only when the user asks for it, and only in projects where they allowed it.

use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::compile::kill_tree;
use crate::project::{self, Entry, ProjectState};

/// How much output is kept between two events. A script in an endless loop must
/// not fill the memory, or keep the window too busy to press Stop.
const MOST: usize = 20_000;
const BETWEEN: Duration = Duration::from_millis(100);
/// Folders in the list of files that a script fills but that aren't its results.
const NOT_RESULTS: &[&str] = &[".ipynb_checkpoints"];

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScriptResult {
    pub stopped: bool,
    /// The program's exit code; `None` if it was killed.
    pub code: Option<i32>,
    pub millis: u64,
    /// The project's own Python environment, if that ran it.
    pub environment: Option<&'static str>,
    /// Files in the project that are new or different, by path.
    pub changed: Vec<String>,
}

/// One script at a time.
#[derive(Default)]
pub struct ScriptState {
    running: Mutex<Option<Arc<AtomicBool>>>,
}

impl ScriptState {
    fn current(&self) -> MutexGuard<'_, Option<Arc<AtomicBool>>> {
        self.running.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn stop(&self) {
        if let Some(stop) = self.current().as_ref() {
            stop.store(true, Ordering::SeqCst);
        }
    }

    /// For when the app closes: stop it, and give that a moment.
    pub fn finish(&self) {
        self.stop();
        for _ in 0..50 {
            if self.current().is_none() {
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

/// Text that came in pieces, which may end within a letter.
#[derive(Default)]
struct Output {
    bytes: Vec<u8>,
    skipped: bool,
}

impl Output {
    fn add(&mut self, piece: &[u8]) {
        self.bytes.extend_from_slice(piece);
        if self.bytes.len() > 2 * MOST {
            self.bytes.drain(..self.bytes.len() - MOST);
            self.skipped = true;
        }
    }

    /// What can be shown so far; everything if this is the end.
    fn take(&mut self, end: bool) -> String {
        let whole = match std::str::from_utf8(&self.bytes) {
            // Only a letter whose rest is still to come.
            Err(e) if !end && e.error_len().is_none() => e.valid_up_to(),
            _ => self.bytes.len(),
        };
        let bytes: Vec<u8> = self.bytes.drain(..whole).collect();
        let text = String::from_utf8_lossy(&bytes).into_owned();
        if std::mem::take(&mut self.skipped) { format!("\n[Some output was left out here.]\n{text}") } else { text }
    }
}

/// When each file was last changed, and its size.
fn files(root: &Path) -> BTreeMap<String, (Option<SystemTime>, u64)> {
    fn walk(root: &Path, entries: &[Entry], found: &mut BTreeMap<String, (Option<SystemTime>, u64)>) {
        for e in entries {
            if NOT_RESULTS.contains(&e.name.as_str()) {
                continue;
            }
            if let Some(children) = &e.children {
                walk(root, children, found);
            } else if let Ok(meta) = fs::metadata(root.join(&e.path)) {
                found.insert(e.path.clone(), (meta.modified().ok(), meta.len()));
            }
        }
    }
    let mut found = BTreeMap::new();
    walk(root, &project::list_dir(root, ""), &mut found);
    found
}

/// Python packages of a project are usually in an environment inside it.
fn environment(root: &Path, program: &str) -> Option<&'static str> {
    // A program the user chose goes first.
    let usual = program.trim() == "python3";
    [".venv", "venv"].into_iter().find(|v| usual && root.join(v).join("bin/python").is_file())
}

fn command(root: &Path, path: &str, program: &str) -> Result<Command, String> {
    let program = program.trim();
    if program.is_empty() {
        return Err("No program is set for this kind of file. Choose one in Settings > Scripts.".into());
    }
    project::resolve(root, path)?;
    let mut cmd = match environment(root, program) {
        Some(name) => crate::outside::command(root.join(name).join("bin/python")),
        None => crate::outside::command(program),
    };
    cmd.current_dir(root)
        // Never read as an option, whatever the file is called.
        .arg(if path.starts_with('-') { format!("./{path}") } else { path.to_string() })
        // Show what it prints at once, and leave no folders of compiled code behind.
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .env("PYTHONIOENCODING", "utf-8");
    Ok(cmd)
}

/// Run to the end, or until `stop` is set, passing on the output as it comes.
fn run(root: &Path, path: &str, program: &str, stop: &AtomicBool, mut show: impl FnMut(String)) -> Result<ScriptResult, String> {
    let mut cmd = command(root, path, program)?;
    let environment = environment(root, program);
    let before = files(root);
    // One pipe for both, so that errors stay in their place between the rest.
    let (mut reader, writer) = std::io::pipe().map_err(|e| e.to_string())?;
    cmd.stdin(Stdio::null()).stdout(writer.try_clone().map_err(|e| e.to_string())?).stderr(writer);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;
        // If the app crashes, the script ends too. This is about the thread that
        // starts it, which waits here until the script is done.
        // SAFETY: a plain system call, allowed between fork and exec.
        unsafe {
            cmd.pre_exec(|| match libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) {
                -1 => Err(std::io::Error::last_os_error()),
                _ => Ok(()),
            });
        }
    }
    let started = Instant::now();
    let mut child = cmd.spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => {
            format!("The program {} wasn't found. Install it, or choose another in Settings > Scripts.", program.trim())
        }
        _ => format!("Couldn't start {}: {e}", program.trim()),
    })?;
    drop(cmd); // It holds the pipe open.

    let output = Arc::new(Mutex::new(Output::default()));
    let collected = output.clone();
    let drain = std::thread::spawn(move || {
        let mut piece = [0; 8192];
        while let Ok(n @ 1..) = reader.read(&mut piece) {
            collected.lock().unwrap_or_else(|e| e.into_inner()).add(&piece[..n]);
        }
    });
    let mut pass_on = |end: bool| {
        let text = output.lock().unwrap_or_else(|e| e.into_inner()).take(end);
        if !text.is_empty() {
            show(text);
        }
    };
    let mut stopped = false;
    let mut shown = Instant::now();
    let status = loop {
        if !stopped && stop.load(Ordering::SeqCst) {
            kill_tree(&mut child);
            stopped = true;
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        if shown.elapsed() >= BETWEEN {
            pass_on(false);
            shown = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    let millis = started.elapsed().as_millis() as u64;
    // Something it left running may keep the pipe open.
    for _ in 0..50 {
        if drain.is_finished() {
            break;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    pass_on(true);
    let changed = files(root).into_iter().filter(|(path, now)| before.get(path) != Some(now)).map(|(path, _)| path).collect();
    Ok(ScriptResult { stopped, code: status.code(), millis, environment, changed })
}

/// The projects whose scripts may run, kept with the app's settings: a project can't allow itself.
fn allowed_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("allowed-scripts.json"))
}

fn read_allowed(file: &Path) -> Vec<PathBuf> {
    fs::read(file).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default()
}

fn set_allowed(file: &Path, root: &Path, allow: bool) -> Result<(), String> {
    let mut all = read_allowed(file);
    all.retain(|r| r != root);
    if allow {
        all.push(root.to_path_buf());
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    project::atomic_write(file, &serde_json::to_vec(&all).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn scripts_allowed(app: AppHandle, project: State<'_, ProjectState>) -> Result<bool, String> {
    Ok(read_allowed(&allowed_file(&app)?).contains(&project.root()?))
}

#[tauri::command(async)]
pub fn allow_scripts(app: AppHandle, project: State<'_, ProjectState>, allow: bool) -> Result<(), String> {
    set_allowed(&allowed_file(&app)?, &project.root()?, allow)
}

/// Its output comes as `script-output` events.
#[tauri::command(async)]
pub fn run_script(
    app: AppHandle,
    project: State<'_, ProjectState>,
    state: State<'_, ScriptState>,
    path: String,
    program: String,
) -> Result<ScriptResult, String> {
    let root = project.root()?;
    if !read_allowed(&allowed_file(&app)?).contains(&root) {
        return Err("Scripts aren't allowed in this project.".into());
    }
    let stop = Arc::new(AtomicBool::new(false));
    {
        let mut current = state.current();
        if current.is_some() {
            return Err("Another script is still running.".into());
        }
        *current = Some(stop.clone());
    }
    let result = run(&root, &path, &program, &stop, |text| {
        let _ = app.emit("script-output", text);
    });
    *state.current() = None;
    result
}

#[tauri::command]
pub fn stop_script(state: State<'_, ScriptState>) {
    state.stop();
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Runs `text` with `sh`, which every system has.
    fn try_out(text: &str, stop: &AtomicBool) -> (tempfile::TempDir, ScriptResult, String) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        fs::write(root.join("-a b.sh"), text).unwrap();
        fs::write(root.join("old.csv"), "1").unwrap();
        let mut shown = String::new();
        let result = run(&root, "-a b.sh", "sh", stop, |t| shown.push_str(&t)).unwrap();
        (dir, result, shown)
    }

    #[test]
    fn output_errors_and_new_files_are_reported() {
        let text = "echo one; echo two >&2; echo three; mkdir data __pycache__; echo 1 > data/new.csv; echo 1 > __pycache__/x; echo 22 > old.csv; exit 3";
        let (_dir, r, shown) = try_out(text, &AtomicBool::new(false));
        assert_eq!(shown, "one\ntwo\nthree\n");
        assert_eq!((r.stopped, r.code), (false, Some(3)));
        assert_eq!(r.changed, ["data/new.csv", "old.csv"]);
    }

    #[test]
    fn stopping_also_ends_what_the_script_started() {
        let stop = AtomicBool::new(false);
        let started = Instant::now();
        let (dir, r, _) = std::thread::scope(|s| {
            s.spawn(|| {
                std::thread::sleep(Duration::from_millis(300));
                stop.store(true, Ordering::SeqCst);
            });
            try_out("(sleep 2; echo late > late.txt) & sleep 30", &stop)
        });
        assert!(r.stopped && started.elapsed() < Duration::from_secs(2));
        std::thread::sleep(Duration::from_secs(2));
        assert!(!dir.path().join("late.txt").exists());
    }

    #[test]
    fn a_script_that_leaves_something_running_still_ends() {
        let started = Instant::now();
        let (_dir, r, shown) = try_out("sleep 5 & echo done", &AtomicBool::new(false));
        assert!(started.elapsed() < Duration::from_secs(3));
        assert_eq!((r.code, shown.as_str()), (Some(0), "done\n"));
    }

    #[test]
    fn only_files_of_the_project_run_and_a_missing_program_is_named() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        fs::write(root.join("a.py"), "").unwrap();
        let go = |path: &str, program: &str| run(&root, path, program, &AtomicBool::new(false), |_| {});
        assert!(go("../a.py", "sh").is_err());
        assert!(go("/bin/ls", "sh").is_err());
        assert!(go("a.py", " ").unwrap_err().contains("No program is set"));
        assert!(go("a.py", "no-such-program").unwrap_err().contains("no-such-program wasn't found"));
        // A program is a name, never a shell command.
        assert!(go("a.py", "sh -c true").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn an_environment_in_the_project_is_used_unless_a_program_was_chosen() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        fs::write(root.join("a.py"), "").unwrap();
        fs::create_dir_all(root.join("venv/bin")).unwrap();
        std::os::unix::fs::symlink("/bin/echo", root.join("venv/bin/python")).unwrap();
        let mut shown = String::new();
        let r = run(&root, "a.py", "python3", &AtomicBool::new(false), |t| shown.push_str(&t)).unwrap();
        assert_eq!((r.environment, shown.as_str()), (Some("venv"), "a.py\n"));
        let r = run(&root, "a.py", "sh", &AtomicBool::new(false), |_| {}).unwrap();
        assert_eq!((r.environment, r.code), (None, Some(0)));
    }

    #[test]
    fn letters_split_between_pieces_stay_whole_and_floods_are_cut() {
        let mut out = Output::default();
        out.add(&"né".as_bytes()[..2]);
        assert_eq!(out.take(false), "n");
        out.add(&"é".as_bytes()[1..]);
        assert_eq!(out.take(false), "é");
        out.add(b"\xff!");
        assert_eq!(out.take(false), "\u{fffd}!");
        for _ in 0..100 {
            out.add(&[b'x'; 8192]);
        }
        let text = out.take(true);
        assert!(text.starts_with("\n[Some output") && text.len() < 3 * MOST);
    }

    #[test]
    fn a_project_is_allowed_until_that_is_taken_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("data/scripts-allowed.json");
        let (a, b) = (Path::new("/a"), Path::new("/b"));
        set_allowed(&file, a, true).unwrap();
        set_allowed(&file, a, true).unwrap();
        set_allowed(&file, b, true).unwrap();
        assert_eq!(read_allowed(&file), [a, b]);
        set_allowed(&file, a, false).unwrap();
        assert_eq!(read_allowed(&file), [b]);
    }
}
