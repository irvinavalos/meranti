//! Jumping between source lines and places in the PDF.
//!
//! Both engines write `main.synctex.gz` next to the PDF. It lists, page by
//! page, nested boxes and the source line of the things inside them:
//!
//! ```text
//! Input:9:/project/chapters/one.tex
//! {3                                           page 3
//! (1,7:8799519,20464927:22609920,491520,163839 box: file,line:x,baseline:width,height,depth
//! g9,2:9767486,20464927                        glue from file 9, line 2
//! )
//! ```
//!
//! A line of text carries the source line where its paragraph *ended*, so the
//! small items inside it say more about where the text came from.

use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;

use crate::project::{self, BUILD_DIR, ProjectState};

/// A line of text on a page, in PDF points from the page's top left corner.
#[derive(Serialize, Debug, Clone, PartialEq, Default)]
pub struct PdfSpot {
    /// Counted from 1.
    pub page: u32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct SourceSpot {
    pub file: String,
    pub line: u32,
}

struct Mark {
    file: u32,
    line: u32,
    x: f64,
}

struct TextLine {
    at: PdfSpot,
    marks: Vec<Mark>,
}

impl TextLine {
    /// The file most of this line comes from. Leftover space at the end of a
    /// paragraph is often credited to the file that includes this one.
    fn main_file(&self, known: impl Fn(u32) -> bool) -> Option<u32> {
        let mut counts: Vec<(u32, usize)> = vec![];
        for m in self.marks.iter().filter(|m| known(m.file)) {
            match counts.iter_mut().find(|c| c.0 == m.file) {
                Some(c) => c.1 += 1,
                None => counts.push((m.file, 1)),
            }
        }
        // `rev` so the first file wins a tie.
        counts.into_iter().rev().max_by_key(|c| c.1).map(|c| c.0)
    }

    fn distance(&self, x: f64, y: f64) -> f64 {
        let dx = (self.at.x - x).max(x - self.at.x - self.at.width).max(0.0);
        let dy = (self.at.y - y).max(y - self.at.y - self.at.height).max(0.0);
        dx.hypot(dy)
    }
}

#[derive(Default)]
pub struct Synctex {
    /// Paths as the engine wrote them, by number.
    inputs: HashMap<u32, String>,
    lines: Vec<TextLine>,
}

enum Open {
    Vertical,
    /// Inside text line `line`, which had `before` marks when this box opened.
    Horizontal { line: usize, before: usize, own: Mark },
}

struct Record {
    file: u32,
    line: u32,
    x: f64,
    y: f64,
    size: [f64; 3],
}

/// `file,line[,column]:x,y[:width[,height,depth]]`; `=` repeats the last y.
fn record(text: &str, last_y: &mut f64) -> Option<Record> {
    let mut parts = text.split(':');
    let mut link = parts.next()?.split(',');
    let (file, line) = (link.next()?.parse().ok()?, link.next()?.parse().ok()?);
    let (x, y) = parts.next()?.split_once(',')?;
    if y != "=" {
        *last_y = y.parse().ok()?;
    }
    let mut size = [0.0; 3];
    for (slot, v) in size.iter_mut().zip(parts.next().unwrap_or("").split(',')) {
        *slot = v.parse().unwrap_or(0.0);
    }
    Some(Record { file, line, x: x.parse().ok()?, y: *last_y, size })
}

impl Synctex {
    pub fn parse(text: &str) -> Self {
        let mut out = Self::default();
        let mut open: Vec<Open> = vec![];
        let (mut page, mut last_y) = (0, 0.0);
        let (mut unit, mut magnification) = (1.0, 1000.0);
        for l in text.lines() {
            let Some(kind) = l.chars().next() else { continue };
            if !kind.is_ascii() {
                continue;
            }
            let rest = &l[1..];
            // Scaled points (65536 to a TeX point) to PDF points (72 to an inch).
            let scale = unit * magnification / 1000.0 / 65536.0 * 72.0 / 72.27;
            match kind {
                'I' => {
                    if let Some((n, path)) = l.strip_prefix("Input:").and_then(|r| r.split_once(':')) {
                        if let (Ok(n), false) = (n.parse(), path.is_empty()) {
                            out.inputs.insert(n, path.to_string());
                        }
                    }
                }
                'U' => unit = l.strip_prefix("Unit:").and_then(|v| v.parse().ok()).unwrap_or(unit),
                'M' => {
                    magnification = l.strip_prefix("Magnification:").and_then(|v| v.parse().ok()).unwrap_or(magnification)
                }
                '{' => {
                    page = rest.parse().unwrap_or(0);
                    open.clear();
                }
                // Outside a page there are only reusable forms, whose place is unknown.
                '}' => page = 0,
                _ if page == 0 => {}
                '[' => open.push(Open::Vertical),
                ']' => {
                    open.pop();
                }
                '(' => {
                    let Some(r) = record(rest, &mut last_y) else {
                        open.push(Open::Vertical);
                        continue;
                    };
                    let line = match open.last() {
                        Some(Open::Horizontal { line, .. }) => *line,
                        _ => {
                            let [width, height, depth] = r.size;
                            out.lines.push(TextLine {
                                at: PdfSpot {
                                    page,
                                    x: r.x * scale,
                                    y: (r.y - height) * scale,
                                    width: width * scale,
                                    height: (height + depth) * scale,
                                },
                                marks: vec![],
                            });
                            out.lines.len() - 1
                        }
                    };
                    open.push(Open::Horizontal {
                        line,
                        before: out.lines[line].marks.len(),
                        own: Mark { file: r.file, line: r.line, x: r.x * scale },
                    });
                }
                ')' => {
                    if let Some(Open::Horizontal { line, before, own }) = open.pop() {
                        let marks = &mut out.lines[line].marks;
                        if marks.len() == before {
                            marks.push(own);
                        }
                    }
                }
                'h' | 'v' | 'k' | 'g' | 'x' | 'r' | '$' => {
                    if let (Some(Open::Horizontal { line, .. }), Some(r)) = (open.last(), record(rest, &mut last_y)) {
                        out.lines[*line].marks.push(Mark { file: r.file, line: r.line, x: r.x * scale });
                    }
                }
                _ => {}
            }
        }
        out.lines.retain(|l| l.at.width > 0.0 && l.at.height > 0.0);
        out
    }

    /// Where a source line ended up, or the nearest line that printed anything.
    fn find_line(&self, files: &[u32], line: u32) -> Option<&PdfSpot> {
        let mut best: Option<((u32, bool), &PdfSpot)> = None;
        for l in &self.lines {
            let foreign = !l.main_file(|_| true).is_some_and(|f| files.contains(&f));
            for m in l.marks.iter().filter(|m| files.contains(&m.file)) {
                let rank = (m.line.abs_diff(line), foreign);
                if best.as_ref().is_none_or(|b| rank < b.0) {
                    best = Some((rank, &l.at));
                }
            }
        }
        best.map(|b| b.1)
    }

    /// File number and line of the text nearest to a point on a page.
    fn find_source(&self, page: u32, x: f64, y: f64, known: impl Fn(u32) -> bool) -> Option<(u32, u32)> {
        let (line, file) = self
            .lines
            .iter()
            .filter(|l| l.at.page == page)
            .filter_map(|l| Some((l, l.main_file(&known)?)))
            .min_by(|(a, _), (b, _)| {
                // Boxes can nest (tables, columns): the smallest is the most exact.
                let key = |l: &TextLine| (l.distance(x, y), l.at.width * l.at.height);
                key(a).partial_cmp(&key(b)).unwrap_or(std::cmp::Ordering::Equal)
            })?;
        line.marks
            .iter()
            .filter(|m| m.file == file)
            .min_by(|a, b| (a.x - x).abs().total_cmp(&(b.x - x).abs()))
            .map(|m| (m.file, m.line))
    }
}

/// The project's own files among the inputs, by number.
fn project_files(root: &Path, synctex: &Synctex) -> HashMap<u32, PathBuf> {
    let files = synctex.inputs.iter().filter_map(|(n, path)| {
        let rel = Path::new(path).canonicalize().ok()?.strip_prefix(root).ok()?.to_path_buf();
        (!rel.starts_with(BUILD_DIR)).then_some((*n, rel))
    });
    files.collect()
}

fn load(root: &Path, pdf: &str) -> Result<Synctex, String> {
    let path = project::resolve(root, pdf)?.with_extension("synctex.gz");
    let file = File::open(&path)
        .map_err(|_| "This PDF has no links to its source. Compile the project to create them.".to_string())?;
    let mut bytes = vec![];
    flate2::read::GzDecoder::new(file)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Couldn't read the PDF's links to its source: {e}"))?;
    Ok(Synctex::parse(&String::from_utf8_lossy(&bytes)))
}

fn to_pdf(root: &Path, pdf: &str, file: &str, line: u32) -> Result<Option<PdfSpot>, String> {
    let synctex = load(root, pdf)?;
    let wanted = project::resolve(root, file)?.canonicalize().map_err(|e| format!("{file}: {e}"))?;
    let files: Vec<u32> = project_files(root, &synctex)
        .into_iter()
        .filter(|(_, rel)| root.join(rel) == wanted)
        .map(|(n, _)| n)
        .collect();
    Ok(synctex.find_line(&files, line).cloned())
}

fn to_source(root: &Path, pdf: &str, page: u32, x: f64, y: f64) -> Result<Option<SourceSpot>, String> {
    let synctex = load(root, pdf)?;
    let files = project_files(root, &synctex);
    let found = synctex.find_source(page, x, y, |n| files.contains_key(&n));
    Ok(found.map(|(n, line)| SourceSpot { file: files[&n].to_string_lossy().replace('\\', "/"), line }))
}

#[tauri::command(async)]
pub fn source_to_pdf(
    project: State<'_, ProjectState>,
    pdf: String,
    file: String,
    line: u32,
) -> Result<Option<PdfSpot>, String> {
    to_pdf(&project.root()?, &pdf, &file, line)
}

#[tauri::command(async)]
pub fn pdf_to_source(
    project: State<'_, ProjectState>,
    pdf: String,
    page: u32,
    x: f64,
    y: f64,
) -> Result<Option<SourceSpot>, String> {
    to_source(&project.root()?, &pdf, page, x, y)
}

#[cfg(test)]
mod tests {
    use super::*;

    // One page: a line from file 2 whose paragraph ends in file 1, a line from
    // file 1, and a table cell nested in a wider box.
    const SAMPLE: &str = "SyncTeX Version:1
Input:1:/p/main.tex
Input:2:/p/one.tex
Input:3:
Unit:1
Magnification:1000
Content:
<9
(1,1:0,0:65781,65781,0
g1,1:0,0
)
>
{1
[1,7:0,0:65781760,65781760,0
(1,7:6578176,6578176:32890880,657817,0
g2,2:6578176,6578176
g2,3:19734528,=
k1,7:39469056,6578176:100
)
(1,9:6578176,13156352:32890880,657817,0
(1,9:6578176,13156352:100,100,0
)
[1,12:6578176,13156352:3289088,328908,0
(1,11:6578176,13156352:3289088,328908,0
g1,11:6578176,13156352
)
]
)
]
}1
";

    #[test]
    fn finds_the_source_of_a_point() {
        let s = Synctex::parse(SAMPLE);
        let at = |x, y| s.find_source(1, x, y, |n| n == 1 || n == 2);
        assert_eq!(at(100.0, 98.0), Some((2, 2)));
        assert_eq!(at(320.0, 98.0), Some((2, 3)));
        // The blank end of the line belongs to file 1, but the text to file 2.
        assert_eq!(at(599.0, 98.0), Some((2, 3)));
        // The nested cell, then the box around it, then the nearest line below.
        assert_eq!(at(110.0, 199.0), Some((1, 11)));
        assert_eq!(at(400.0, 199.0), Some((1, 9)));
        assert_eq!(at(400.0, 900.0), Some((1, 9)));
        assert_eq!(s.find_source(2, 0.0, 0.0, |_| true), None);
    }

    #[test]
    fn finds_the_place_of_a_line() {
        let s = Synctex::parse(SAMPLE);
        let spot = s.find_line(&[2], 3).unwrap();
        assert_eq!((spot.page, spot.x.round(), spot.y.round(), spot.width.round()), (1, 100.0, 90.0, 500.0));
        // Lines that print nothing go to the nearest one that does.
        assert_eq!(s.find_line(&[1], 200), s.find_line(&[1], 11));
        assert_eq!(s.find_line(&[7], 1), None);
    }

    #[test]
    fn survives_damaged_input() {
        for bad in ["", "{", "{1\n(\ng1\n)\n)\n]\n}1", "{1\n(1,2:3\né\n", "Input:x:y\nUnit:?"] {
            assert!(Synctex::parse(bad).find_line(&[1], 1).is_none());
        }
    }

    #[test]
    #[ignore]
    fn both_engines_round_trip() {
        for engine in ["tectonic", "texlive"] {
            let (_dir, root) = crate::compile::compiled_sample("thesis", engine);
            let pdf = format!("{BUILD_DIR}/{engine}/main.pdf");
            for (file, line, page) in [("chapters/one.tex", 2, 3), ("chapters/two.tex", 2, 4), ("main.tex", 5, 1)] {
                let spot = to_pdf(&root, &pdf, file, line).unwrap().unwrap();
                assert_eq!(spot.page, page, "{engine} {file}");
                let (x, y) = (spot.x + spot.width / 3.0, spot.y + spot.height / 2.0);
                let back = to_source(&root, &pdf, page, x, y).unwrap().unwrap();
                assert_eq!(back, SourceSpot { file: file.into(), line }, "{engine}");
            }
        }
    }
}
