//! Adding a picture the user pasted or dropped.

use std::fs;
use std::io::Write;
use std::path::Path;

use tauri::State;
use tauri::ipc::{InvokeBody, Request};

use crate::project::{self, ProjectState};

/// Used if it exists already, in this order; else the first is made.
const FOLDERS: [&str; 7] = ["figures", "images", "img", "figs", "fig", "graphics", "pictures"];

/// What LaTeX can put in a document, by how it begins.
fn ending(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [0xff, 0xd8, 0xff, ..] => Some("jpg"),
        [b'%', b'P', b'D', b'F', b'-', ..] => Some("pdf"),
        _ => None,
    }
}

/// A file name that is no trouble in LaTeX, without its ending.
fn tame(name: &str) -> String {
    let stem = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let stem = stem.rsplit_once('.').map_or(stem, |(s, _)| s);
    let mut out = String::new();
    for c in stem.chars().take(60) {
        if c.is_ascii_alphanumeric() || c == '_' {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    let out = out.trim_end_matches('-');
    if out.is_empty() { "figure".into() } else { out.into() }
}

/// Never replaces a file. `beside` is the folder of the main file, which paths in LaTeX start from.
fn add(root: &Path, beside: &str, name: &str, bytes: &[u8]) -> Result<String, String> {
    let ending = ending(bytes).ok_or("LaTeX can only use PNG, JPEG and PDF pictures.")?;
    let inside = |rel: &str| if beside.is_empty() { rel.to_string() } else { format!("{beside}/{rel}") };
    let is_folder = |f: &&&str| project::resolve(root, &inside(f)).is_ok_and(|p| p.is_dir());
    let folder = inside(FOLDERS.iter().find(is_folder).unwrap_or(&FOLDERS[0]));
    fs::create_dir_all(project::resolve(root, &folder)?).map_err(|e| format!("{folder}: {e}"))?;
    let name = tame(name);
    for n in 1.. {
        let path = if n == 1 { format!("{folder}/{name}.{ending}") } else { format!("{folder}/{name}-{n}.{ending}") };
        let full = project::resolve(root, &path)?;
        match fs::OpenOptions::new().write(true).create_new(true).open(&full) {
            Ok(mut file) => {
                if let Err(e) = file.write_all(bytes) {
                    drop(file);
                    let _ = fs::remove_file(&full); // Ours, and only half there.
                    return Err(format!("{path}: {e}"));
                }
                return Ok(path);
            }
            // The same picture again needs no copy.
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                let same = fs::metadata(&full).is_ok_and(|m| m.is_file() && m.len() == bytes.len() as u64);
                if same && fs::read(&full).is_ok_and(|b| b == bytes) {
                    return Ok(path);
                }
            }
            Err(e) => return Err(format!("{path}: {e}")),
        }
    }
    unreachable!()
}

/// The body is the picture; its name and the main file's folder are in the headers, as in a URL. Returns its path.
#[tauri::command(async)]
pub fn add_image(state: State<'_, ProjectState>, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("No picture was sent.".into()) };
    let header = |name: &str| {
        let value = request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or_default();
        percent_decode(value)
    };
    add(&state.root()?, &header("beside"), &header("name"), bytes)
}

fn percent_decode(text: &str) -> String {
    let mut out = vec![];
    let mut rest = text.as_bytes();
    while let [first, after @ ..] = rest {
        let hex = |b: &u8| (*b as char).to_digit(16);
        rest = after;
        if let (b'%', [a, b, tail @ ..]) = (first, after)
            && let (Some(a), Some(b)) = (hex(a), hex(b))
        {
            out.push((a * 16 + b) as u8);
            rest = tail;
        } else {
            out.push(*first);
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG one";

    #[test]
    fn adds_pictures_without_replacing_any() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        assert_eq!(add(&root, "", "My plot (1).PNG", PNG).unwrap(), "figures/My-plot-1.png");
        assert_eq!(add(&root, "", "My plot (1).png", PNG).unwrap(), "figures/My-plot-1.png");
        assert_eq!(add(&root, "", "My plot (1).png", b"\x89PNG two").unwrap(), "figures/My-plot-1-2.png");
        assert_eq!(fs::read(root.join("figures/My-plot-1.png")).unwrap(), PNG);
        fs::create_dir_all(root.join("paper/img")).unwrap();
        assert_eq!(add(&root, "paper", "../../é.jpg", b"\xff\xd8\xff").unwrap(), "paper/img/figure.jpg");
        assert!(add(&root, "", "x.png", b"<svg/>").is_err());
        assert!(add(&root, "../x", "x.png", PNG).is_err());
    }

    #[test]
    fn reads_names_from_headers() {
        assert_eq!(percent_decode("a%20%C3%A9%zz%4"), "a é%zz%4");
    }
}
