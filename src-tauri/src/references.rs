//! References to labels and entries that don't exist, and labels nothing refers
//! to. When in doubt, nothing is said.

use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;
use tauri::State;

use crate::keys::{self, Kind, Spot};
use crate::project::ProjectState;
use crate::search::{texts, units};

#[derive(Serialize, Debug, PartialEq)]
pub struct Mark {
    /// As the editor counts.
    from: usize,
    to: usize,
    /// "label" or "cite" if it doesn't exist, "unused" for a label.
    what: &'static str,
}

/// Comments, and environments that are shown as they are written.
static SILENT: LazyLock<Regex> = LazyLock::new(|| {
    let whole = ["verbatim", "Verbatim", "lstlisting", "minted", "comment"].map(|e| format!(r"\\begin\{{{e}\*?\}}(?s:.*?)\\end\{{{e}\*?\}}"));
    Regex::new(&format!(r"\\[\\%]|%.*|\\verb\*?\|[^|\n]*\||{}", whole.join("|"))).unwrap()
});
static RESOURCE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\\(addbibresource|addglobalbib|addsectionbib|bibliography|nobibliography)\*?\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}").unwrap());

fn is_silent(silent: &[Range<usize>], at: usize) -> bool {
    let next = silent.partition_point(|r| r.end <= at);
    silent.get(next).is_some_and(|r| r.start <= at)
}

/// Those that count, each with its name.
fn heard(path: &str, text: &str) -> (Vec<(Spot, String)>, Vec<Range<usize>>) {
    let silent: Vec<_> = if path.ends_with(".bib") { vec![] } else { SILENT.find_iter(text).map(|m| m.range()).filter(|r| r.len() > 2).collect() };
    let spots = keys::spots(path, text).into_iter().filter(|s| !is_silent(&silent, s.at.start));
    (spots.map(|s| (s.at.clone(), s)).map(|(at, s)| (s, text[at].to_string())).collect(), silent)
}

/// Names, and those made in a macro, like `fig:#1`.
#[derive(Default)]
struct Names {
    whole: HashSet<String>,
    parts: Vec<(String, String)>,
}

impl Names {
    fn add(&mut self, name: &str) {
        match (name.split(['#', '\\']).next(), name.rsplit(['#', '\\']).next()) {
            (Some(start), Some(end)) if start.len() < name.len() => {
                let end = end.trim_start_matches(|c: char| c.is_ascii_alphanumeric());
                self.parts.push((start.to_lowercase(), end.to_lowercase()));
            }
            // BibTeX takes keys that only differ in case, so those aren't marked.
            _ => drop(self.whole.insert(name.to_lowercase())),
        }
    }

    fn has(&self, name: &str) -> bool {
        let name = name.to_lowercase();
        let fits = |(start, end): &(String, String)| {
            // `\ref{#1}` alone says nothing about which.
            start.len() + end.len() > 0 && name.len() >= start.len() + end.len() && name.starts_with(start) && name.ends_with(end)
        };
        self.whole.contains(&name) || self.parts.iter().any(fits)
    }
}

fn check(files: impl Iterator<Item = (String, String)>, path: &str) -> Vec<Mark> {
    let (mut labels, mut entries, mut refs) = (Names::default(), Names::default(), Names::default());
    let mut other_labels = false;
    let mut resources = vec![];
    let mut there = HashSet::new();
    let mut own = None;
    for (file, text) in files {
        let (spots, silent) = heard(&file, &text);
        for (spot, name) in &spots {
            match (spot.kind, spot.defines) {
                (Kind::Label, true) => labels.add(name),
                (Kind::Label, false) => refs.add(name),
                (Kind::Cite, true) => entries.add(name),
                (Kind::Cite, false) => {}
            }
        }
        // Labels of a document elsewhere.
        other_labels |= text.contains("\\externaldocument") || text.contains("\\externalcitedocument");
        // Entries written in the document itself.
        if text.contains("{filecontents") {
            for (_, name) in heard("x.bib", &text).0 {
                entries.add(&name);
            }
        }
        for m in RESOURCE.captures_iter(&text).filter(|m| !is_silent(&silent, m.get(0).unwrap().start())) {
            resources.extend(m[2].split(',').map(|r| r.trim().trim_end_matches(".bib").rsplit('/').next().unwrap_or_default().to_string()));
        }
        if let Some(name) = file.strip_suffix(".bib") {
            there.insert(name.rsplit('/').next().unwrap_or_default().to_string());
        }
        if file == path {
            own = Some((spots, text));
        }
    }
    // Such as one bibliography for all papers, in another folder.
    let other_entries = resources.iter().any(|r| !there.contains(r));
    let Some((spots, text)) = own.filter(|_| path.ends_with(".tex") || path.ends_with(".ltx")) else { return vec![] };

    let mut marks = vec![];
    let (mut byte, mut unit) = (0, 0);
    let mut spots = spots;
    spots.sort_by_key(|(s, _)| s.at.start);
    for (spot, name) in spots {
        let special = name == "*" || name.contains(['#', '\\']) || ["LastPage", "TotPages"].contains(&name.as_str());
        let is_label = text[..spot.at.start].trim_end().ends_with("\\label{");
        let what = match (spot.kind, spot.defines) {
            _ if special => continue,
            (Kind::Label, false) if !other_labels && !labels.has(&name) => "label",
            (Kind::Cite, false) if !other_entries && !entries.has(&name) => "cite",
            (Kind::Label, true) if is_label && !refs.has(&name) => "unused",
            _ => continue,
        };
        if spot.at.start < byte {
            continue;
        }
        let from = unit + units(&text[byte..spot.at.start]);
        unit = from + units(&text[spot.at.clone()]);
        byte = spot.at.end;
        marks.push(Mark { from, to: unit, what });
    }
    marks
}

/// What to mark in one file. `edited` has the text of files with unsaved changes.
#[tauri::command(async)]
pub fn check_references(project: State<'_, ProjectState>, path: String, edited: HashMap<String, String>) -> Result<Vec<Mark>, String> {
    Ok(check(texts(&project.root()?, &edited), &path))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn marked(files: &[(&str, &str)]) -> Vec<(String, &'static str)> {
        let text = files[0].1.replace("\r\n", "\n");
        let units: Vec<u16> = text.encode_utf16().collect();
        let all = files.iter().map(|(p, t)| (p.to_string(), t.to_string()));
        check(all, files[0].0).into_iter().map(|m| (String::from_utf16(&units[m.from..m.to]).unwrap(), m.what)).collect()
    }

    fn found(files: &[(&str, &str)]) -> String {
        marked(files).iter().map(|(name, what)| format!("{name}:{what}")).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn marks_what_is_missing_or_unused() {
        let bib = ("refs.bib", "@book{Knuth84, title={}}");
        let main = "😀\r\n\\label{a}\\label{b} \\ref{b,c}\r\n\\cite{knuth84, x} \\nocite{*} % \\ref{no}\r\n\\bibliography{refs}\\pageref{LastPage}";
        assert_eq!(found(&[("m.tex", main), bib]), "a:unused c:label x:cite");
        assert_eq!(found(&[("m.tex", "\\ref{d} \\label{e}"), ("o.tex", "\\label{d}\\cref{e}")]), "");
        assert_eq!(found(&[("m.tex", "\\begin{verbatim}\\ref{q}\\end{verbatim} \\verb|\\ref{q}| \\% \\ref{r}")]), "r:label");
    }

    #[test]
    fn says_nothing_when_unsure() {
        assert_eq!(found(&[("m.tex", "\\cite{x}\\addbibresource{/home/me/all.bib}")]), "");
        assert_eq!(found(&[("m.tex", "\\ref{x}\\externaldocument{y}")]), "");
        assert_eq!(found(&[("m.tex", "\\newcommand{\\s}[1]{\\label{sec:#1}\\figref{fig:#1}\\ref{#1}} \\ref{sec:x} \\label{fig:y}")]), "");
        assert_eq!(found(&[("m.tex", "\\cite{x}\\begin{filecontents}{a.bib}@misc{x,}\\end{filecontents}\\bibitem{y}")]), "");
    }

    /// Papers that compile, so most of what is marked as missing would be wrong. `CORPUS` has a folder for each.
    #[test]
    #[ignore = "needs papers"]
    fn real_papers() {
        for paper in std::fs::read_dir(std::env::var("CORPUS").unwrap()).unwrap().flatten() {
            let edited = HashMap::new();
            let all: Vec<_> = texts(&paper.path(), &edited).collect();
            let start = std::time::Instant::now();
            for (path, text) in &all {
                let marks = check(all.iter().cloned(), path);
                let names = |what: &str| marks.iter().filter(|m| m.what == what).map(|m| {
                    let units: Vec<u16> = text.replace("\r\n", "\n").encode_utf16().collect();
                    String::from_utf16_lossy(&units[m.from..m.to])
                }).collect::<Vec<_>>();
                println!("{path}: label {:?} cite {:?} unused {}", names("label"), names("cite"), names("unused").len());
            }
            println!("{:?}: {} files, {:?} each", paper.file_name(), all.len(), start.elapsed() / all.len().max(1) as u32);
        }
    }
}
