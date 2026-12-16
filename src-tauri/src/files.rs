use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub fn read_text_file(path: &Path) -> Result<String, io::Error> {
    fs::read_to_string(path)
}

pub fn write_text_file(path: &Path, contents: &str) -> io::Result<()> {
    let parent = path.parent().unwrap_or(Path::new("."));

    let mut temporary_file = tempfile::NamedTempFile::new_in(parent)?;

    temporary_file.write_all(contents.as_bytes())?;
    temporary_file.as_file().sync_all()?;

    temporary_file.persist(path).map_err(|error| error.error)?;

    Ok(())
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

#[tauri::command]
pub async fn save_file(path: String, contents: String) -> Result<(), String> {
    let path = PathBuf::from(path);

    tauri::async_runtime::spawn_blocking(move || {
        write_text_file(&path, &contents).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn save_file_as(
    app: tauri::AppHandle,
    contents: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let Some(file_path) = app.dialog().file().blocking_save_file() else {
        return Ok(None);
    };

    let path = file_path.into_path().map_err(|error| error.to_string())?;

    let display_path = path.to_string_lossy().into_owned();

    tauri::async_runtime::spawn_blocking(move || {
        write_text_file(&path, &contents).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())??;

    Ok(Some(display_path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn reads_a_text_file() {
        let directory = tempfile::tempdir().expect("directory should be created");
        let path = directory.path().join("read-file.txt");

        fs::write(&path, "Hello, dot!").expect("test file should be created");

        let result = read_text_file(&path);

        assert_eq!(result.unwrap(), "Hello, dot!");
    }

    #[test]
    fn returns_an_error_for_a_missing_file() {
        let directory = tempfile::tempdir().expect("directory should be created");
        let path = directory.path().join("missing.txt");

        let result = read_text_file(&path);

        assert!(result.is_err());
    }

    #[test]
    fn writes_a_new_text_file() {
        let directory = tempfile::tempdir().expect("directory should be created");
        let path = directory.path().join("new-file.txt");

        write_text_file(&path, "Hello, dot!").expect("file should be written");

        assert_eq!(fs::read_to_string(&path).unwrap(), "Hello, dot!");
    }

    #[test]
    fn replaces_existing_file_contents() {
        let directory = tempfile::tempdir().expect("directory should be created");
        let path = directory.path().join("existing-file.txt");

        fs::write(&path, "Old contents").expect("file should be created");

        write_text_file(&path, "New contents").expect("file should be replaced");

        assert_eq!(fs::read_to_string(&path).unwrap(), "New contents");
    }
}
