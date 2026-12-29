//! Turn engine output into diagnostics with a file and line.

use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Error,
    Warning,
    /// Layout remarks such as overfull boxes.
    Info,
}

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Diagnostic {
    pub severity: Severity,
    /// As the engine printed it; relative to the main file's folder.
    pub file: Option<String>,
    pub line: Option<u32>,
    pub message: String,
}

macro_rules! re {
    ($name:ident, $pattern:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pattern).unwrap());
    };
}
re!(FILE_LINE, r"^(\S[^:]*):(\d+): (.+)$");
re!(TECTONIC, r"^(error|warning): (?:(\S[^:]*):(\d+): )?(.*)$");
re!(WARNING, r"^(?:LaTeX|Package|Class)(?: (\S+))? (?:Font )?Warning: (.*)$");
re!(INPUT_LINE, r" on input line (\d+)");
re!(BOX, r"^(?:Over|Under)full \\[hv]box .*?(?: at lines? (\d+)(?:--\d+)?)?$");
re!(CONTEXT_LINE, r"^l\.(\d+) ");
re!(LAST_COMMAND, r"\\(?:[A-Za-z@]+|[^A-Za-z@\s])\s*$");

const UNDEFINED: &str = "Undefined control sequence";

/// The message with the command it is about, which TeX has at the end of the
/// first line it shows after it.
fn named(message: &str, next: Option<&&str>) -> String {
    let command = next.filter(|_| message.starts_with(UNDEFINED)).and_then(|l| LAST_COMMAND.find(l));
    command.map_or_else(|| message.to_string(), |c| format!("{UNDEFINED} {}", c.as_str().trim()))
}

/// The undefined commands in a log, in order, with their lines.
fn undefined(log: &str) -> Vec<(u32, String)> {
    let lines: Vec<&str> = log.lines().collect();
    let context = |at: usize| lines[at..].iter().take(12).find_map(|l| CONTEXT_LINE.captures(l)).and_then(|c| c[1].parse().ok());
    let found = lines.iter().enumerate().filter(|(_, l)| l.strip_prefix("! ").is_some_and(|m| m.starts_with(UNDEFINED)));
    found.filter_map(|(i, _)| Some((context(i + 1)?, named(UNDEFINED, lines.get(i + 1))))).collect()
}

fn push(out: &mut Vec<Diagnostic>, d: Diagnostic) {
    if !out.contains(&d) {
        out.push(d);
    }
}

/// Follow TeX's `(file ... )` nesting to know which file is being read.
fn track_files(line: &str, stack: &mut Vec<Option<String>>) {
    let mut rest = line;
    while let Some(at) = rest.find(['(', ')']) {
        if rest.as_bytes()[at] == b')' {
            stack.pop();
            rest = &rest[at + 1..];
            continue;
        }
        rest = &rest[at + 1..];
        let end = rest.find(['(', ')', ' ', '{', '[', '<']).unwrap_or(rest.len());
        let name = &rest[..end];
        // Ordinary parentheses are pushed as `None` so nesting stays balanced.
        let is_file = name.contains('/') || Path::new(name).extension().is_some_and(|e| e.len() <= 4);
        stack.push(is_file.then(|| name.trim_start_matches("./").to_string()));
        rest = &rest[end..];
    }
}

/// Parse a TeX `.log`. Errors are skipped when the engine reports them
/// separately (Tectonic does, on stderr, with better positions).
pub fn parse_tex_log(log: &str, include_errors: bool) -> Vec<Diagnostic> {
    let mut out = vec![];
    let mut stack: Vec<Option<String>> = vec![];
    let lines: Vec<&str> = log.lines().collect();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        i += 1;
        let current = stack.iter().rev().flatten().next().cloned();

        if let Some(c) = WARNING.captures(line) {
            // Messages wrap: LaTeX's until a blank line, a package's onto
            // lines prefixed with its name in parentheses.
            let mut message = c[2].to_string();
            let prefix = c.get(1).map(|m| format!("({})", m.as_str()));
            while let Some(next) = lines.get(i).filter(|l| !l.trim().is_empty()) {
                let part = match &prefix {
                    Some(p) => match next.strip_prefix(p.as_str()) {
                        Some(part) => part,
                        None => break,
                    },
                    None if message.ends_with('.') => break,
                    None => next,
                };
                message.push(' ');
                message.push_str(part.trim());
                i += 1;
            }
            let line_no = INPUT_LINE.captures(&message).and_then(|c| c[1].parse().ok());
            let message = INPUT_LINE.replace(&message, "").into_owned();
            if is_chatter(&message) {
                continue;
            }
            push(
                &mut out,
                Diagnostic { severity: Severity::Warning, file: current, line: line_no, message },
            );
            continue;
        }
        if include_errors {
            if let Some(c) = BOX.captures(line) {
                push(
                    &mut out,
                    Diagnostic {
                        severity: Severity::Info,
                        file: current,
                        line: c.get(1).and_then(|m| m.as_str().parse().ok()),
                        message: line.to_string(),
                    },
                );
                continue;
            }
            if let Some(c) = FILE_LINE.captures(line) {
                if !c[3].contains("==> Fatal error occurred") {
                    push(
                        &mut out,
                        Diagnostic {
                            severity: Severity::Error,
                            file: Some(c[1].trim_start_matches("./").to_string()),
                            line: c[2].parse().ok(),
                            message: named(&c[3], lines.get(i)),
                        },
                    );
                }
                continue;
            }
            if let Some(message) = line.strip_prefix("! ") {
                if !message.contains("==> Fatal error occurred") {
                    let line_no = lines[i..]
                        .iter()
                        .take(12)
                        .find_map(|l| CONTEXT_LINE.captures(l))
                        .and_then(|c| c[1].parse().ok());
                    push(
                        &mut out,
                        Diagnostic {
                            severity: Severity::Error,
                            file: current,
                            line: line_no,
                            message: named(message, lines.get(i)),
                        },
                    );
                }
                continue;
            }
        }
        track_files(line, &mut stack);
    }
    out
}

/// Remarks nobody can act on, given for every size of every font.
fn is_chatter(message: &str) -> bool {
    message.starts_with("Requested font ")
        || message.starts_with(" -> ")
        // Underleaf keeps it off, so that compiling never runs a program.
        || message.starts_with("Shell escape feature is not enabled")
}

/// Parse Tectonic's stderr. Only the last TeX pass counts, since earlier
/// passes repeat the same errors. The log, which is of that pass, has the
/// names of undefined commands.
pub fn parse_tectonic(stderr: &str, log: &str) -> Vec<Diagnostic> {
    let mut out = vec![];
    let names = undefined(log);
    let mut next = 0;
    let mut lines = stderr.lines().peekable();
    while let Some(line) = lines.next() {
        if line.starts_with("note: Rerunning TeX") {
            out.clear();
            next = 0;
        }
        let Some(c) = TECTONIC.captures(line) else { continue };
        let mut message = c[4].trim_start_matches("! ").to_string();
        if message.trim().is_empty() {
            // The text is on the next line.
            message = lines.next_if(|l| !l.starts_with("note: ")).unwrap_or("").trim().to_string();
        } else if message.ends_with("engine had an unrecoverable error") {
            // Tectonic's own words say nothing; the reason follows.
            if let Some(cause) = lines.next_if(|l| l.starts_with("caused by: ")) {
                message = cause["caused by: ".len()..].to_string();
            }
        }
        if message.is_empty()
            || message.starts_with("errors were issued by the TeX engine")
            // The warnings themselves are in the list.
            || message.starts_with("warnings were issued by the TeX engine")
            || message.starts_with("something bad happened inside")
            || (&c[1] == "warning" && is_chatter(&message))
        {
            continue;
        }
        let line: Option<u32> = c.get(3).and_then(|m| m.as_str().parse().ok());
        if message == UNDEFINED
            // Around again, as the passes can follow each other without a note between them.
            && let Some(at) = (next..names.len()).chain(0..next).find(|&i| Some(names[i].0) == line)
        {
            next = at + 1;
            message = names[at].1.clone();
        }
        let severity = match &c[1] {
            "error" => Severity::Error,
            _ if message.starts_with("Overfull") || message.starts_with("Underfull") => Severity::Info,
            _ => Severity::Warning,
        };
        push(
            &mut out,
            Diagnostic {
                severity,
                file: c.get(2).map(|m| m.as_str().trim_start_matches("./").to_string()),
                line,
                message,
            },
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn latexmk_log() {
        let d = parse_tex_log(include_str!("testdata/latexmk.log"), true);
        let errors: Vec<_> = d
            .iter()
            .filter(|d| d.severity == Severity::Error)
            .map(|d| (d.file.as_deref().unwrap(), d.line.unwrap()))
            .collect();
        assert_eq!(errors, [("main.tex", 4), ("parts/broken.tex", 4)]);
        let w = d.iter().find(|d| d.message.contains("sec:missing")).unwrap();
        assert_eq!((w.file.as_deref(), w.line), (Some("main.tex"), Some(5)));
    }

    #[test]
    fn tectonic_output_reports_each_error_once() {
        let d = parse_tectonic(include_str!("testdata/tectonic.stderr"), "");
        assert_eq!(d.len(), 2, "{d:?}");
        assert_eq!((d[0].file.as_deref(), d[0].line), (Some("main.tex"), Some(4)));
        assert_eq!(d[0].message, "Undefined control sequence");
    }

    #[test]
    fn undefined_commands_have_their_names() {
        // All passes at once, as they come when the notes go elsewhere.
        let passes = include_str!("testdata/mistakes.stderr").repeat(2);
        let d = parse_tectonic(&passes, include_str!("testdata/mistakes.log"));
        assert!(!d.iter().any(|d| d.message == UNDEFINED), "{d:?}");
        let found: Vec<_> = d.iter().filter_map(|d| Some((d.file.as_deref()?, d.line?, d.message.strip_prefix("Undefined control sequence ")?))).collect();
        // One inside of a macro, two on a line, and one in another file.
        assert_eq!(found, [("main.tex", 5, r"\nosuch"), ("main.tex", 5, r"\nope"), ("parts/one", 2, r"\foo")]);
        let d = parse_tex_log(include_str!("testdata/latexmk.log"), true);
        assert!(d.iter().any(|d| d.message.starts_with(r"Undefined control sequence \")), "{d:?}");
    }

    #[test]
    fn tectonic_fatal_error_gives_its_cause() {
        let d = parse_tectonic(
            "error: something bad happened inside xdvipdfmx; its output follows:\n\n===\nerror: the xdvipdfmx engine had an unrecoverable error\ncaused by: pdf: image inclusion failed for \"a.eps\" (page=1).\n",
            "",
        );
        assert_eq!(d.len(), 1, "{d:?}");
        assert_eq!(d[0].message, "pdf: image inclusion failed for \"a.eps\" (page=1).");
    }

    #[test]
    fn tectonic_warnings_without_the_chatter() {
        let d = parse_tectonic(
            "warning: main.tex:3: Requested font \"cmr6\" at 5.0pt\nwarning: main.tex:3:  -> cmr6\nwarning: a.sty:11: \nInvalid UTF-8 byte or sequence at line 11 replaced by U+FFFD.\nwarning: a.sty:12: \nnote: Writing `x`\n",
            "",
        );
        assert_eq!(d.len(), 1, "{d:?}");
        assert_eq!((d[0].file.as_deref(), d[0].line), (Some("a.sty"), Some(11)));
        assert!(d[0].message.starts_with("Invalid UTF-8"));
    }

    #[test]
    fn a_line_that_is_too_wide_is_no_warning() {
        let d = parse_tectonic(
            "warning: main.tex:3: Overfull \\hbox (40.0pt too wide) detected at line 3\nwarning: warnings were issued by the TeX engine; use --print and/or --keep-logs for details.\n",
            "",
        );
        assert!(matches!(d.as_slice(), [Diagnostic { severity: Severity::Info, .. }]), "{d:?}");
    }

    #[test]
    fn shell_escape_being_off_is_no_news() {
        let log = "(./main.tex\nPackage shellesc Warning: Shell escape feature is not enabled.\n\nPackage a Warning: Other.\n\n)";
        let d = parse_tex_log(log, true);
        assert_eq!(d.iter().map(|d| d.message.as_str()).collect::<Vec<_>>(), ["Other."]);
    }

    #[test]
    fn wrapped_package_warning() {
        let log = "(./main.tex\nPackage hyperref Warning: Token not allowed\n(hyperref)                removing `math shift' on input line 12.\n\n)";
        let d = parse_tex_log(log, true);
        assert_eq!(d[0].message, "Token not allowed removing `math shift'.");
        assert_eq!((d[0].file.as_deref(), d[0].line), (Some("main.tex"), Some(12)));
    }
}
