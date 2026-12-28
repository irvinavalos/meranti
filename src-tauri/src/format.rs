//! Formatting LaTeX without changing what it prints.
//!
//! tex-fmt decides how a file should look, but it breaks lines where TeX would then see a space, and doesn't
//! know every environment whose spaces are printed. So it only proposes: both texts are walked side by side,
//! and a change of the space between two characters is taken over only where TeX reads the old and the new the
//! same way. No other character ever changes.

use std::collections::HashSet;
use std::fs;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;
use tauri::State;
use tex_fmt::args::{Args, OptionArgs, TabChar};
use tex_fmt::format::format_file;

use crate::project::{Entry, ProjectState, list_dir};

/// Bigger files aren't written by hand.
const MAX_SIZE: u64 = 2 * 1024 * 1024;
const ROUNDS: usize = 4;

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Edit {
    /// In UTF-16 units, with every line break counted as one.
    pub from: usize,
    pub to: usize,
    pub insert: String,
}

/// Environments whose spaces are printed, or whose text isn't LaTeX. A name too many only leaves a part as it is.
static LITERAL_ENV: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)verb|listing|^lst|minted|code|alltt|console|terminal|shell|python|^py|julia|^jl|^sage|^comment|filecontents|obey|lines$|gnuplot|lilypond|asy|^lua|ascii").unwrap()
});
/// Commands after which spaces or line ends mean something else.
const UNSAFE: &[&str] = &[
    "obeylines", "obeyspaces", "obeycr", "catcode", "endlinechar", "dospecials", "verbatim", "alltt", "lstlisting", "Verbatim",
    "MakeShortVerb", "DefineShortVerb", "lstMakeShortInline", "MakeSpecialShortVerb", "scantokens", "ProvidesExplPackage",
];

/// What the project's own files say about spaces.
#[derive(Default, Debug)]
struct Habits {
    environments: HashSet<String>,
    commands: HashSet<String>,
    /// Characters that work like `\verb`, after `\MakeShortVerb`.
    short: HashSet<char>,
}

static DEFINES_LITERAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\\(lstnewenvironment|newminted|DefineVerbatimEnvironment|CustomVerbatimEnvironment|RecustomVerbatimEnvironment|newtcblisting|renewtcblisting|(?:New|Renew|Provide|Declare)TCBListing|includecomment|excludecomment|specialcomment|generalcomment)\s*(?:\[([^\]]*)\]\s*)?\{([^{}]*)\}").unwrap()
});
static DEFINES: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\\(?:(?:re)?newenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment|(?:re|provide)?(?:new)?command|(?:New|Renew|Provide|Declare)DocumentCommand|DeclareRobustCommand|[gex]?def|let)\*?\s*\{?\s*(\\?[A-Za-z@]+)\*?").unwrap()
});
static SHORT_VERB: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\\(?:MakeShortVerb|DefineShortVerb|MakeSpecialShortVerb|lstMakeShortInline)\*?\s*(?:\[[^\]]*\]\s*)?\{?\\(.)").unwrap());

impl Habits {
    fn learn(&mut self, text: &str) {
        for m in DEFINES_LITERAL.captures_iter(text) {
            // \newminted{python}{} makes an environment called pythoncode.
            match (&m[1], m.get(2)) {
                ("newminted", None) => self.environments.insert(format!("{}code", &m[3])),
                ("newminted", Some(name)) => self.environments.insert(name.as_str().into()),
                _ => self.environments.insert(m[3].into()),
            };
        }
        for m in SHORT_VERB.captures_iter(text) {
            self.short.extend(m[1].chars());
        }
        for m in DEFINES.captures_iter(text) {
            let body = body_after(&text[m.get(0).unwrap().end()..]);
            let used = commands(body).any(|c| UNSAFE.contains(&c))
                || body.split("\\begin{").skip(1).any(|b| b.split('}').next().is_some_and(|name| LITERAL_ENV.is_match(name)));
            if used {
                match m[1].strip_prefix('\\') {
                    Some(command) => self.commands.insert(command.into()),
                    None => self.environments.insert(m[1].into()),
                };
            }
        }
    }

    fn is_literal(&self, env: &str) -> bool {
        LITERAL_ENV.is_match(env) || self.environments.contains(env)
    }

    /// What makes formatting too risky, if anything does.
    fn objection(&self, text: &str, zones: &[Zone]) -> Option<String> {
        let mut line = 1;
        let mut chars = text.chars().zip(zones).peekable();
        while let Some((c, zone)) = chars.next() {
            if c == '\n' {
                line += 1;
            }
            if *zone != Zone::Free {
                continue;
            }
            if self.short.contains(&c) {
                return Some(format!("“{c}” prints text as it is in this project (line {line})"));
            }
            if c != '\\' {
                continue;
            }
            let mut name = String::new();
            while let Some((c, _)) = chars.next_if(|(c, _)| c.is_ascii_alphabetic() || *c == '@') {
                name.push(c);
            }
            if name.is_empty() {
                // \% and the like; a line break is counted above.
                chars.next_if(|(c, _)| *c != '\n');
            } else if UNSAFE.contains(&name.as_str()) || self.commands.contains(&name) {
                return Some(format!("\\{name} in line {line} changes what spaces mean"));
            }
        }
        None
    }
}

fn commands(text: &str) -> impl Iterator<Item = &str> {
    text.split('\\').skip(1).map(|t| &t[..t.find(|c: char| !c.is_ascii_alphabetic() && c != '@').unwrap_or(t.len())])
}

/// The groups in braces that follow a name being defined, up to two of them.
fn body_after(text: &str) -> &str {
    let (mut depth, mut groups, mut skip) = (0usize, 0, false);
    for (i, c) in text.char_indices() {
        if skip {
            skip = false;
            continue;
        }
        match c {
            '\\' => skip = true,
            '{' => depth += 1,
            '}' if depth <= 1 => {
                // The one around the name, as in \newcommand{\x}, closes without having been opened here.
                groups += depth;
                depth = 0;
                if groups == 3 {
                    return &text[..=i];
                }
            }
            '}' => depth -= 1,
            '\n' if depth == 0 && groups > 0 && text[i + 1..].trim_start_matches([' ', '\t']).starts_with(['\n', '\\']) => return &text[..i],
            _ => {}
        }
    }
    text
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Zone {
    /// Ordinary LaTeX: any number of spaces, or one line break, is a space.
    Free,
    Comment,
    /// Spaces stay as they are.
    Exact,
}

const fn is_space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n')
}

/// Past the bracket that closes the one at `at`, or nothing if it isn't closed.
fn past_group(text: &[char], at: usize) -> Option<usize> {
    let close = if text[at] == '{' { '}' } else { ']' };
    let mut depth = 0;
    let mut i = at;
    while i < text.len() {
        match text[i] {
            '\\' => i += 1,
            c if c == text[at] => depth += 1,
            c if c == close => {
                depth -= 1;
                if depth == 0 {
                    return Some(i + 1);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn starts_with(text: &[char], at: usize, what: &str) -> bool {
    what.chars().enumerate().all(|(n, c)| text.get(at + n) == Some(&c))
}

fn zones(text: &[char], habits: &Habits) -> Vec<Zone> {
    let mut zones = vec![Zone::Free; text.len()];
    let mut i = 0;
    let line_end = |from: usize| text[from..].iter().position(|c| *c == '\n').map_or(text.len(), |n| from + n);
    let group_at = |mut at: usize, open: char| {
        while text.get(at).is_some_and(|c| is_space(*c)) {
            at += 1;
        }
        (text.get(at) == Some(&open)).then_some(at)
    };
    while i < text.len() {
        if text[i] == '%' {
            let end = line_end(i);
            zones[i..end].fill(Zone::Comment);
            i = end;
            continue;
        }
        if text[i] != '\\' {
            i += 1;
            continue;
        }
        let start = i;
        i += 1;
        while text.get(i).is_some_and(|c| c.is_ascii_alphabetic() || *c == '@') {
            i += 1;
        }
        if i == start + 1 {
            // A command of one sign. "\ " is one too, and its space has to stay.
            i += 1;
            if text.get(start + 1).is_some_and(|c| is_space(*c)) {
                zones[start + 1] = Zone::Exact;
            }
            continue;
        }
        let name: String = text[start + 1..i].iter().collect();
        let end = match name.as_str() {
            "verb" | "Verb" | "lstinline" | "mintinline" | "path" | "url" | "nolinkurl" | "href" | "directlua" | "SaveVerb" | "spverb" => {
                if text.get(i) == Some(&'*') {
                    i += 1;
                }
                while let Some(option) = group_at(i, '[').filter(|_| name != "verb") {
                    i = past_group(text, option).unwrap_or(text.len());
                }
                if name == "mintinline" || name == "SaveVerb" {
                    i = group_at(i, '{').and_then(|g| past_group(text, g)).unwrap_or(i);
                }
                let braces = group_at(i, '{').filter(|_| name != "verb");
                match (braces, text.get(i)) {
                    (Some(g), _) => past_group(text, g).unwrap_or(text.len()),
                    (None, Some(mark)) => {
                        let stop = line_end(i);
                        text[i + 1..stop.max(i + 1)].iter().position(|c| c == mark).map_or(stop, |n| i + 2 + n)
                    }
                    (None, None) => i,
                }
            }
            "begin" => {
                let Some(open) = group_at(i, '{') else { continue };
                let Some(after) = past_group(text, open) else { continue };
                let env: String = text[open + 1..after - 1].iter().collect();
                i = after;
                if !habits.is_literal(&env) {
                    continue;
                }
                let close = format!("\\end{{{env}}}");
                (i..text.len()).find(|at| starts_with(text, *at, &close)).unwrap_or(text.len())
            }
            _ => continue,
        };
        zones[start.max(i)..end].fill(Zone::Exact);
        i = end;
    }
    zones
}

/// Whether TeX reads two stretches of space the same way.
fn is_same(old: &[char], new: &[char], after_comment: bool, at_end: bool) -> bool {
    // TeX adds a line break to a last line that lacks one.
    let unended = |gap: &[char]| at_end && gap.last() != Some(&'\n');
    let breaks = |gap: &[char]| gap.iter().filter(|c| **c == '\n').count() + usize::from(unended(gap));
    let kind = |gap: &[char]| match breaks(gap) {
        0 if gap.is_empty() => 0,
        0 | 1 => 1,
        _ => 2,
    };
    if after_comment {
        // The first line break ends the comment and isn't a space; two make a paragraph.
        return breaks(old).min(2) == breaks(new).min(2);
    }
    kind(old) == kind(new)
}

/// The proposed changes that can't be seen in the PDF. Nothing if the texts differ in more than their spaces.
fn safe_edits(old: &[char], new: &[char], zones: &[Zone]) -> Option<Vec<Edit>> {
    let gap = |text: &[char], from: usize| from + text[from..].iter().take_while(|c| is_space(**c)).count();
    let (mut i, mut j, mut units) = (0, 0, 0);
    let mut edits = vec![];
    loop {
        let (i_end, j_end) = (gap(old, i), gap(new, j));
        let (before, after) = (&old[i..i_end], &new[j..j_end]);
        let size = before.len();
        if before != after {
            let in_comment = i > 0 && zones[i - 1] == Zone::Comment;
            let exact = zones[i..i_end].contains(&Zone::Exact)
                // Between two characters of the same literal text, without a space so far.
                || (i > 0 && i < old.len() && zones[i - 1] == Zone::Exact && zones[i] == Zone::Exact)
                || zones[i..i_end].contains(&Zone::Comment)
                // Inside a comment, or a command such as \\ that must not be split.
                || (before.is_empty() && i > 0 && i < old.len());
            if !exact && is_same(before, after, in_comment, i_end == old.len()) {
                edits.push(Edit { from: units, to: units + size, insert: after.iter().collect() });
            }
        }
        units += size;
        (i, j) = (i_end, j_end);
        match (old.get(i), new.get(j)) {
            (None, None) => return Some(edits),
            (Some(a), Some(b)) if a == b => {
                units += a.len_utf16();
                i += 1;
                j += 1;
            }
            _ => return None,
        }
    }
}

fn apply(text: &str, edits: &[Edit]) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    let mut out = vec![];
    let mut at = 0;
    for e in edits {
        out.extend_from_slice(&units[at..e.from]);
        out.extend(e.insert.encode_utf16());
        at = e.to;
    }
    out.extend_from_slice(&units[at..]);
    String::from_utf16_lossy(&out)
}

/// `indent` is a number of spaces, or nothing for tabs.
fn format(text: &str, indent: Option<u8>, habits: &Habits) -> Result<Vec<Edit>, String> {
    let old: Vec<char> = text.chars().collect();
    let zones = zones(&old, habits);
    if let Some(why) = habits.objection(text, &zones) {
        return Err(format!("This file wasn't formatted, because that could change the PDF: {why}."));
    }
    let mut options = OptionArgs::defaults();
    options.wrap = Some(false);
    options.tabsize = Some(indent.unwrap_or(1));
    options.tabchar = Some(if indent.is_some() { TabChar::Space } else { TabChar::Tab });
    options.verbatims.extend(habits.environments.iter().cloned());
    options.verbatims.push("alltt".into());
    let args = Args::from(options);
    let mut now = text.to_string();
    let mut edits = vec![];
    // What isn't taken over can make it decide otherwise the next time; this nearly always settles at once.
    for _ in 0..ROUNDS {
        let new = catch_unwind(AssertUnwindSafe(|| format_file(&now, Path::new("text.tex"), &args, &mut vec![])))
            .map_err(|_| "This file couldn't be formatted: the formatter failed on it. Nothing was changed.")?;
        edits = safe_edits(&old, &new.chars().collect::<Vec<_>>(), &zones)
            .ok_or("This file wasn't formatted, because more than its spaces would have changed.")?;
        let next = apply(text, &edits);
        if next == now {
            break;
        }
        now = next;
    }
    Ok(edits)
}

fn habits_of(root: &Path) -> Habits {
    fn read(root: &Path, entries: &[Entry], habits: &mut Habits) {
        for e in entries {
            if let Some(children) = &e.children {
                read(root, children, habits);
            } else if [".tex", ".ltx", ".sty", ".cls"].iter().any(|ending| e.name.ends_with(ending)) {
                let path = root.join(&e.path);
                if fs::metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= MAX_SIZE) {
                    habits.learn(&String::from_utf8_lossy(&fs::read(&path).unwrap_or_default()));
                }
            }
        }
    }
    let mut habits = Habits::default();
    read(root, &list_dir(root, ""), &mut habits);
    habits
}

/// `text` is the file as edited, with `\n` between lines.
#[tauri::command(async)]
pub fn format_text(project: State<'_, ProjectState>, text: String, indent: Option<u8>) -> Result<Vec<Edit>, String> {
    let mut habits = habits_of(&project.root()?);
    habits.learn(&text);
    format(&text, indent, &habits)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn try_format(text: &str) -> Result<String, String> {
        let mut habits = Habits::default();
        habits.learn(text);
        Ok(apply(text, &format(text, Some(2), &habits)?))
    }

    fn formatted(text: &str) -> String {
        try_format(text).unwrap()
    }

    /// What TeX makes of ordinary text, by the rules of the TeXbook, chapter 8; written apart from the code above.
    fn tokens(text: &str) -> Vec<String> {
        #[derive(PartialEq)]
        enum At {
            NewLine,
            Middle,
            Skipping,
        }
        let mut out: Vec<String> = vec![];
        for line in text.lines() {
            let line: Vec<char> = line.trim_end_matches([' ', '\t']).chars().chain(['\r']).collect();
            let mut state = At::NewLine;
            let mut i = 0;
            while i < line.len() {
                let c = line[i];
                i += 1;
                match c {
                    '%' => break,
                    '\\' if line[i].is_ascii_alphabetic() => {
                        let start = i;
                        while line[i].is_ascii_alphabetic() {
                            i += 1;
                        }
                        out.push(format!("\\{}", line[start..i].iter().collect::<String>()));
                        state = At::Skipping;
                    }
                    '\\' => {
                        out.push(format!("\\{}", if line[i] == '\r' { ' ' } else { line[i] }));
                        state = if matches!(line[i], ' ' | '\r') { At::Skipping } else { At::Middle };
                        i += 1;
                    }
                    ' ' | '\t' => {
                        if state == At::Middle {
                            out.push(" ".into());
                            state = At::Skipping;
                        }
                    }
                    '\r' => match state {
                        // Any number of \par in a row is one.
                        At::NewLine if out.last().is_none_or(|t| t != "\\par") => out.push("\\par".into()),
                        At::Middle => out.push(" ".into()),
                        _ => {}
                    },
                    _ => {
                        out.push(c.into());
                        state = At::Middle;
                    }
                }
            }
        }
        out
    }

    #[test]
    fn indents_and_tidies() {
        assert_eq!(
            formatted("\\begin{itemize}   \n\\item one\n\\begin{enumerate}\n\\item in\n\\end{enumerate}\n\\end{itemize}\n\n\n\n\nEnd\n"),
            "\\begin{itemize}\n  \\item one\n    \\begin{enumerate}\n      \\item in\n    \\end{enumerate}\n\\end{itemize}\n\nEnd\n"
        );
        let tabs = format("\\begin{center}\nx\n\\end{center}\n", None, &Habits::default()).unwrap();
        assert_eq!(tabs, [Edit { from: 14, to: 15, insert: "\n\t".into() }]);
    }

    #[test]
    fn never_adds_a_space_that_prints() {
        for text in [
            "First\\\\item two\n",
            "Before(\\begin{tabular}{c}x\\end{tabular})after\n",
            "x\\begin{minipage}{1cm}m\\end{minipage}y\n",
            "a\\ \nb\n",
        ] {
            assert_eq!(formatted(text), text);
        }
    }

    #[test]
    fn leaves_literal_text_alone() {
        for (env, before) in [
            ("alltt", ""),
            ("verbatim", ""),
            ("lstlisting", ""),
            ("mine", "\\lstnewenvironment{mine}{}{}\n"),
            ("own", "\\newenvironment{own}{\\begin{alltt}}{\\end{alltt}}\n"),
            ("rows", "\\newenvironment{rows}{\\obeylines}{}\n"),
        ] {
            let text = format!("{before}\\begin{{{env}}}\n    a    b  \n\n\n\n  c\n   \\end{{{env}}}\n");
            // The definition itself uses \obeylines, so there the whole file is refused.
            match try_format(&text) {
                Ok(new) => assert_eq!(new, text),
                Err(e) => assert!(env == "rows" && e.contains("\\obeylines"), "{env}: {e}"),
            }
        }
        let text = "\\verb|a   b  % c|   d \\url{http://x.y/%20a}   e\n";
        assert_eq!(formatted(text), text);
    }

    #[test]
    fn refuses_what_changes_the_meaning_of_spaces() {
        assert!(try_format("a\n{\\obeylines\n  b\n}\n").unwrap_err().contains("\\obeylines in line 2"));
        assert!(try_format("% \\obeylines\na\n").is_ok());
        assert!(try_format("\\\\obeylines\n").is_ok());
        let mut habits = Habits::default();
        habits.learn("\\MakeShortVerb{\\|}\n\\newcommand{\\rows}[1]{{\\obeylines #1}}\n\\newcommand{\\fine}{x}\n");
        assert!(format("see |a   b|\n", Some(2), &habits).is_err());
        assert!(format("\\rows{a}\n", Some(2), &habits).unwrap_err().contains("\\rows"));
        assert!(format("\\fine\n", Some(2), &habits).is_ok());
    }

    #[test]
    fn comments_keep_their_line_ends() {
        let text = "\\begin{center}\nfoo%\nbar % note   here\n\nbaz\n\\end{center}\n";
        let new = formatted(text);
        assert_eq!(new, "\\begin{center}\n  foo%\n  bar % note   here\n\n  baz\n\\end{center}\n");
        assert_eq!(tokens(text), tokens(&new));
    }

    #[test]
    fn places_count_like_the_editor() {
        let text = "\\begin{center}\n𝔸é\nx\n\\end{center}\n";
        assert_eq!(formatted(text), "\\begin{center}\n  𝔸é\n  x\n\\end{center}\n");
    }

    #[test]
    fn tex_reads_random_texts_the_same_afterwards() {
        let parts = [
            "word", " ", "  ", "\n", "\n\n", "\n\n\n\n", "\t", "\\item", "\\item[a]", "\\\\", "\\\\[1em]", "\\ ", "\\%", "% note", "%", "%\n",
            "\\begin{itemize}", "\\end{itemize}", "\\begin{align}", "\\end{align}", "\\begin{tabular}{ll}", "\\end{tabular}", "&", "{", "}", "[", "]",
            "$x$", "$$", "\\[", "\\]", "\\section{A}", "\\emph{b}", "\\foo", "\\begin{document}", "\\end{document}", "é", "\\hline", "~", "\\{", "\\,",
        ];
        let mut seed = 7u64;
        let mut next = |n: usize| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as usize % n
        };
        let mut changed = 0;
        for _ in 0..20_000 {
            let text: String = (0..1 + next(30)).map(|_| parts[next(parts.len())]).collect();
            let Ok(new) = try_format(&text) else { continue };
            assert_eq!(tokens(&text), tokens(&new), "\n{text:?}\n{new:?}");
            changed += usize::from(new != text);
        }
        assert!(changed > 5_000, "{changed}");
    }

    fn copy(from: &Path, to: &Path) {
        fs::create_dir_all(to).unwrap();
        for e in fs::read_dir(from).unwrap().flatten() {
            let target = to.join(e.file_name());
            if e.path().is_dir() {
                copy(&e.path(), &target);
            } else {
                fs::copy(e.path(), target).unwrap();
            }
        }
    }

    fn pdf(root: &Path, main: &str) -> Option<Vec<u8>> {
        let tectonic = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries/tectonic");
        let run = std::process::Command::new(tectonic)
            .args(["-X", "compile", "--untrusted", main])
            .current_dir(root)
            .env("SOURCE_DATE_EPOCH", "0")
            .output()
            .unwrap();
        run.status.success().then(|| fs::read(root.join(main).with_extension("pdf")).unwrap())
    }

    /// Compares PDFs of the samples, and of the projects in the folder that `FORMAT_CORPUS` names, if it is set.
    #[test]
    #[ignore = "needs a network connection, or packages in the cache"]
    fn pdfs_stay_the_same() {
        let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../samples");
        let more = std::env::var_os("FORMAT_CORPUS").map(std::path::PathBuf::from);
        let mut wrong = vec![];
        for folder in [Some(samples), more].into_iter().flatten().flat_map(|d| fs::read_dir(d).unwrap().flatten()) {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path().canonicalize().unwrap();
            copy(&folder.path(), &root);
            let Some(main) = crate::project::main_file(&root) else { continue };
            let Some(before) = pdf(&root, &main) else {
                println!("{:?} doesn't compile", folder.file_name());
                continue;
            };
            let habits = habits_of(&root);
            let (mut count, mut refused) = (0, vec![]);
            fn files(entries: Vec<Entry>) -> Vec<String> {
                entries.into_iter().flat_map(|e| e.children.map_or(vec![e.path], files)).collect()
            }
            for file in files(list_dir(&root, "")).into_iter().filter(|f| f.ends_with(".tex")) {
                let Ok(text) = fs::read_to_string(root.join(&file)) else { continue };
                let text = text.replace("\r\n", "\n");
                match format(&text, Some(2), &habits) {
                    Ok(edits) => {
                        count += edits.len();
                        let new = apply(&text, &edits);
                        let again = format(&new, Some(2), &habits).unwrap();
                        if !again.is_empty() {
                            println!("{file}: a second time changes {} more", again.len());
                        }
                        fs::write(root.join(&file), new).unwrap();
                    }
                    Err(e) => refused.push(format!("{file}: {e}")),
                }
            }
            let same = pdf(&root, &main).is_some_and(|after| after == before);
            println!("{:?}: {count} edits, same PDF: {same}, refused: {refused:?}", folder.file_name());
            if !same {
                wrong.push(folder.file_name());
            }
        }
        assert!(wrong.is_empty(), "{wrong:?}");
    }
}
