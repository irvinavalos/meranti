mod appearance;
mod compile;
mod doi;
mod dropped;
mod format;
mod git;
mod images;
mod keys;
mod lsp;
mod project;
mod references;
mod save_pdf;
mod scripts;
mod search;
mod spell;
mod templates;
mod unsaved;
mod synctex;

use std::path::{Path, PathBuf};

use tauri::Manager;

/// The app's id names its data folder: settings and half-resolved merges.
const OLD_ID: &str = "io.github.underleaf.app";

/// Move the data folder of versions that had another id.
fn move_old_data(data: &Path, id: &str) {
    let (old, new) = (data.join(OLD_ID), data.join(id));
    if old.is_dir() && !new.exists() {
        if let Err(e) = std::fs::rename(&old, &new) {
            eprintln!("couldn't move {}: {e}", old.display());
        }
    }
}

fn data_home() -> Option<PathBuf> {
    let set = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute());
    set.or_else(|| Some(std::env::home_dir()?.join(".local/share")))
}

/// The window never shows anything but the app, such as a file or link that was
/// dropped on it. Unsaved text would be gone.
fn stay_in_app() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("stay-in-app")
        .on_navigation(|_, url| {
            let host = url.host_str().unwrap_or_default();
            url.scheme() == "tauri" || host == "tauri.localhost" || (cfg!(dev) && host == "localhost") || url.as_str() == "about:blank"
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    // Before the window opens, which creates the new folder.
    if let Some(data) = data_home() {
        move_old_data(&data, &context.config().identifier);
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(stay_in_app())
        .on_window_event(dropped::on_window_event)
        .manage(dropped::Dropped::default())
        .manage(unsaved::UnsavedState::default())
        .manage(project::ProjectState::default())
        .manage(compile::CompileState::default())
        .manage(scripts::ScriptState::default())
        .manage(compile::packages::PackagesState::default())
        .manage(appearance::ThemeWatch::default())
        .manage(lsp::LspState::default())
        .manage(git::GitState::default())
        .manage(spell::SpellState::default())
        .invoke_handler(tauri::generate_handler![
            project::startup_project,
            project::open_project,
            project::list_files,
            project::list_documents,
            project::read_text,
            project::read_binary,
            project::write_text,
            project::create_entry,
            project::rename_entry,
            project::trash_entry,
            appearance::list_themes,
            appearance::create_theme,
            appearance::open_themes_folder,
            appearance::list_fonts,
            compile::compile,
            compile::cancel_compile,
            compile::built_pdf,
            compile::packages::download_packages,
            compile::packages::cancel_packages,
            compile::get_settings,
            compile::set_settings,
            save_pdf::save_pdf,
            scripts::scripts_allowed,
            scripts::allow_scripts,
            scripts::run_script,
            scripts::stop_script,
            git::git_status,
            git::git_allow_programs,
            git::git_init,
            git::git_stage,
            git::git_unstage,
            git::git_stage_text,
            git::git_commit,
            git::git_diff,
            git::git_committed,
            git::git_branches,
            git::git_switch,
            git::git_create_branch,
            git::git_delete_branch,
            git::git_fetch,
            git::git_merge_upstream,
            git::git_merge_branch,
            git::git_merge_open,
            git::git_merge_draft,
            git::git_merge_resolve,
            git::git_merge_reopen,
            git::git_merge_finish,
            git::git_merge_abort,
            git::git_push,
            git::git_set_remote,
            git::git_stop,
            git::git_log,
            git::git_commit_files,
            git::git_set_identity,
            search::search,
            search::replace_all,
            keys::rename_key,
            references::check_references,
            images::add_image,
            dropped::read_dropped,
            doi::look_up_doi,
            templates::list_templates,
            templates::create_project,
            templates::copy_template,
            templates::save_template,
            templates::import_template,
            templates::template_folder,
            templates::trash_template,
            unsaved::lost_text,
            unsaved::keep_text,
            format::format_text,
            spell::spell_languages,
            spell::spell_check,
            spell::spell_suggest,
            spell::spell_words,
            spell::spell_add,
            spell::spell_remove,
            lsp::complete,
            lsp::outline,
            lsp::definition,
            lsp::hover,
            lsp::release_text,
            synctex::source_to_pdf,
            synctex::pdf_to_source,
        ])
        .build(context)
        .expect("error while running tauri application")
        .run(|app, event| {
            // Without a window there is no way to stop it.
            if let tauri::RunEvent::Exit = event {
                app.state::<scripts::ScriptState>().finish();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn data_moves_to_the_new_id_once() {
        let dir = tempfile::tempdir().unwrap();
        let (old, new) = (dir.path().join(OLD_ID), dir.path().join("new"));
        std::fs::create_dir_all(old.join("merges")).unwrap();
        move_old_data(dir.path(), "new");
        assert!(new.join("merges").is_dir() && !old.exists());
        // Never over data that is already there.
        std::fs::create_dir_all(&old).unwrap();
        move_old_data(dir.path(), "new");
        assert!(new.join("merges").is_dir() && old.exists());
    }
}
