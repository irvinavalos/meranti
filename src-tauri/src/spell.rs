//! Checking spelling with Hunspell dictionaries: the bundled ones, the system's and the user's own.
//!
//! The UI decides which words of a file are prose; this only judges words.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use spellbook::Dictionary;
use tauri::{AppHandle, Manager, State};

use crate::project::{self, ProjectState};

/// The project's words, one per line, beside `meranti.toml`.
const PROJECT_WORDS: &str = "meranti-words.txt";
const OLD_PROJECT_WORDS: &str = "underleaf-words.txt";
const SYSTEM: &[&str] = &["/usr/share/hunspell", "/usr/share/myspell", "/usr/share/myspell/dicts"];
/// Longer ones are no words, and would take long to look up.
const LONGEST: usize = 60;
const SUGGESTIONS: usize = 6;
/// Words of mathematics that English dictionaries lack, with American spelling. One per line.
const MATHS: &str = include_str!("maths-words.txt");

#[derive(Default)]
pub struct SpellState {
    /// The dictionary in use, and its language.
    loaded: Mutex<Option<(String, Arc<Dictionary>)>>,
    /// One change to a word list at a time.
    lists: Mutex<()>,
}

#[derive(Serialize, Debug, PartialEq, Default)]
pub struct Words {
    personal: Vec<String>,
    project: Vec<String>,
}

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// Later folders win over earlier ones.
fn folders(app: &AppHandle) -> Result<Vec<PathBuf>, String> {
    let bundled = app.path().resource_dir().map_err(|e| e.to_string())?.join("binaries/dictionaries");
    let mut all: Vec<PathBuf> = SYSTEM.iter().map(PathBuf::from).collect();
    all.push(bundled);
    all.push(config_dir(app)?.join("dictionaries"));
    Ok(all)
}

/// Languages with both files, like `en-US`, and where the files are, less their ending.
fn find(folders: &[PathBuf]) -> BTreeMap<String, PathBuf> {
    let mut found = BTreeMap::new();
    for entry in folders.iter().flat_map(fs::read_dir).flatten().flatten() {
        let path = entry.path();
        let Some(name) = path.file_stem().and_then(|s| s.to_str()) else { continue };
        // Hyphenation patterns and the like share the folder.
        if path.extension().is_some_and(|e| e == "dic") && path.with_extension("aff").is_file() && !name.starts_with("hyph") {
            found.insert(name.replace('_', "-"), path.with_extension(""));
        }
    }
    found
}

/// Old dictionaries are often in Latin-1, whose bytes are the first 256 characters.
fn decode(bytes: Vec<u8>, latin1: bool) -> Result<String, String> {
    if latin1 {
        return Ok(bytes.into_iter().map(char::from).collect());
    }
    String::from_utf8(bytes).map_err(|_| "its encoding isn't supported".to_string())
}

fn load(base: &Path) -> Result<Dictionary, String> {
    let read = |ending: &str| {
        let path = base.with_file_name(format!("{}.{ending}", base.file_name().unwrap_or_default().to_string_lossy()));
        fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))
    };
    let aff = read("aff")?;
    let latin1 = String::from_utf8_lossy(&aff).lines().any(|l| {
        l.strip_prefix("SET").is_some_and(|set| matches!(set.trim().to_uppercase().as_str(), "ISO8859-1" | "ISO-8859-1"))
    });
    Dictionary::new(&decode(aff, latin1)?, &decode(read("dic")?, latin1)?).map_err(|e| e.to_string())
}

fn dictionary(app: &AppHandle, state: &SpellState, language: &str) -> Result<Arc<Dictionary>, String> {
    let mut loaded = state.loaded.lock().map_err(|e| e.to_string())?;
    if let Some((name, known)) = &*loaded {
        if name == language {
            return Ok(known.clone());
        }
    }
    let all = find(&folders(app)?);
    let base = all.get(language).ok_or_else(|| format!("There is no dictionary for {language}. Choose another language in the settings."))?;
    let mut new = load(base).map_err(|e| format!("The dictionary for {language} can't be read: {e}"))?;
    add_maths(&mut new, language);
    let new = Arc::new(new);
    *loaded = Some((language.to_string(), new.clone()));
    Ok(new)
}

fn add_maths(dictionary: &mut Dictionary, language: &str) {
    if language.split('-').next() != Some("en") {
        return;
    }
    let mut add = |word: &str| {
        // It could only fail on the marks that a dictionary puts after a word.
        let _ = dictionary.add(word);
        let _ = dictionary.add(&format!("{word}'s"));
    };
    for word in MATHS.lines() {
        add(word);
        if language != "en-US" && word.contains("iz") {
            add(&word.replace("iz", "is"));
        }
    }
}

fn is_right(dictionary: &Dictionary, word: &str) -> bool {
    if word.chars().count() > LONGEST {
        return true;
    }
    let word = word.replace('’', "'");
    let known = |w: &str| dictionary.check(w);
    // Some dictionaries know compounds, others only their parts.
    known(&word) || (word.contains('-') && word.split('-').all(|part| part.is_empty() || known(part)))
}

#[tauri::command(async)]
pub fn spell_languages(app: AppHandle) -> Result<Vec<String>, String> {
    Ok(find(&folders(&app)?).into_keys().collect())
}

/// Returns the words that the dictionary doesn't have.
#[tauri::command(async)]
pub fn spell_check(app: AppHandle, state: State<'_, SpellState>, language: String, words: Vec<String>) -> Result<Vec<String>, String> {
    let dictionary = dictionary(&app, &state, &language)?;
    Ok(words.into_iter().filter(|w| !is_right(&dictionary, w)).collect())
}

fn suggest(dictionary: &Dictionary, word: &str) -> Vec<String> {
    let mut found = vec![];
    if word.chars().count() <= LONGEST {
        dictionary.suggest(&word.replace('’', "'"), &mut found);
    }
    found.truncate(SUGGESTIONS);
    if word.contains('’') {
        found.iter_mut().for_each(|w| *w = w.replace('\'', "’"));
    }
    found
}

#[tauri::command(async)]
pub fn spell_suggest(app: AppHandle, state: State<'_, SpellState>, language: String, word: String) -> Result<Vec<String>, String> {
    Ok(suggest(&*dictionary(&app, &state, &language)?, &word))
}

/// Empty if there is no such file yet.
fn read_list(path: &Path) -> Result<String, String> {
    match fs::read_to_string(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        other => other.map_err(|e| format!("{}: {e}", path.display())),
    }
}

fn words_in(text: &str) -> Vec<String> {
    let mut words: Vec<String> = text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')).map(String::from).collect();
    words.sort_by_key(|w| w.to_lowercase());
    words.dedup();
    words
}

/// Leaves the other lines as they are.
fn with(text: &str, word: &str) -> String {
    if text.lines().any(|l| l.trim() == word) {
        return text.to_string();
    }
    let gap = if text.is_empty() || text.ends_with('\n') { "" } else { "\n" };
    format!("{text}{gap}{word}\n")
}

fn without(text: &str, word: &str) -> String {
    text.split_inclusive('\n').filter(|l| l.trim() != word).collect()
}

fn list_path(app: &AppHandle, project: &ProjectState, of_project: bool) -> Result<PathBuf, String> {
    if of_project { Ok(project::own_file(&project.root()?, PROJECT_WORDS, OLD_PROJECT_WORDS)) } else { Ok(config_dir(app)?.join("words.txt")) }
}

fn read_words(app: &AppHandle, project: &ProjectState) -> Result<Words, String> {
    Ok(Words {
        personal: words_in(&read_list(&list_path(app, project, false)?)?),
        project: if project.root().is_ok() { words_in(&read_list(&list_path(app, project, true)?)?) } else { vec![] },
    })
}

/// The list, under its new name if it is one of a project that had the old one.
fn list_to_change(app: &AppHandle, project: &ProjectState, of_project: bool) -> Result<PathBuf, String> {
    if !of_project {
        return list_path(app, project, false);
    }
    project_words_to_change(&project.root()?)
}

fn project_words_to_change(root: &Path) -> Result<PathBuf, String> {
    project::rename_own_file(root, PROJECT_WORDS, OLD_PROJECT_WORDS).map_err(|e| format!("{OLD_PROJECT_WORDS}: {e}"))
}

fn change(path: &Path, edit: impl Fn(&str) -> String) -> Result<(), String> {
    let old = read_list(path)?;
    let new = edit(&old);
    if new == old {
        return Ok(());
    }
    let failed = |e| format!("{}: {e}", path.display());
    path.parent().map_or(Ok(()), fs::create_dir_all).map_err(failed)?;
    project::atomic_write(path, new.as_bytes()).map_err(failed)
}

#[tauri::command(async)]
pub fn spell_words(app: AppHandle, project: State<'_, ProjectState>) -> Result<Words, String> {
    read_words(&app, &project)
}

/// Returns the lists as they are afterwards.
#[tauri::command(async)]
pub fn spell_add(
    app: AppHandle,
    state: State<'_, SpellState>,
    project: State<'_, ProjectState>,
    word: String,
    of_project: bool,
) -> Result<Words, String> {
    let _one = state.lists.lock().map_err(|e| e.to_string())?;
    let word = word.trim();
    if word.is_empty() || word.contains(['\n', '\r']) || word.starts_with('#') {
        return Err("That isn't a word.".into());
    }
    change(&list_to_change(&app, &project, of_project)?, |text| with(text, word))?;
    read_words(&app, &project)
}

#[tauri::command(async)]
pub fn spell_remove(
    app: AppHandle,
    state: State<'_, SpellState>,
    project: State<'_, ProjectState>,
    word: String,
    of_project: bool,
) -> Result<Words, String> {
    let _one = state.lists.lock().map_err(|e| e.to_string())?;
    change(&list_to_change(&app, &project, of_project)?, |text| without(text, word.trim()))?;
    read_words(&app, &project)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bundled() -> BTreeMap<String, PathBuf> {
        find(&[Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries/dictionaries")])
    }

    #[test]
    fn a_list_of_the_old_name_keeps_its_words() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(OLD_PROJECT_WORDS), "Sylow\n").unwrap();
        change(&project_words_to_change(dir.path()).unwrap(), |text| with(text, "Galois")).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join(PROJECT_WORDS)).unwrap(), "Sylow\nGalois\n");
        assert!(!dir.path().join(OLD_PROJECT_WORDS).exists());
    }

    #[test]
    fn every_bundled_dictionary_loads_and_knows_its_language() {
        let all = bundled();
        for (language, right, wrong) in [
            ("en-US", "color", "recieve"),
            ("en-GB", "colour", "color"),
            ("de", "Straße", "falhsch"),
            ("es", "ecuación", "ecuacion"),
            ("fr", "l’équation", "theoreme"),
            ("it", "l'equazione", "equazzione"),
            ("nl", "vergelijking", "vergelijkingg"),
            ("pt-BR", "equação", "equacao"),
        ] {
            let d = load(&all[language]).unwrap();
            assert!(is_right(&d, right), "{language} {right}");
            assert!(!is_right(&d, wrong), "{language} {wrong}");
        }
    }

    #[test]
    fn english_knows_mathematics() {
        for language in ["en-US", "en-GB"] {
            let mut d = load(&bundled()[language]).unwrap();
            assert!(!is_right(&d, "surjective"));
            add_maths(&mut d, language);
            for word in ["surjective", "Surjective", "Sylow", "Sylow’s", "nonabelian", "Hölder", "Cauchy-Schwarz", "homomorphisms"] {
                assert!(is_right(&d, word), "{language} {word}");
            }
            assert!(!is_right(&d, "surjectve") && suggest(&d, "surjectve").contains(&"surjective".to_string()));
            assert_eq!(is_right(&d, "parametrise"), language == "en-GB");
        }
    }

    #[test]
    fn judges_parts_of_compounds_and_curly_apostrophes() {
        let d = load(&bundled()["en-US"]).unwrap();
        assert!(is_right(&d, "well-known") && is_right(&d, "don’t"));
        assert!(!is_right(&d, "well-knwon"));
        assert!(is_right(&d, &"x".repeat(LONGEST + 1)));
        assert!(suggest(&d, "recieve").contains(&"receive".to_string()));
        assert!(suggest(&d, "dont’t").iter().all(|w| !w.contains('\'')));
    }

    #[test]
    fn reads_old_encodings_and_prefers_the_users_files() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a"), dir.path().join("b"));
        for d in [&a, &b] {
            fs::create_dir(d).unwrap();
            fs::write(d.join("xx_YY.aff"), "SET ISO8859-1\n").unwrap();
            fs::write(d.join("xx_YY.dic"), b"1\ncaf\xe9\n").unwrap();
        }
        fs::write(a.join("hyph_xx.dic"), "").unwrap();
        fs::write(a.join("alone.dic"), "").unwrap();
        let found = find(&[a, b.clone()]);
        assert_eq!(found, BTreeMap::from([("xx-YY".to_string(), b.join("xx_YY"))]));
        assert!(load(&found["xx-YY"]).unwrap().check("café"));
    }

    #[test]
    fn word_lists_keep_their_other_lines() {
        assert_eq!(with("# Names\nKnuth", "Lamport"), "# Names\nKnuth\nLamport\n");
        assert_eq!(with("Knuth\n", "Knuth"), "Knuth\n");
        assert_eq!(without("# Names\r\nKnuth\r\nLamport", "Knuth"), "# Names\r\nLamport");
        assert_eq!(words_in("b\n# c\n\nA\nb\n"), ["A", "b"]);
    }
}
