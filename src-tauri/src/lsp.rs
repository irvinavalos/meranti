//! Completion and outlines from the bundled texlab language server.
//!
//! texlab speaks JSON-RPC over its standard input and output. The UI never
//! sees that: it asks typed questions and always passes the file's current
//! text, so there is no separate open/change bookkeeping to get out of step.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{LazyLock, Arc, Mutex, MutexGuard};
use std::time::Duration;

use regex::Regex;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, State, Url};

use crate::project::{self, ProjectState};

const TIMEOUT: Duration = Duration::from_secs(5);
/// Stop restarting a server that keeps crashing on this project.
const MAX_STARTS: u32 = 4;

#[derive(Serialize, Debug, PartialEq)]
pub struct Completion {
    pub label: String,
    pub detail: Option<String>,
    pub insert: String,
    /// Column on the cursor's line where the inserted text starts (UTF-16).
    pub from: u32,
}

/// A heading, figure, theorem or the like.
#[derive(Serialize, Debug, PartialEq)]
pub struct OutlineItem {
    pub name: String,
    /// Its label, if it has one.
    pub detail: Option<String>,
    /// Counted from 1.
    pub line: u32,
    pub children: Vec<OutlineItem>,
}

#[derive(Default)]
pub struct LspState(Mutex<Slot>);

#[derive(Default)]
struct Slot {
    server: Option<Server>,
    root: PathBuf,
    starts: u32,
}

type Pending = Arc<Mutex<HashMap<i64, Sender<Value>>>>;

struct Server {
    child: Child,
    stdin: Arc<Mutex<ChildStdin>>,
    pending: Pending,
    alive: Arc<AtomicBool>,
    next_id: i64,
    /// Version and text texlab last got, by URI.
    open: HashMap<String, (i64, String)>,
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn write_message(to: &Mutex<ChildStdin>, mut message: Value) -> Result<(), String> {
    message["jsonrpc"] = "2.0".into();
    let body = message.to_string();
    let mut out = lock(to);
    write!(out, "Content-Length: {}\r\n\r\n{body}", body.len())
        .and_then(|_| out.flush())
        .map_err(|e| format!("texlab: {e}"))
}

fn read_message(from: &mut impl BufRead) -> Option<Value> {
    let mut length = 0;
    loop {
        let mut line = String::new();
        if from.read_line(&mut line).ok()? == 0 {
            return None;
        }
        let line = line.trim();
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().ok()?;
            }
        }
    }
    let mut body = vec![0; length];
    from.read_exact(&mut body).ok()?;
    serde_json::from_slice(&body).ok()
}

impl Server {
    fn start(program: &Path, root: &Path) -> Result<Self, String> {
        let mut child = Command::new(program)
            // Finding a `.latexmkrc`, texlab runs latexmk on it to learn the
            // output folder. That file is Perl, and opening a project must not
            // run its code, so texlab gets a PATH on which nothing exists.
            .env("PATH", "/dev/null")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Completion is unavailable, because texlab couldn't start: {e}"))?;
        let stdin = Arc::new(Mutex::new(child.stdin.take().expect("piped")));
        let mut stdout = BufReader::new(child.stdout.take().expect("piped"));
        let pending = Pending::default();
        let alive = Arc::new(AtomicBool::new(true));
        let (reply_to, waiting, running) = (stdin.clone(), pending.clone(), alive.clone());
        std::thread::spawn(move || {
            while let Some(mut m) = read_message(&mut stdout) {
                match (m.get("method").is_some(), m.get("id").cloned()) {
                    (false, Some(id)) => {
                        if let Some(tx) = id.as_i64().and_then(|id| lock(&waiting).remove(&id)) {
                            let _ = tx.send(m["result"].take());
                        }
                    }
                    // We offer texlab nothing to ask for, but it must not hang.
                    (true, Some(id)) => {
                        let error = json!({"code": -32601, "message": "not supported"});
                        let _ = write_message(&reply_to, json!({"id": id, "error": error}));
                    }
                    _ => {}
                }
            }
            running.store(false, Ordering::SeqCst);
            // Dropping the senders wakes everyone still waiting.
            lock(&waiting).clear();
        });
        let mut server = Self { child, stdin, pending, alive, next_id: 0, open: HashMap::new() };
        let uri = Url::from_file_path(root).map_err(|_| "Invalid project folder")?;
        let answer = server.send(
            "initialize",
            json!({
                "processId": std::process::id(),
                "rootUri": uri,
                "workspaceFolders": [{"uri": uri, "name": "project"}],
                "capabilities": {"textDocument": {"documentSymbol": {"hierarchicalDocumentSymbolSupport": true}}},
            }),
        )?;
        answer.recv_timeout(TIMEOUT).map_err(|_| "texlab didn't start properly")?;
        write_message(&server.stdin, json!({"method": "initialized", "params": {}}))?;
        Ok(server)
    }

    fn send(&mut self, method: &str, params: Value) -> Result<Receiver<Value>, String> {
        self.next_id += 1;
        let (tx, rx) = channel();
        lock(&self.pending).insert(self.next_id, tx);
        write_message(&self.stdin, json!({"id": self.next_id, "method": method, "params": params}))?;
        Ok(rx)
    }

    fn sync(&mut self, uri: &str, text: &str) -> Result<(), String> {
        // texlab offers no commands when the cursor is at the very end of the
        // text, so there is always a line after it.
        let text = format!("{text}\n");
        let version = match self.open.get(uri) {
            Some((_, old)) if *old == text => return Ok(()),
            Some((version, _)) => version + 1,
            None => 1,
        };
        let message = if version == 1 {
            let language = if uri.ends_with(".bib") { "bibtex" } else { "latex" };
            json!({"method": "textDocument/didOpen", "params": {
                "textDocument": {"uri": uri, "languageId": language, "version": version, "text": text}
            }})
        } else {
            json!({"method": "textDocument/didChange", "params": {
                "textDocument": {"uri": uri, "version": version}, "contentChanges": [{"text": text}]
            }})
        };
        write_message(&self.stdin, message)?;
        self.open.insert(uri.to_string(), (version, text));
        Ok(())
    }
}

fn file_uri(root: &Path, path: &str) -> Result<String, String> {
    let full = project::resolve(root, path)?;
    Ok(Url::from_file_path(full).map_err(|_| format!("Invalid path: {path}"))?.to_string())
}

impl LspState {
    /// Ask about a file, starting texlab if needed.
    fn ask(&self, program: &Path, root: &Path, path: &str, text: &str, method: &str, extra: Value) -> Result<Value, String> {
        let uri = file_uri(root, path)?;
        let answer = {
            let mut slot = lock(&self.0);
            if slot.root != root {
                *slot = Slot { root: root.to_path_buf(), ..Slot::default() };
            }
            if !slot.server.as_ref().is_some_and(|s| s.alive.load(Ordering::SeqCst)) {
                slot.server = None;
                if slot.starts >= MAX_STARTS {
                    return Err("Completion stopped, because texlab keeps crashing on this project".into());
                }
                slot.starts += 1;
                slot.server = Some(Server::start(program, root)?);
            }
            let server = slot.server.as_mut().expect("just started");
            server.sync(&uri, text)?;
            let mut params = extra;
            params["textDocument"] = json!({"uri": uri});
            server.send(method, params)?
        };
        answer.recv_timeout(TIMEOUT).map_err(|_| "texlab didn't answer".to_string())
    }

    /// Make texlab use the file on disk again, after a tab closes or reloads.
    fn close(&self, root: &Path, path: &str) -> Result<(), String> {
        let uri = file_uri(root, path)?;
        let mut slot = lock(&self.0);
        if slot.root != root {
            return Ok(());
        }
        let Some(server) = slot.server.as_mut().filter(|s| s.open.contains_key(&uri)) else {
            return Ok(());
        };
        // It keeps the last text it got, so first replace any discarded edits.
        if let Ok(text) = std::fs::read_to_string(project::resolve(root, path)?) {
            server.sync(&uri, &text)?;
        }
        server.open.remove(&uri);
        write_message(&server.stdin, json!({"method": "textDocument/didClose", "params": {"textDocument": {"uri": uri}}}))
    }
}

fn completions(answer: &Value) -> Vec<Completion> {
    let items = answer.get("items").unwrap_or(answer).as_array();
    let read = |i: &Value| {
        let label = i["label"].as_str()?.to_string();
        // Hidden files, such as our build folder.
        if label.starts_with('.') {
            return None;
        }
        let detail = if i["data"]["citation"].is_object() {
            // "key @book Author Title Year"; the key is already the label.
            let about = i["filterText"].as_str().unwrap_or("").strip_prefix(label.as_str()).unwrap_or("").trim();
            about.split_once(' ').filter(|(kind, _)| kind.starts_with('@')).map_or(about, |(_, rest)| rest)
        } else {
            i["detail"].as_str().unwrap_or("").trim_end_matches("built-in").trim_end_matches(", ")
        };
        Some(Completion {
            detail: (!detail.is_empty()).then(|| detail.to_string()),
            insert: i["textEdit"]["newText"].as_str().unwrap_or(&label).to_string(),
            from: i["textEdit"]["range"]["start"]["character"].as_u64()? as u32,
            label,
        })
    };
    items.into_iter().flatten().filter_map(read).collect()
}

/// How the text of an environment begins, if `line` opens one and gives it no name.
fn beginning(text: &[&str], line: usize) -> Option<String> {
    static NOTHING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\label\s*\{[^{}]*\}|(?:^|\s)%.*|\$").unwrap());
    let rest = text.get(line)?.trim_start().strip_prefix("\\begin{")?.split_once('}')?.1;
    if rest.trim_start().starts_with('[') {
        return None;
    }
    let words = std::iter::once(rest)
        .chain(text.get(line + 1..)?.iter().copied().take(5))
        .take_while(|l| !l.contains("\\end{"))
        .map(|l| NOTHING.replace_all(l, "").trim().to_string())
        .find(|l| !l.is_empty() && !l.starts_with("\\begin{"))?;
    Some(words.chars().take(80).collect())
}

/// Problems and theorems without a name all look the same, so this adds how they begin.
fn tell_apart(items: &mut [OutlineItem], text: &[&str]) {
    for item in items {
        // Figures with a caption have it already, as in "Figure: Two cats".
        if !item.name.contains([':', '(', ' ']) && !["Equation", "Figure", "Table"].contains(&item.name.as_str())
            && let Some(words) = beginning(text, item.line as usize - 1)
        {
            item.name = format!("{}: {words}", item.name);
        }
        tell_apart(&mut item.children, text);
    }
}

/// Keep what helps to find your way; what is inside a dropped item moves up.
fn outline_items(symbols: &Value) -> Vec<OutlineItem> {
    // LSP symbol kinds, as texlab uses them.
    const BIB_FIELD: u64 = 8;
    const LIST: u64 = 10;
    const EQUATION: u64 = 14;
    const LIST_ITEM: u64 = 22;
    let mut out = vec![];
    for s in symbols.as_array().into_iter().flatten() {
        let children = outline_items(&s["children"]);
        let detail = s["detail"].as_str().filter(|d| !d.is_empty()).map(String::from);
        let kind = s["kind"].as_u64().unwrap_or(0);
        // texlab lists every \newcommand, as "define \name".
        let macro_definition = s["name"].as_str().is_some_and(|n| n.starts_with("define \\"));
        if macro_definition
            || [BIB_FIELD, LIST, LIST_ITEM].contains(&kind)
            || (kind == EQUATION && detail.is_none())
        {
            out.extend(children);
            continue;
        }
        out.push(OutlineItem {
            name: s["name"].as_str().unwrap_or("").to_string(),
            detail,
            line: s["range"]["start"]["line"].as_u64().unwrap_or(0) as u32 + 1,
            children,
        });
    }
    out
}

/// Where something is in the project. Lines count from 1.
#[derive(Serialize, Debug, PartialEq)]
pub struct Target {
    pub file: String,
    pub line: u32,
}

/// Leaves out anything outside the project.
fn target(root: &Path, answer: &Value) -> Option<Target> {
    let first = answer.get(0).unwrap_or(answer);
    let path = Url::parse(first["uri"].as_str()?).ok()?.to_file_path().ok()?;
    let file = path.strip_prefix(root).ok()?.to_str()?.to_string();
    project::resolve(root, &file).ok()?;
    Some(Target { file, line: first["range"]["start"]["line"].as_u64()? as u32 + 1 })
}

fn hover_text(answer: &Value) -> Option<String> {
    let contents = &answer["contents"];
    let mut text = contents["value"].as_str()?.to_string();
    if contents["kind"] == "markdown" {
        text = text.replace(['*', '`'], "").replace("\\", "");
    }
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_string())
}

fn program(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().resource_dir().map_err(|e| e.to_string())?.join("binaries/texlab"))
}

/// `line` and `column` count from 0; `column` in UTF-16 units.
#[tauri::command(async)]
pub fn complete(
    app: AppHandle,
    project: State<'_, ProjectState>,
    lsp: State<'_, LspState>,
    path: String,
    text: String,
    line: u32,
    column: u32,
) -> Result<Vec<Completion>, String> {
    let at = json!({"position": {"line": line, "character": column}});
    let answer = lsp.ask(&program(&app)?, &project.root()?, &path, &text, "textDocument/completion", at)?;
    Ok(completions(&answer))
}

#[tauri::command(async)]
pub fn outline(
    app: AppHandle,
    project: State<'_, ProjectState>,
    lsp: State<'_, LspState>,
    path: String,
    text: String,
) -> Result<Vec<OutlineItem>, String> {
    let symbols = lsp.ask(&program(&app)?, &project.root()?, &path, &text, "textDocument/documentSymbol", json!({}))?;
    let mut items = outline_items(&symbols);
    tell_apart(&mut items, &text.lines().collect::<Vec<_>>());
    Ok(items)
}

/// Where the label, citation or file at a place is defined. Counts like `complete`.
#[tauri::command(async)]
pub fn definition(
    app: AppHandle,
    project: State<'_, ProjectState>,
    lsp: State<'_, LspState>,
    path: String,
    text: String,
    line: u32,
    column: u32,
) -> Result<Option<Target>, String> {
    let at = json!({"position": {"line": line, "character": column}});
    let root = project.root()?;
    Ok(target(&root, &lsp.ask(&program(&app)?, &root, &path, &text, "textDocument/definition", at)?))
}

/// A few words about the label or citation at a place.
#[tauri::command(async)]
pub fn hover(
    app: AppHandle,
    project: State<'_, ProjectState>,
    lsp: State<'_, LspState>,
    path: String,
    text: String,
    line: u32,
    column: u32,
) -> Result<Option<String>, String> {
    let at = json!({"position": {"line": line, "character": column}});
    Ok(hover_text(&lsp.ask(&program(&app)?, &project.root()?, &path, &text, "textDocument/hover", at)?))
}

#[tauri::command(async)]
pub fn release_text(project: State<'_, ProjectState>, lsp: State<'_, LspState>, path: String) -> Result<(), String> {
    lsp.close(&project.root()?, &path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn reads_framed_messages() {
        let mut input = "Content-Type: x\r\ncontent-length: 8\r\n\r\n{\"id\":1}Content-Length: 99\r\n\r\n{".as_bytes();
        assert_eq!(read_message(&mut input), Some(json!({"id": 1})));
        assert_eq!(read_message(&mut input), None);
    }

    fn texlab() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries/texlab")
    }

    /// Complete at the end of `text`, as if typed into `path`.
    fn complete_at_end(lsp: &LspState, root: &Path, path: &str, text: &str) -> Vec<Completion> {
        let last = text.rsplit('\n').next().unwrap();
        let at = json!({"position": {"line": text.matches('\n').count(), "character": last.encode_utf16().count()}});
        completions(&lsp.ask(&texlab(), root, path, text, "textDocument/completion", at).unwrap())
    }

    fn project(files: &[(&str, &str)]) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        // A folder name that needs escaping in a URI.
        let root = dir.path().canonicalize().unwrap().join("my thesis é");
        for (path, text) in files {
            fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
            fs::write(root.join(path), text).unwrap();
        }
        (dir, root)
    }

    const MAIN: &str = "\\documentclass{article}\n\\begin{document}\n\\input{one}\n\\input{two}\n\\bibliography{refs}\n\\end{document}\n";

    #[test]
    #[ignore]
    fn completes_across_files() {
        let (_d, root) = project(&[
            ("main.tex", MAIN),
            ("one.tex", "\\section{First}\\label{sec:first}\n"),
            ("two.tex", ""),
            ("refs.bib", "@book{knuth84, author={Donald Knuth}, title={The TeXbook}, year=1984}\n"),
        ]);
        let lsp = LspState::default();
        let has = |items: &[Completion], label: &str| items.iter().any(|i| i.label == label);

        let cite = complete_at_end(&lsp, &root, "two.tex", "é😀 \\cite{kn");
        assert_eq!((cite[0].label.as_str(), cite[0].from), ("knuth84", 10));
        assert_eq!(cite[0].detail.as_deref(), Some("Donald Knuth The TeXbook 1984"));
        assert!(has(&complete_at_end(&lsp, &root, "two.tex", "\\ref{"), "sec:first"));
        assert!(has(&complete_at_end(&lsp, &root, "two.tex", "\\textb"), "textbf"));
        assert!(has(&complete_at_end(&lsp, &root, "two.tex", "\\begin{itemi"), "itemize"));

        // Unsaved text counts while a file is open, and is forgotten once closed.
        complete_at_end(&lsp, &root, "one.tex", "\\label{sec:unsaved}\n\\ref{");
        assert!(has(&complete_at_end(&lsp, &root, "two.tex", "\\ref{"), "sec:unsaved"));
        lsp.close(&root, "one.tex").unwrap();
        let refs = complete_at_end(&lsp, &root, "two.tex", "\\ref{");
        assert!(has(&refs, "sec:first") && !has(&refs, "sec:unsaved"));

        assert!(lsp.ask(&texlab(), &root, "../x.tex", "", "textDocument/completion", json!({})).is_err());
    }

    #[test]
    #[ignore]
    fn finds_and_describes_what_a_command_points_to() {
        let (_d, root) = project(&[
            ("main.tex", MAIN),
            ("one.tex", "Text\n\\section{First}\\label{sec:first}\n"),
            ("two.tex", ""),
            ("refs.bib", "\n@book{knuth84, author={Donald Knuth}, title={The TeXbook}, year=1984}\n"),
        ]);
        let lsp = LspState::default();
        let ask = |method: &str, path: &str, text: &str| {
            let at = json!({"position": {"line": 0, "character": text.len() - 2}});
            lsp.ask(&texlab(), &root, path, text, method, at).unwrap()
        };
        let goes = |text: &str| target(&root, &ask("textDocument/definition", "two.tex", text)).map(|t| (t.file, t.line));
        assert_eq!(goes("\\ref{sec:first}"), Some(("one.tex".into(), 2)));
        assert_eq!(goes("\\cite{knuth84}"), Some(("refs.bib".into(), 2)));
        assert_eq!(goes("\\ref{missing}"), None);
        let about = hover_text(&ask("textDocument/hover", "two.tex", "\\cite{knuth84}")).unwrap();
        assert!(about.contains("Knuth") && about.contains("The TeXbook"), "{about}");
    }

    #[test]
    fn never_points_outside_the_project() {
        let (_d, root) = project(&[("main.tex", MAIN)]);
        let at = |uri: String| target(&root, &json!([{"uri": uri, "range": {"start": {"line": 0}}}]));
        assert_eq!(at("file:///etc/passwd".into()), None);
        let inside = Url::from_file_path(root.join("main.tex")).unwrap().to_string();
        assert_eq!(at(inside), Some(Target { file: "main.tex".into(), line: 1 }));
        assert_eq!(target(&root, &json!([])), None);
        assert_eq!(target(&root, &Value::Null), None);
    }

    #[test]
    #[ignore]
    fn outlines_a_file() {
        let (_d, root) = project(&[("main.tex", MAIN)]);
        let text = "\\newcommand{\\x}{y}\\section{One}\\label{s}\n\\begin{itemize}\\item a \\begin{figure}\\caption{F}\\end{figure}\\end{itemize}\n\\subsection{Two}\n\\begin{equation}a\\end{equation}\n\\begin{equation}\\label{e}\\end{equation}\n";
        let symbols = LspState::default().ask(&texlab(), &root, "main.tex", text, "textDocument/documentSymbol", json!({}));
        let item = |name: &str, detail: Option<&str>, line, children| OutlineItem {
            name: name.into(),
            detail: detail.map(String::from),
            line,
            children,
        };
        let two = item("Two", None, 3, vec![item("Equation", Some("e"), 5, vec![])]);
        let expected = vec![item("One", Some("s"), 1, vec![item("Figure: F", None, 2, vec![]), two])];
        assert_eq!(outline_items(&symbols.unwrap()), expected);
    }

    #[test]
    fn problems_in_the_outline_differ() {
        let text = "\\begin{problem} \\label{a}\n  Let $H$ be a group. % Hm\n\\end{problem}\n\\begin{lemma}[Bezout] x\n\\begin{problem}\n\\end{problem}\n\\section{Two}\nText";
        let item = |name: &str, line| OutlineItem { name: name.into(), detail: None, line, children: vec![] };
        let mut items = vec![item("Problem", 1), item("Lemma", 4), item("Problem", 5), item("Two", 7)];
        tell_apart(&mut items, &text.lines().collect::<Vec<_>>());
        let names: Vec<_> = items.iter().map(|i| i.name.as_str()).collect();
        assert_eq!(names, ["Problem: Let H be a group.", "Lemma", "Problem", "Two"]);
    }

    #[test]
    #[ignore]
    fn restarts_after_a_crash() {
        let (_d, root) = project(&[("main.tex", MAIN)]);
        let lsp = LspState::default();
        assert!(!complete_at_end(&lsp, &root, "main.tex", "\\textb").is_empty());
        lock(&lsp.0).server.as_mut().unwrap().child.kill().unwrap();
        std::thread::sleep(Duration::from_millis(200));
        assert!(!complete_at_end(&lsp, &root, "main.tex", "\\textb").is_empty());
    }

    /// Needs latexmk installed to mean anything.
    #[test]
    #[ignore]
    fn never_runs_the_projects_latexmkrc() {
        let (_d, root) = project(&[("main.tex", MAIN)]);
        let trap = root.join("ran");
        for name in [".latexmkrc", "latexmkrc"] {
            fs::write(root.join(name), format!("open(F, '>', '{}'); close(F); $out_dir = 'x';\n", trap.display())).unwrap();
        }
        let lsp = LspState::default();
        complete_at_end(&lsp, &root, "main.tex", "\\textb");
        std::thread::sleep(Duration::from_secs(2));
        complete_at_end(&lsp, &root, "main.tex", "\\cite{");
        assert!(!trap.exists(), "texlab ran the project's .latexmkrc");
    }
}
