mod project;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(project::ProjectState::default())
        .invoke_handler(tauri::generate_handler![
            project::startup_project,
            project::open_project,
            project::list_files,
            project::read_text,
            project::read_binary,
            project::write_text,
            project::create_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
