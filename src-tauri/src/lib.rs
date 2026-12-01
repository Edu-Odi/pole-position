mod backup;
mod db;
mod media;
mod transfer;

use serde::Serialize;
use serde_json::Value as Json;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

struct AppState {
    conn: Mutex<rusqlite::Connection>,
    data_dir: PathBuf,
    media_dir: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    data_dir: String,
    media_dir: String,
    db_path: String,
    backups_dir: String,
}

fn lock<'a>(state: &'a State<AppState>) -> Result<std::sync::MutexGuard<'a, rusqlite::Connection>, String> {
    state.conn.lock().map_err(|_| "Datenbank ist nicht verfügbar".to_string())
}

#[tauri::command]
fn app_info(state: State<AppState>) -> AppInfo {
    AppInfo {
        data_dir: state.data_dir.to_string_lossy().into_owned(),
        media_dir: state.media_dir.to_string_lossy().into_owned(),
        db_path: state.data_dir.join("pole-position.db").to_string_lossy().into_owned(),
        backups_dir: state.data_dir.join("backups").to_string_lossy().into_owned(),
    }
}

#[tauri::command]
fn db_query(state: State<AppState>, sql: String, params: Vec<Json>) -> Result<Vec<Json>, String> {
    db::query(&*lock(&state)?, &sql, &params)
}

#[tauri::command]
fn db_execute(state: State<AppState>, sql: String, params: Vec<Json>) -> Result<db::ExecResult, String> {
    db::execute(&*lock(&state)?, &sql, &params)
}

#[tauri::command]
fn db_batch(state: State<AppState>, statements: Vec<db::Statement>) -> Result<(), String> {
    db::batch(&mut *lock(&state)?, &statements)
}

/// Bildauswahl nur auf ausdrückliche Benutzeraktion; liefert den gewählten Pfad oder `None`.
#[tauri::command]
async fn pick_image() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Bild auswählen")
            .add_filter("Bilder", &["png", "jpg", "jpeg", "webp"])
            .pick_file()
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn media_import(
    state: State<'_, AppState>,
    source_path: String,
    scope: String,
) -> Result<media::ImportedImage, String> {
    let root = state.media_dir.clone();
    tauri::async_runtime::spawn_blocking(move || media::import_image(&root, &PathBuf::from(source_path), &scope))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn media_delete(state: State<AppState>, rel_paths: Vec<String>) -> Result<usize, String> {
    media::delete_files(&state.media_dir, &rel_paths)
}

/// Datei-Dialog „Speichern unter“ – nur auf ausdrückliche Benutzeraktion.
#[tauri::command]
async fn pick_save_path(title: String, default_name: String, filter_name: String, extensions: Vec<String>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let exts: Vec<&str> = extensions.iter().map(|s| s.as_str()).collect();
        rfd::FileDialog::new()
            .set_title(&title)
            .set_file_name(&default_name)
            .add_filter(&filter_name, &exts)
            .save_file()
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

/// Datei-Dialog „Öffnen“ – nur auf ausdrückliche Benutzeraktion.
#[tauri::command]
async fn pick_open_path(title: String, filter_name: String, extensions: Vec<String>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let exts: Vec<&str> = extensions.iter().map(|s| s.as_str()).collect();
        rfd::FileDialog::new()
            .set_title(&title)
            .add_filter(&filter_name, &exts)
            .pick_file()
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn backup_create(state: State<'_, AppState>, path: String) -> Result<backup::Manifest, String> {
    let conn = lock(&state)?;
    backup::create(&conn, &state.data_dir, &PathBuf::from(path))
}

#[tauri::command]
async fn backup_inspect(state: State<'_, AppState>, path: String) -> Result<backup::Manifest, String> {
    backup::inspect(&state.data_dir, &PathBuf::from(path))
}

#[tauri::command]
async fn backup_restore(state: State<'_, AppState>, path: String) -> Result<backup::Manifest, String> {
    backup::restore(&state.conn, &state.data_dir, &PathBuf::from(path))
}

#[tauri::command]
async fn export_write(state: State<'_, AppState>, path: String, json: String, media_rel_paths: Vec<String>) -> Result<(), String> {
    transfer::write(&state.media_dir, &PathBuf::from(path), &json, &media_rel_paths)
}

#[tauri::command]
async fn export_read(state: State<'_, AppState>, path: String) -> Result<transfer::ExportContent, String> {
    let dir = state.data_dir.join("tmp").join(format!("import-{}", backup::compact_stamp()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let result = transfer::read(&PathBuf::from(path), &dir);
    if result.as_ref().map(|c| c.extract_dir.is_none()).unwrap_or(true) {
        let _ = std::fs::remove_dir_all(&dir);
    }
    result
}

/// Räumt temporäre Import-/Prüf-Ordner auf.
#[tauri::command]
fn tmp_clear(state: State<AppState>) -> Result<(), String> {
    let dir = state.data_dir.join("tmp");
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn media_list(state: State<AppState>) -> Result<Vec<String>, String> {
    media::list_files(&state.media_dir)
}

#[tauri::command]
fn open_data_dir(app: tauri::AppHandle, state: State<AppState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(state.data_dir.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| e.to_string())
}

fn resolve_data_dir(app: &tauri::App) -> Result<PathBuf, String> {
    // Für Tests und Entwicklung kann ein eigener Datenordner gesetzt werden.
    if let Ok(custom) = std::env::var("POLE_POSITION_DATA_DIR") {
        if !custom.trim().is_empty() {
            return Ok(PathBuf::from(custom));
        }
    }
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = resolve_data_dir(app)?;
            let media_dir = data_dir.join("media");
            std::fs::create_dir_all(&media_dir)?;
            std::fs::create_dir_all(data_dir.join("backups"))?;
            let mut conn = db::open(&data_dir.join("pole-position.db"))?;
            db::migrate(&mut conn, Some(&data_dir.join("backups")))?;
            app.manage(AppState { conn: Mutex::new(conn), data_dir, media_dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            db_query,
            db_execute,
            db_batch,
            pick_image,
            media_import,
            media_delete,
            media_list,
            pick_save_path,
            pick_open_path,
            backup_create,
            backup_inspect,
            backup_restore,
            export_write,
            export_read,
            tmp_clear,
            open_data_dir
        ])
        .run(tauri::generate_context!())
        .expect("pole-position konnte nicht gestartet werden");
}
