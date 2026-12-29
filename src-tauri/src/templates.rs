//! What new projects are made from: templates that come with Meranti, and folders of the user's own.
//!
//! A template of the user is a small project in the app's config folder. Its `meranti.toml` also says
//! which sets of snippets go with it.

use std::collections::BTreeSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};
use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::compile::{CONFIG_FILE, OLD_CONFIG_FILE, load_settings, store_settings};
use crate::project::{self, Entry, ProjectState};

struct BuiltIn {
    id: &'static str,
    name: &'static str,
    about: &'static str,
    main: &'static str,
    others: &'static [(&'static str, &'static str)],
    snippets: &'static [&'static str],
}

macro_rules! homework {
    ($($extra:literal),*) => {
        concat!(
            include_str!("../templates/homework-start.tex"),
            include_str!("../templates/homework-common.tex"),
            include_str!("../templates/homework-numbers.tex"),
            $(include_str!($extra),)*
            include_str!("../templates/homework-body.tex")
        )
    };
}

const BUILT_IN: &[BuiltIn] = &[
    BuiltIn {
        id: "blank",
        name: "Blank page",
        about: "A plain article that decides nothing for you.",
        main: include_str!("../templates/blank.tex"),
        others: &[],
        snippets: &[],
    },
    BuiltIn {
        id: "homework",
        name: "Homework",
        about: "Numbered problems with solutions, parts as (a), (b), and your name and course at the top of each page. For any maths course.",
        main: homework!(),
        others: &[],
        snippets: &["logic", "maths", "proofs"],
    },
    BuiltIn {
        id: "algebra",
        name: "Algebra homework",
        about: "Homework, with commutative diagrams and operators such as \\Hom, \\Aut and \\Gal.",
        main: concat!(
            include_str!("../templates/homework-start.tex"),
            "\\usepackage{tikz-cd}\n",
            include_str!("../templates/homework-common.tex"),
            include_str!("../templates/homework-numbers.tex"),
            include_str!("../templates/algebra.tex"),
            include_str!("../templates/homework-body.tex")
        ),
        others: &[],
        snippets: &["logic", "maths", "proofs", "algebra"],
    },
    BuiltIn {
        id: "combinatorics",
        name: "Combinatorics homework",
        about: "Homework, with graphs drawn in TikZ, multisets, Stirling numbers and falling powers.",
        main: concat!(
            include_str!("../templates/homework-start.tex"),
            "\\usepackage{tikz}\n",
            include_str!("../templates/homework-common.tex"),
            include_str!("../templates/homework-numbers.tex"),
            include_str!("../templates/combinatorics.tex"),
            include_str!("../templates/homework-body.tex")
        ),
        others: &[],
        snippets: &["logic", "maths", "proofs", "combinatorics"],
    },
    BuiltIn {
        id: "probability",
        name: "Probability homework",
        about: "Homework for probability and stochastic processes: \\P, \\E, \\Var, kinds of convergence, and Markov chains drawn in TikZ.",
        main: concat!(
            include_str!("../templates/homework-start.tex"),
            "\\usepackage{tikz}\n",
            include_str!("../templates/homework-common.tex"),
            include_str!("../templates/homework-numbers.tex"),
            include_str!("../templates/probability.tex"),
            include_str!("../templates/homework-body.tex")
        ),
        others: &[],
        snippets: &["logic", "maths", "proofs", "probability"],
    },
    BuiltIn {
        id: "notes",
        name: "Lecture notes",
        about: "One document for a whole course: contents, a line for each lecture, and theorems counted by section.",
        main: include_str!("../templates/notes.tex"),
        others: &[],
        snippets: &["logic", "maths", "proofs"],
    },
    BuiltIn {
        id: "topic",
        name: "Maths notes",
        about: "Notes on a topic, to learn from: the idea, definitions, examples and results in colours, what to be careful about, and a list of your open questions.",
        main: include_str!("../templates/topic.tex"),
        others: &[],
        snippets: &["logic", "maths", "proofs"],
    },
    BuiltIn {
        id: "paper",
        name: "Short paper",
        about: "An abstract, sections and a bibliography in a file of its own.",
        main: include_str!("../templates/paper.tex"),
        others: &[("references.bib", include_str!("../templates/references.bib"))],
        snippets: &["maths", "proofs"],
    },
];

/// Name, main file and other files of those that come with Meranti, for working offline.
pub fn documents() -> impl Iterator<Item = (&'static str, &'static str, &'static [(&'static str, &'static str)])> {
    // Nothing to typeset, so no PDF.
    BUILT_IN.iter().filter(|t| t.id != "blank").map(|t| (t.name, t.main, t.others))
}

/// Written in a template as `<<title>>`, for what the user fills in.
const FIELDS: &[&str] = &["title", "author", "course"];
const MAIN: &str = "main.tex";
/// More is no template, but a folder chosen by mistake.
const MOST_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    /// Of one of the user's own, the name of its folder.
    id: String,
    own: bool,
    name: String,
    about: String,
    /// The text of the main file.
    main: String,
    /// Which of `FIELDS` it asks for.
    fields: Vec<&'static str>,
    snippets: Option<Vec<String>>,
}

#[derive(Deserialize)]
pub struct Which {
    id: String,
    own: bool,
}

#[derive(Deserialize, Default)]
pub struct Values {
    title: String,
    author: String,
    course: String,
}

/// The project's settings, under either name.
const SETTINGS: [&str; 2] = [CONFIG_FILE, OLD_CONFIG_FILE];

type Files = Vec<(String, Vec<u8>)>;

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("templates");
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    dir.canonicalize().map_err(|e| format!("{}: {e}", dir.display()))
}

/// A folder's name, not a path, and not one that is hidden or that Windows couldn't have.
fn valid_name(name: &str) -> Result<&str, String> {
    let name = name.trim();
    let single = Path::new(name).components().eq([Component::Normal(name.as_ref())]);
    if name.is_empty() {
        return Err("Give it a name.".to_string());
    }
    if !single || name.starts_with('.') || name.ends_with('.') || name.contains(|c: char| c.is_control() || "/\\:*?\"<>|".contains(c)) {
        return Err(format!("“{name}” can't be the name of a folder. Leave out / \\ : * ? \" < > | and a dot at either end."));
    }
    Ok(name)
}

/// Everything in it but what the app hides, and links.
fn files_in(root: &Path) -> Vec<String> {
    fn walk(root: &Path, entries: &[Entry], found: &mut Vec<String>) {
        for e in entries {
            match &e.children {
                Some(inside) => walk(root, inside, found),
                None if root.join(&e.path).symlink_metadata().is_ok_and(|m| m.is_file()) => found.push(e.path.clone()),
                None => {}
            }
        }
    }
    let mut found = vec![];
    walk(root, &project::list_dir(root, ""), &mut found);
    found
}

fn read_all(root: &Path, paths: &[String]) -> Result<Files, String> {
    let size: u64 = paths.iter().filter_map(|p| fs::metadata(root.join(p)).ok()).map(|m| m.len()).sum();
    if size > MOST_BYTES {
        return Err("This folder is too big for a template (over 50 MB). Keep only the preamble instead.".to_string());
    }
    paths.iter().map(|p| Ok((p.clone(), fs::read(project::resolve(root, p)?).map_err(|e| format!("{p}: {e}"))?))).collect()
}

/// What the user typed is text, not LaTeX.
fn escaped(text: &str) -> String {
    let mut out = String::new();
    for c in text.trim().chars() {
        match c {
            '\\' => out.push_str("\\textbackslash{}"),
            '~' => out.push_str("\\textasciitilde{}"),
            '^' => out.push_str("\\textasciicircum{}"),
            '{' | '}' | '&' | '%' | '$' | '#' | '_' => out.extend(['\\', c]),
            c if c.is_control() => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

fn is_tex(path: &str) -> bool {
    path.to_lowercase().ends_with(".tex")
}

fn fill(files: &mut Files, values: &Values) {
    for (path, bytes) in files {
        let Some(text) = is_tex(path).then(|| std::str::from_utf8(bytes).ok()).flatten() else { continue };
        let filled = FIELDS.iter().zip([&values.title, &values.author, &values.course]).fold(text.to_string(), |text, (field, value)| {
            text.replace(&format!("<<{field}>>"), &escaped(value))
        });
        *bytes = filled.into_bytes();
    }
}

/// Makes a folder that wasn't there. Leaves nothing behind if it fails.
fn make(parent: &Path, name: &str, files: &Files, snippets: Option<Vec<String>>) -> Result<PathBuf, String> {
    let name = valid_name(name)?;
    let parent = parent.canonicalize().map_err(|e| format!("{}: {e}", parent.display()))?;
    let root = parent.join(name);
    fs::create_dir(&root).map_err(|e| match e.kind() {
        ErrorKind::AlreadyExists => format!("There is already something called {name} in {}. Choose another name.", parent.display()),
        _ => format!("{}: {e}", root.display()),
    })?;
    let write = || {
        for (path, bytes) in files {
            let full = project::resolve(&root, path)?;
            fs::create_dir_all(full.parent().unwrap_or(&root)).map_err(|e| format!("{path}: {e}"))?;
            fs::write(full, bytes).map_err(|e| format!("{path}: {e}"))?;
        }
        let mut settings = load_settings(&root)?;
        if settings.snippets != snippets {
            settings.snippets = snippets;
            store_settings(&root, &settings)?;
        }
        Ok(())
    };
    // Only what was just made.
    write().inspect_err(|_: &String| drop(fs::remove_dir_all(&root)))?;
    Ok(root)
}

fn built_in(id: &str) -> Result<Files, String> {
    let t = BUILT_IN.iter().find(|t| t.id == id).ok_or("There is no such template.")?;
    let main = (MAIN.to_string(), t.main.as_bytes().to_vec());
    Ok(std::iter::once(main).chain(t.others.iter().map(|(path, text)| (path.to_string(), text.as_bytes().to_vec()))).collect())
}

fn own_root(templates: &Path, id: &str) -> Result<PathBuf, String> {
    let root = templates.join(valid_name(id)?);
    if root.symlink_metadata().is_ok_and(|m| m.is_dir()) { Ok(root) } else { Err(format!("The template {id} is no longer there.")) }
}

fn files_of(templates: &Path, which: &Which) -> Result<Files, String> {
    if !which.own {
        return built_in(&which.id);
    }
    let root = own_root(templates, &which.id)?;
    read_all(&root, &files_in(&root))
}

fn fields_in(files: &Files) -> Vec<&'static str> {
    let has = |field: &str| files.iter().any(|(path, bytes)| is_tex(path) && String::from_utf8_lossy(bytes).contains(&format!("<<{field}>>")));
    FIELDS.iter().copied().filter(|f| has(f)).collect()
}

fn list(templates: &Path) -> Vec<Template> {
    let own = project::list_dir(templates, "").into_iter().filter(|e| e.children.is_some()).filter_map(|e| {
        let root = templates.join(&e.path);
        let paths = files_in(&root);
        let settings = load_settings(&root).unwrap_or_default();
        let main = settings.main.or_else(|| project::main_file(&root))?;
        let text = String::from_utf8_lossy(&fs::read(project::resolve(&root, &main).ok()?).ok()?).into_owned();
        let tex: Vec<String> = paths.iter().filter(|p| is_tex(p)).cloned().collect();
        let more = paths.iter().filter(|p| **p != main && !SETTINGS.contains(&p.as_str())).count();
        Some(Template {
            fields: fields_in(&read_all(&root, &tex).ok()?),
            about: match more {
                0 => format!("Yours: {main}."),
                1 => format!("Yours: {main} and one more file."),
                n => format!("Yours: {main} and {n} more files."),
            },
            name: e.name.clone(),
            id: e.name,
            own: true,
            main: text,
            snippets: settings.snippets,
        })
    });
    let ours = BUILT_IN.iter().map(|t| Template {
        id: t.id.to_string(),
        own: false,
        name: t.name.to_string(),
        about: t.about.to_string(),
        main: t.main.to_string(),
        fields: fields_in(&built_in(t.id).unwrap_or_default()),
        snippets: Some(t.snippets.iter().map(|s| s.to_string()).collect()),
    });
    own.chain(ours).collect()
}

static BEGIN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^([^%\n]*?)\\begin\{document\}").unwrap());
/// The title, and what belongs to it.
static OPENING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\maketitle(?:\s*\\(?:tableofcontents|thispagestyle\{\w+\}))*").unwrap());
static INPUT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^[^%\n]*?\\(?:input|include)\s*\{([^{}]*)\}").unwrap());
static LOADS_FILE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^([^%\n]*?)\\input\s*\{([^{}]*)\}").unwrap());
static LOADED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\(?:usepackage|RequirePackage|documentclass|LoadClass)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}").unwrap());

fn preamble(text: &str) -> &str {
    BEGIN.find(text).map_or(text, |m| &text[..m.end()])
}

/// The preamble, and an empty page.
fn without_body(text: &str) -> Result<String, String> {
    if !BEGIN.is_match(text) || !text.contains("\\documentclass") {
        return Err("This file has no preamble: it needs a \\documentclass and a \\begin{document}.".to_string());
    }
    let head = preamble(text);
    let title = OPENING.find(&text[head.len()..]).map(|m| format!("\n{}\n", m.as_str().trim())).unwrap_or_default();
    let text = format!("{head}{title}\n\n\\end{{document}}\n");
    Ok(if head.contains("\r\n") { text.replace("\r\n", "\n").replace('\n', "\r\n") } else { text })
}

/// Puts `<<title>>` in place of what `\title{...}` says, and the same for the author.
fn with_fields(text: &str) -> String {
    ["title", "author"].iter().fold(text.to_string(), |text, field| {
        let start = Regex::new(&format!(r"(?m)^[ \t]*\\{field}\s*(?:\[[^\]]*\]\s*)?\{{")).unwrap();
        let Some(from) = start.find(&text).map(|m| m.end()) else { return text };
        let mut depth = 1;
        let mut skip = false;
        for (i, c) in text[from..].char_indices() {
            match c {
                _ if skip => skip = false,
                '\\' => skip = true,
                '{' => depth += 1,
                '}' => depth -= 1,
                _ => {}
            }
            if depth == 0 {
                let value = &text[from..from + i];
                if value.trim().is_empty() {
                    return format!("{}<<{field}>>{}", &text[..from], &text[from + i..]);
                }
                // The top of each page often says it again.
                return text.replace(&format!("{{{value}}}"), &format!("{{<<{field}>>}}"));
            }
        }
        text
    })
}

/// The files that a preamble takes from the project, besides the settings.
fn preamble_files(main: &str, text: &str, there: &BTreeSet<String>) -> Vec<String> {
    let folder = main.rfind('/').map_or("", |at| &main[..=at]);
    let mut found = vec![];
    for m in INPUT.captures_iter(preamble(text)) {
        let name = format!("{folder}{}", m[1].trim().trim_start_matches("./"));
        found.extend([format!("{name}.tex"), name].into_iter().find(|p| there.contains(p)));
    }
    // Packages and classes can ask for one another, so all of them.
    found.extend(there.iter().filter(|p| [".sty", ".cls", ".def", ".cfg", ".bst", ".bbx", ".cbx"].iter().any(|end| p.ends_with(end))).cloned());
    found.extend(there.iter().filter(|p| SETTINGS.contains(&p.as_str())).cloned());
    found.retain(|p| p != main);
    found.sort();
    found.dedup();
    found
}

fn save(templates: &Path, root: &Path, main: &str, name: &str, whole: bool, snippets: Vec<String>) -> Result<PathBuf, String> {
    let read = |p: &str| {
        let bytes = fs::read(project::resolve(root, p)?).map_err(|e| format!("{p}: {e}"))?;
        String::from_utf8(bytes).map_err(|_| format!("{p} is not a UTF-8 text file"))
    };
    let text = read(main)?;
    let there: BTreeSet<String> = files_in(root).into_iter().collect();
    let paths = if whole { there.iter().filter(|p| *p != main).cloned().collect() } else { preamble_files(main, &text, &there) };
    let mut files = read_all(root, &paths)?;
    files.push((main.to_string(), with_fields(&if whole { text } else { without_body(&text)? }).into_bytes()));
    make(templates, name, &files, Some(snippets))
}

/// A template of the preamble of any file, and the packages beside it that it loads.
fn import(templates: &Path, file: &Path) -> Result<String, String> {
    let shown = file.display();
    let bytes = fs::read(file).map_err(|e| format!("{shown}: {e}"))?;
    let text = String::from_utf8(bytes).map_err(|_| format!("{shown} is not a UTF-8 text file"))?;
    let head = without_body(&text)?;
    let beside = file.parent().unwrap_or(Path::new("")).canonicalize().map_err(|e| format!("{shown}: {e}"))?;
    let mut paths = vec![];
    for m in LOADED.captures_iter(&head) {
        for name in m[1].split(',') {
            paths.extend([".sty", ".cls"].iter().map(|end| format!("{}{end}", name.trim())));
        }
    }
    for m in INPUT.captures_iter(preamble(&head)) {
        paths.extend([format!("{}.tex", m[1].trim()), m[1].trim().to_string()]);
    }
    paths.retain(|p| project::resolve(&beside, p).is_ok_and(|full| full.is_file()));
    paths.sort();
    paths.dedup();
    let mut files = read_all(&beside, &paths)?;
    files.retain(|(p, _)| p != MAIN);
    files.push((MAIN.to_string(), with_fields(&head).into_bytes()));
    let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or_default();
    // Every other file is called main.
    let folder = beside.file_name().and_then(|s| s.to_str()).unwrap_or_default();
    let name = if stem == "main" && valid_name(folder).is_ok() { folder } else { stem };
    let free = (1..).map(|n| if n == 1 { name.to_string() } else { format!("{name} {n}") }).find(|n| templates.join(n).symlink_metadata().is_err());
    let name = free.unwrap_or_default();
    make(templates, &name, &files, None)?;
    Ok(name)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Source {
    text: String,
    /// Packages that lie beside the file and that it loads.
    packages: Vec<String>,
}

/// A file with what its preamble loads by `\input` put in its place, as only its text is taken.
fn source(file: &Path) -> Result<Source, String> {
    const MOST: u64 = 1024 * 1024;
    fn read(file: &Path) -> Result<String, String> {
        let shown = file.display();
        if fs::metadata(file).map_err(|e| format!("{shown}: {e}"))?.len() > MOST {
            return Err(format!("{shown} is too big for a preamble (over 1 MB)."));
        }
        String::from_utf8(fs::read(file).map_err(|e| format!("{shown}: {e}"))?).map_err(|_| format!("{shown} is not a UTF-8 text file"))
    }
    fn whole(text: &str, beside: &Path, depth: u8) -> String {
        let end = preamble(text).len();
        let head = LOADS_FILE.replace_all(&text[..end], |m: &regex::Captures| {
            let name = m[2].trim();
            let found = [format!("{name}.tex"), name.to_string()].iter().find_map(|p| project::resolve(beside, p).ok().filter(|full| full.is_file()));
            match found.and_then(|full| read(&full).ok()).filter(|_| depth < 5) {
                Some(inside) => format!("{}{}", &m[1], whole(&inside, beside, depth + 1).trim_end()),
                None => m[0].to_string(),
            }
        });
        format!("{head}{}", &text[end..])
    }
    let beside = file.parent().unwrap_or(Path::new("")).canonicalize().map_err(|e| format!("{}: {e}", file.display()))?;
    let text = whole(&read(file)?, &beside, 0);
    let names = LOADED.captures_iter(preamble(&text)).flat_map(|m| m[1].split(',').map(|n| format!("{}.sty", n.trim())).collect::<Vec<_>>());
    let mut packages: Vec<String> = names.filter(|p| project::resolve(&beside, p).is_ok_and(|full| full.is_file())).collect();
    packages.sort();
    packages.dedup();
    Ok(Source { text, packages })
}

/// `file` is one the user picked.
#[tauri::command(async)]
pub fn read_preamble(file: String) -> Result<Source, String> {
    source(Path::new(&file))
}

fn shown(path: PathBuf) -> String {
    path.to_string_lossy().into_owned()
}

#[tauri::command(async)]
pub fn list_templates(app: AppHandle) -> Result<Vec<Template>, String> {
    Ok(list(&folder(&app)?))
}

/// Returns the new folder. `snippets` is `None` to leave them to the app's settings.
#[tauri::command(async)]
pub fn create_project(app: AppHandle, template: Which, parent: String, name: String, values: Values, snippets: Option<Vec<String>>) -> Result<String, String> {
    let mut files = files_of(&folder(&app)?, &template)?;
    fill(&mut files, &values);
    make(Path::new(&parent), &name, &files, snippets).map(shown)
}

/// A copy of a template for the user to change. Returns its folder.
#[tauri::command(async)]
pub fn copy_template(app: AppHandle, template: Which, name: String, snippets: Vec<String>) -> Result<String, String> {
    let templates = folder(&app)?;
    make(&templates, &name, &files_of(&templates, &template)?, Some(snippets)).map(shown)
}

/// Makes one of the open project. With `whole`, its text and pictures too, not only the preamble of `main`.
#[tauri::command(async)]
pub fn save_template(app: AppHandle, state: State<'_, ProjectState>, main: String, name: String, whole: bool, snippets: Vec<String>) -> Result<(), String> {
    save(&folder(&app)?, &state.root()?, &main, &name, whole, snippets).map(|_| ())
}

/// `file` is one the user picked. Returns the template's name.
#[tauri::command(async)]
pub fn import_template(app: AppHandle, file: String) -> Result<String, String> {
    import(&folder(&app)?, Path::new(&file))
}

/// To open it like a project.
#[tauri::command(async)]
pub fn template_folder(app: AppHandle, id: String) -> Result<String, String> {
    own_root(&folder(&app)?, &id).map(shown)
}

#[tauri::command(async)]
pub fn trash_template(app: AppHandle, id: String) -> Result<(), String> {
    trash::delete(own_root(&folder(&app)?, &id)?).map_err(|e| format!("Couldn't move {id} to the trash, so it wasn't deleted. {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::BUILD_DIR;

    fn dir() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        (dir, root)
    }

    fn put(root: &Path, files: &[(&str, &str)]) {
        for (path, text) in files {
            fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
            fs::write(root.join(path), text).unwrap();
        }
    }

    #[test]
    fn fills_in_what_the_user_typed_as_text() {
        let (_d, root) = dir();
        let mut files = built_in("homework").unwrap();
        fill(&mut files, &Values { title: "Groups & 100% \\input{x}".into(), author: "Å. B_c".into(), course: "".into() });
        let made = make(&root, " hw 1 ", &files, Some(vec!["logic".into()])).unwrap();
        assert_eq!(made, root.join("hw 1"));
        let text = fs::read_to_string(made.join(MAIN)).unwrap();
        assert!(text.contains("\\title{Groups \\& 100\\% \\textbackslash{}input\\{x\\}}") && text.contains("\\author{Å. B\\_c}"));
        assert!(!text.contains("<<"));
        assert_eq!(load_settings(&made).unwrap().snippets, Some(vec!["logic".to_string()]));
        assert!(!make(&root, "plain", &files, None).unwrap().join("meranti.toml").exists());
    }

    #[test]
    fn never_replaces_anything_nor_leaves_the_chosen_folder() {
        let (_d, root) = dir();
        put(&root, &[("mine/main.tex", "text")]);
        let files = built_in("blank").unwrap();
        assert!(make(&root, "mine", &files, None).unwrap_err().contains("already"));
        assert_eq!(fs::read_to_string(root.join("mine/main.tex")).unwrap(), "text");
        for bad in ["", " ", "..", ".", "a/b", "/tmp/x", ".hidden", "a\\b"] {
            assert!(make(&root, bad, &files, None).is_err(), "{bad:?} should be refused");
        }
        // One that can't be written leaves nothing.
        assert!(make(&root, "half", &vec![("a.tex".into(), vec![]), ("../b.tex".into(), vec![])], None).is_err());
        assert!(!root.join("half").exists() && !root.join("b.tex").exists());
    }

    #[test]
    fn a_project_becomes_a_template_and_a_project_again() {
        let (_d, root) = dir();
        let (_t, templates) = dir();
        let main = "\\documentclass{article}\n% \\begin{document}\n\\input{macros}\n\\title{On $\\{x\\}$ and {y}}\n\\author{Me}\n\\lhead{Me}\n\\begin{document}\n\\maketitle\n\\thispagestyle{empty}\nSecret\n\\end{document}\n";
        put(&root, &[("main.tex", main), ("macros.tex", "m"), ("own.sty", "s"), ("part.tex", "p"), ("fig/a.png", "i"), (".git/config", "g"), (&format!("{BUILD_DIR}/x"), "b"), ("meranti.toml", "language = \"de\"\n")]);
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc/hostname", root.join("link.tex")).unwrap();

        let small = save(&templates, &root, "main.tex", "Small", false, vec!["mine".into()]).unwrap();
        assert_eq!(files_in(&small), ["macros.tex", "main.tex", "meranti.toml", "own.sty"]);
        let text = fs::read_to_string(small.join("main.tex")).unwrap();
        assert!(text.contains("\\title{<<title>>}\n\\author{<<author>>}\n\\lhead{<<author>>}\n\\begin{document}\n\\maketitle\n\\thispagestyle{empty}\n") && !text.contains("Secret"), "{text}");
        assert!(text.ends_with("\\end{document}\n"));
        assert_eq!(load_settings(&small).unwrap().language.as_deref(), Some("de"));

        let whole = save(&templates, &root, "main.tex", "Whole", true, vec![]).unwrap();
        assert_eq!(files_in(&whole), ["fig/a.png", "macros.tex", "main.tex", "meranti.toml", "own.sty", "part.tex"]);
        assert!(fs::read_to_string(whole.join("main.tex")).unwrap().contains("Secret"));
        assert!(save(&templates, &root, "main.tex", "Whole", true, vec![]).is_err());

        let all = list(&templates);
        assert_eq!(all.iter().filter(|t| t.own).map(|t| t.name.as_str()).collect::<Vec<_>>(), ["Small", "Whole"]);
        assert_eq!(all[0].fields, ["title", "author"]);
        assert_eq!(all[0].snippets, Some(vec!["mine".to_string()]));
        assert_eq!(files_of(&templates, &Which { id: "Small".into(), own: true }).unwrap().len(), 4);
        assert!(files_of(&templates, &Which { id: "../x".into(), own: true }).is_err());
    }

    #[test]
    fn takes_the_preamble_of_any_file() {
        let (_d, root) = dir();
        let (_t, templates) = dir();
        put(&root, &[("old hw.tex", "\\documentclass{article}\n\\usepackage{amsmath, mine}\n\\begin{document}\nx\n\\end{document}"), ("mine.sty", "s"), ("other.sty", "o"), ("part.tex", "\\section{A}")]);
        assert_eq!(import(&templates, &root.join("old hw.tex")).unwrap(), "old hw");
        assert_eq!(import(&templates, &root.join("old hw.tex")).unwrap(), "old hw 2");
        assert_eq!(files_in(&templates.join("old hw")), ["main.tex", "mine.sty"]);
        assert!(import(&templates, &root.join("part.tex")).unwrap_err().contains("no preamble"));
    }

    #[test]
    fn reads_a_preamble_with_what_it_loads() {
        let (_d, root) = dir();
        put(&root, &[
            ("a.tex", "\\documentclass{article}\n\\usepackage{amsmath, own}\n\\input{defs}\n% \\input{defs}\n\\input{gone}\n\\input{../out}\n\\begin{document}\n\\input{defs}\n\\end{document}\n"),
            ("defs.tex", "\\newcommand{\\A}{a}\n\\input{more.tex}\n"),
            ("more.tex", "\\newcommand{\\B}{$1}\n"),
            ("loop.tex", "\\input{loop}"),
            ("own.sty", "s"),
        ]);
        let found = source(&root.join("a.tex")).unwrap();
        let expected = "\\documentclass{article}\n\\usepackage{amsmath, own}\n\\newcommand{\\A}{a}\n\\newcommand{\\B}{$1}\n% \\input{defs}\n\\input{gone}\n\\input{../out}\n\\begin{document}\n\\input{defs}\n\\end{document}\n";
        assert_eq!(found, Source { text: expected.into(), packages: vec!["own.sty".into()] });
        assert!(source(&root.join("loop.tex")).is_ok());
        assert!(source(&root.join("none.tex")).is_err());
    }

    /// The order is what `placesFor` in `src/preambleParts.ts` makes of them; its test has it too.
    #[test]
    #[ignore]
    fn parts_of_preambles_compile_together() {
        const ORDER: [&str; 11] = ["page", "maths", "figures", "drawings", "links", "theorems", "homework", "colours", "algebra", "combinatorics", "probability"];
        let parts = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/preambles");
        assert_eq!(fs::read_dir(&parts).unwrap().count(), ORDER.len());
        let copy = |root: &Path, ids: &[&str], body: &str| {
            let loads: String = ids.iter().map(|id| format!("\\input{{preamble/{id}}}\n")).collect();
            put(root, &[("main.tex", &format!("\\documentclass{{article}}\n{loads}\\begin{{document}}\n{body}\n\\end{{document}}\n"))]);
            fs::create_dir_all(root.join("preamble")).unwrap();
            for id in ids {
                fs::copy(parts.join(format!("{id}.tex")), root.join(format!("preamble/{id}.tex"))).unwrap();
            }
            crate::compile::build_for_test(root)
        };
        let (_d, root) = dir();
        let all = r"\section{A}\begin{lemma}\label{l}$\abs{x} \in \R$, $\Hom(\F, \Z)$\end{lemma}\begin{definition}\label{d}$\stirling{n}{k}$\end{definition}
            \begin{problem}\label{p}$\P(A) = \E[\ind{A}]$\end{problem}\begin{solution}\begin{enumerate}\item By \cref{l,d,p}.\end{enumerate}\end{solution}
            \begin{tikzcd}A \arrow[r] & B\end{tikzcd}\begin{tabular}{l}\toprule a\\\bottomrule\end{tabular}";
        let r = copy(&root, &ORDER, all);
        assert!(r.pdf.is_some() && r.diagnostics.is_empty(), "{:?}", r.diagnostics);
        for id in ORDER {
            let (_d, root) = dir();
            let r = copy(&root, &[id], "Text");
            assert!(r.pdf.is_some() && r.diagnostics.is_empty(), "{id}: {:?}", r.diagnostics);
        }
    }

    #[test]
    #[ignore]
    fn built_in_templates_compile() {
        for t in BUILT_IN {
            let (_d, root) = dir();
            let mut files = built_in(t.id).unwrap();
            fill(&mut files, &Values { title: "Set 1".into(), author: "A. Student".into(), course: "Maths 101".into() });
            if t.id == "blank" {
                files[0].1 = t.main.replace("\\begin{document}\n", "\\begin{document}\nText\n").into_bytes();
            }
            let made = make(&root, "new", &files, None).unwrap();
            let r = crate::compile::build_for_test(&made);
            assert!(r.pdf.is_some() && r.diagnostics.is_empty(), "{}: {:?}", t.id, r.diagnostics);
        }
    }
}
