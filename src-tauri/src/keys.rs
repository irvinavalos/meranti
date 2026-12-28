//! Labels and citation keys: where each is used, and renaming it everywhere.

use std::collections::HashMap;
use std::ops::Range;
use std::sync::LazyLock;

use regex::Regex;
use serde::Deserialize;
use tauri::State;

use crate::project::ProjectState;
use crate::search::{FileChange, texts};

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Label,
    Cite,
}

/// A label or key in a file.
#[derive(Debug, PartialEq)]
pub struct Spot {
    pub kind: Kind,
    pub at: Range<usize>,
    /// Where it is made, not used.
    pub defines: bool,
}

static COMMAND: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\\([A-Za-z]*label|[A-Za-z]*ref(?:range|s)?|(?:[A-Za-z]*)[Cc]ite[A-Za-z]*|bibitem)(?:\*|\b)").unwrap()
});
/// Named alike, but their arguments are links, text or styles.
const NO_KEYS: [&str; 7] = ["href", "makelabel", "citestyle", "setcitestyle", "citetext", "defcitealias", "citereset"];
/// As in the options of a listing.
static LABEL_OPTION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\[,\s]label\s*=\s*(?:\{([^{}]*)\}|([^,\]{}\s]+))").unwrap());
static ENTRY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"@([A-Za-z]+)\s*[{(]\s*([^\s,{}()]+)\s*,").unwrap());
static BIB_FIELD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?i)\b(?:crossref|xref|xdata|related|entryset)\s*=\s*[{"]([^{}"]*)[}"]"#).unwrap());

/// The parts of a list like `a, b` that starts at `start`.
fn listed(text: &str, start: usize) -> impl Iterator<Item = Range<usize>> {
    let mut at = start;
    text.split(',').filter_map(move |part| {
        let from = at + (part.len() - part.trim_start().len());
        at += part.len() + 1;
        let name = part.trim();
        (!name.is_empty()).then(|| from..from + name.len())
    })
}

/// Past the bracket that closes the one `text` starts with; not beyond a blank line.
fn group(text: &str) -> Option<usize> {
    let (open, close) = if text.starts_with('{') { ('{', '}') } else { ('[', ']') };
    let mut depth = 0;
    for (i, c) in text.char_indices() {
        if c == open {
            depth += 1;
        } else if c == close {
            depth -= 1;
            if depth == 0 {
                return Some(i + 1);
            }
        } else if text[i..].starts_with("\n\n") {
            return None;
        }
    }
    None
}

fn in_tex(text: &str) -> Vec<Spot> {
    let mut found = vec![];
    for m in COMMAND.captures_iter(text) {
        let name = &m[1];
        if NO_KEYS.contains(&name) {
            continue;
        }
        let kind = if name.to_lowercase().contains("cite") || name == "bibitem" { Kind::Cite } else { Kind::Label };
        let defines = name.ends_with("label") || name == "bibitem";
        let mut at = m.get(0).unwrap().end();
        // Only \cites, \crefrange and the like take several.
        let mut arguments = if name.ends_with("cites") || name.ends_with("range") { 9 } else { 1 };
        while arguments > 0 {
            let next = at + text[at..].len() - text[at..].trim_start().len();
            if text[at..next].matches('\n').count() > 1 || !text[next..].starts_with(['[', '{']) {
                break;
            }
            let Some(size) = group(&text[next..]) else { break };
            let inside = next + 1..next + size - 1;
            let is_key = text[next..].starts_with('{') || name == "hyperref";
            if is_key {
                found.extend(listed(&text[inside.clone()], inside.start).map(|at| Spot { kind, at, defines }));
                arguments -= 1;
            }
            at = next + size;
        }
    }
    for m in LABEL_OPTION.captures_iter(text) {
        let name = m.get(1).or(m.get(2)).unwrap();
        found.push(Spot { kind: Kind::Label, at: name.range(), defines: true });
    }
    found
}

fn in_bib(text: &str) -> Vec<Spot> {
    let entries = ENTRY.captures_iter(text).filter(|m| !["string", "comment", "preamble"].contains(&m[1].to_lowercase().as_str()));
    let mut found: Vec<Spot> = entries.map(|m| Spot { kind: Kind::Cite, at: m.get(2).unwrap().range(), defines: true }).collect();
    for m in BIB_FIELD.captures_iter(text) {
        let list = m.get(1).unwrap();
        found.extend(listed(list.as_str(), list.start()).map(|at| Spot { kind: Kind::Cite, at, defines: false }));
    }
    found
}

pub fn spots(path: &str, text: &str) -> Vec<Spot> {
    let ending = path.rsplit('.').next().unwrap_or_default().to_lowercase();
    match ending.as_str() {
        "bib" => in_bib(text),
        "tex" | "ltx" | "sty" | "cls" | "tikz" => in_tex(text),
        _ => vec![],
    }
}

fn rename(files: impl Iterator<Item = (String, String)>, kind: Kind, from: &str, to: &str) -> Result<Vec<FileChange>, String> {
    let to = to.trim();
    if to.is_empty() || to.contains(['{', '}', '[', ']', ',', '%', '\\', '#', '~', '\n']) {
        return Err("A name can't be empty or have any of { } [ ] , % \\ # ~ in it.".into());
    }
    let mut changes = vec![];
    for (path, text) in files {
        let mut here = vec![];
        for spot in spots(&path, &text) {
            let name = &text[spot.at.clone()];
            if spot.kind != kind {
                continue;
            }
            if name == to && spot.defines && from != to {
                return Err(format!("“{to}” already exists, in {path}. Choose another name."));
            }
            if name == from {
                here.push((spot.at, to.to_string()));
            }
        }
        here.sort_by_key(|(at, _)| at.start);
        here.dedup_by_key(|(at, _)| at.start);
        changes.extend(FileChange::new(&path, &text, &here));
    }
    Ok(changes)
}

/// What renaming it everywhere would change; nothing is written yet. With the same name twice, where it is used.
#[tauri::command(async)]
pub fn rename_key(
    project: State<'_, ProjectState>,
    kind: Kind,
    from: String,
    to: String,
    edited: HashMap<String, String>,
) -> Result<Vec<FileChange>, String> {
    rename(texts(&project.root()?, &edited), kind, &from, &to)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn renamed(path: &str, text: &str, kind: Kind) -> String {
        let files = [(path.to_string(), text.to_string())];
        rename(files.into_iter(), kind, "a", "new").unwrap().pop().map_or(text.into(), |c| c.new)
    }

    #[test]
    fn renames_labels_wherever_they_are_used() {
        for (old, new) in [
            ("\\label{a} \\ref{a} \\eqref{ a } \\ref{ab}", "\\label{new} \\ref{new} \\eqref{ new } \\ref{ab}"),
            ("\\cref{b, a,c} \\Cref*{a}", "\\cref{b, new,c} \\Cref*{new}"),
            ("\\crefrange{b}{a}", "\\crefrange{b}{new}"),
            ("\\hyperref[a]{a}", "\\hyperref[new]{a}"),
            ("\\begin{lstlisting}[caption=x, label=a]", "\\begin{lstlisting}[caption=x, label=new]"),
            ("[label={a}]", "[label={new}]"),
            ("\\cite{a} \\href{a}{a} \\ref{b}{a}", "\\cite{a} \\href{a}{a} \\ref{b}{a}"),
        ] {
            assert_eq!(renamed("x.tex", old, Kind::Label), new);
        }
    }

    #[test]
    fn renames_citation_keys_also_in_the_bibliography() {
        for (old, new) in [
            ("\\cite{a,b} \\citep[see][p.~3]{a} \\nocite{a}", "\\cite{new,b} \\citep[see][p.~3]{new} \\nocite{new}"),
            ("\\parencites[1]{b}[2]{a} \\cite{b}{a}", "\\parencites[1]{b}[2]{new} \\cite{b}{a}"),
            ("\\bibitem[A]{a} \\textcite{a} \\label{a}", "\\bibitem[A]{new} \\textcite{new} \\label{a}"),
        ] {
            assert_eq!(renamed("x.tex", old, Kind::Cite), new);
        }
        let bib = "@article{a,\n title={a},\n}\n@book( a , x={1})\n@misc{b, crossref = {a}}\n@string{a, }";
        assert_eq!(renamed("x.bib", bib, Kind::Cite), "@article{new,\n title={a},\n}\n@book( new , x={1})\n@misc{b, crossref = {new}}\n@string{a, }");
    }

    #[test]
    fn refuses_names_that_exist_or_cannot_be() {
        let files = || [("m.tex".to_string(), "\\label{a} \\label{b} \\ref{c}".to_string())].into_iter();
        assert!(rename(files(), Kind::Label, "a", "b").unwrap_err().contains("m.tex"));
        assert!(rename(files(), Kind::Label, "a", "x,y").is_err() && rename(files(), Kind::Label, "a", " ").is_err());
        assert!(rename(files(), Kind::Label, "a", "c").is_ok());
        // The same name asks where it is.
        assert_eq!(rename(files(), Kind::Label, "a", "a").unwrap()[0].edits.len(), 1);
    }
}
