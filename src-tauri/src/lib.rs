mod compile;
mod git;
mod lsp;
mod project;
mod synctex;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(project::ProjectState::default())
        .manage(compile::CompileState::default())
        .manage(lsp::LspState::default())
        .manage(git::GitState::default())
        .invoke_handler(tauri::generate_handler![
            project::startup_project,
            project::open_project,
            project::list_files,
            project::read_text,
            project::read_binary,
            project::write_text,
            project::create_file,
            compile::compile,
            compile::cancel_compile,
            compile::get_settings,
            compile::set_settings,
            git::git_status,
            git::git_allow_programs,
            git::git_init,
            git::git_stage,
            git::git_unstage,
            git::git_stage_text,
            git::git_commit,
            git::git_diff,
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
            lsp::complete,
            lsp::outline,
            lsp::release_text,
            synctex::source_to_pdf,
            synctex::pdf_to_source,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
