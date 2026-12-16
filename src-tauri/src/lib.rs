mod files;
mod runner;

use tauri::{
    Emitter,
    menu::{Menu, MenuItem, Submenu},
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(runner::ProcessManager::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            files::open_file,
            files::save_file,
            files::save_file_as,
            runner::run_program,
            runner::start_program,
            runner::stop_program
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            #[cfg(target_os = "macos")]
            {
                let handle = app.handle();

                let open_item =
                    MenuItem::with_id(handle, "open-file", "Open…", true, Some("CmdOrCtrl+O"))?;

                let save_item =
                    MenuItem::with_id(handle, "save-file", "Save", true, Some("CmdOrCtrl+S"))?;

                let save_as_item = MenuItem::with_id(
                    handle,
                    "save-file-as",
                    "Save As…",
                    true,
                    Some("CmdOrCtrl+Shift+S"),
                )?;

                let menu = Menu::default(handle)?;

                let mut existing_file_menu = None;

                for item in menu.items()? {
                    if let Some(submenu) = item.as_submenu()
                        && submenu.text()? == "File"
                    {
                        existing_file_menu = Some(submenu.clone());
                        break;
                    }
                }

                if let Some(file_menu) = existing_file_menu {
                    file_menu.append_items(&[&open_item, &save_item, &save_as_item])?;
                } else {
                    let file_menu = Submenu::with_items(
                        handle,
                        "File",
                        true,
                        &[&open_item, &save_item, &save_as_item],
                    )?;

                    menu.append(&file_menu)?;
                }

                app.set_menu(menu)?;
            }

            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open-file" => {
                let _ = app.emit("menu-open-file", ());
            }
            "save-file" => {
                let _ = app.emit("menu-save-file", ());
            }
            "save-file-as" => {
                let _ = app.emit("menu-save-file-as", ());
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
