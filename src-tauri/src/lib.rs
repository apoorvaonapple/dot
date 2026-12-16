mod files;

use tauri::{
    Emitter,
    menu::{Menu, MenuItem, Submenu},
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![files::open_file])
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

                let file_menu = Submenu::with_items(handle, "File", true, &[&open_item])?;

                let menu = Menu::default(handle)?;
                menu.insert(&file_menu, 1)?;

                app.set_menu(menu)?;
            }

            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == "open-file" {
                let _ = app.emit("menu-open-file", ());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
