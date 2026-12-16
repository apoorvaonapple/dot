use std::fs;
use std::io;
use std::path::Path;

pub fn read_text_file(path: &Path) -> Result<String, io::Error> {
    fs::read_to_string(path)
}

#[derive(serde::Serialize)]
pub struct OpenedFile {
    pub path: String,
    pub contents: String,
}

#[tauri::command]
pub async fn open_file(app: tauri::AppHandle) -> Result<Option<OpenedFile>, String> {
    use tauri_plugin_dialog::DialogExt;

    let Some(file_path) = app.dialog().file().blocking_pick_file() else {
        return Ok(None);
    };

    let path = file_path.into_path().map_err(|error| error.to_string())?;

    let display_path = path.to_string_lossy().into_owned();

    let contents = tauri::async_runtime::spawn_blocking(move || {
        read_text_file(&path).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())??;

    Ok(Some(OpenedFile {
        path: display_path,
        contents,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn reads_a_text_file() {
        let path = std::env::temp_dir().join(format!("dot-test-{}.txt", std::process::id()));

        fs::write(&path, "Hello, dot!").expect("test file should be created");

        let result = read_text_file(&path);

        assert_eq!(result.unwrap(), "Hello, dot!");

        fs::remove_file(path).expect("test file should be removed");
    }

    #[test]
    fn returns_an_error_for_a_missing_file() {
        let path = std::env::temp_dir().join("dot-file-that-does-not-exist.txt");

        let result = read_text_file(&path);

        assert!(result.is_err());
    }
}
