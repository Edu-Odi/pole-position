//! Austausch-Dateien für Figuren und Kurse: einfache JSON-Datei oder ZIP mit Bildern.

use crate::backup::safe_relative;
use crate::media;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;

pub const JSON_NAME: &str = "pole-position-export.json";
const MAX_JSON_BYTES: u64 = 50 * 1024 * 1024;
const MAX_ENTRIES: usize = 20_000;
const MAX_FILE_BYTES: u64 = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExportContent {
    pub json: String,
    /// Ordner mit den entpackten Bildern (`<ordner>/media/<scope>/<datei>`), falls die Datei ein ZIP war.
    pub extract_dir: Option<String>,
}

fn zip_options() -> zip::write::SimpleFileOptions {
    zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated)
}

/// Schreibt die Austauschdatei. Endet der Pfad auf `.zip`, werden die Bilder mitgepackt.
pub fn write(media_root: &Path, target: &Path, json: &str, media_rel_paths: &[String]) -> Result<(), String> {
    let is_zip = target.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip"));
    let part = format!("{}.part", target.to_string_lossy());
    let result = (|| {
        if !is_zip {
            fs::write(&part, json).map_err(|e| format!("Datei konnte nicht gespeichert werden: {e}"))?;
            return Ok(());
        }
        let mut zip = zip::ZipWriter::new(File::create(&part).map_err(|e| format!("Datei konnte nicht gespeichert werden: {e}"))?);
        zip.start_file(JSON_NAME, zip_options()).map_err(|e| e.to_string())?;
        zip.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
        for rel in media_rel_paths {
            let src = media::resolve_rel(media_root, rel)?;
            if !src.is_file() {
                continue;
            }
            zip.start_file(format!("media/{rel}"), zip_options()).map_err(|e| e.to_string())?;
            std::io::copy(&mut File::open(&src).map_err(|e| e.to_string())?, &mut zip).map_err(|e| e.to_string())?;
        }
        zip.finish().map_err(|e| e.to_string())?;
        Ok(())
    })();
    match result {
        Ok(()) => fs::rename(&part, target).map_err(|e| {
            let _ = fs::remove_file(&part);
            format!("Datei konnte nicht gespeichert werden: {e}")
        }),
        Err(e) => {
            let _ = fs::remove_file(&part);
            Err(e)
        }
    }
}

/// Liest eine Austauschdatei (JSON oder ZIP). Bilder eines ZIP werden nach `extract_to` entpackt.
pub fn read(source: &Path, extract_to: &Path) -> Result<ExportContent, String> {
    let mut head = [0u8; 2];
    let mut f = File::open(source).map_err(|_| "Die Datei konnte nicht gelesen werden".to_string())?;
    let n = f.read(&mut head).map_err(|e| e.to_string())?;
    if n == 2 && &head == b"PK" {
        return read_zip(source, extract_to);
    }
    let meta = fs::metadata(source).map_err(|e| e.to_string())?;
    if meta.len() > MAX_JSON_BYTES {
        return Err("Die Datei ist zu groß".into());
    }
    let json = fs::read_to_string(source).map_err(|_| "Die Datei ist keine gültige Textdatei (UTF-8)".to_string())?;
    Ok(ExportContent { json, extract_dir: None })
}

fn read_zip(source: &Path, extract_to: &Path) -> Result<ExportContent, String> {
    let mut archive = zip::ZipArchive::new(File::open(source).map_err(|e| e.to_string())?)
        .map_err(|_| "Die Datei ist kein gültiges Archiv".to_string())?;
    if archive.len() > MAX_ENTRIES {
        return Err("Das Archiv enthält zu viele Dateien".into());
    }
    let mut json = None;
    let mut total = 0u64;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().map_err(|_| "Ungültiger Dateiname im Archiv".to_string())?.to_string();
        if entry.size() > MAX_FILE_BYTES {
            return Err(format!("Die Datei {name} im Archiv ist zu groß"));
        }
        total += entry.size();
        if total > MAX_TOTAL_BYTES {
            return Err("Das Archiv ist zu groß".into());
        }
        if name == JSON_NAME {
            let mut text = String::new();
            entry.take(MAX_JSON_BYTES).read_to_string(&mut text).map_err(|_| "Die Daten im Archiv sind beschädigt".to_string())?;
            json = Some(text);
        } else if let Some(rel) = name.strip_prefix("media/") {
            let rel_path = safe_relative(rel)?;
            if rel_path.components().count() != 2 {
                continue;
            }
            let out_path = extract_to.join("media").join(rel_path);
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::io::copy(&mut entry, &mut File::create(&out_path).map_err(|e| e.to_string())?)
                .map_err(|_| format!("Die Datei {name} im Archiv ist beschädigt"))?;
        }
        // andere Einträge werden ignoriert
    }
    let json = json.ok_or_else(|| format!("Im Archiv fehlt die Datei {JSON_NAME}"))?;
    Ok(ExportContent { json, extract_dir: Some(extract_to.to_string_lossy().into_owned()) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_roundtrip_and_zip_roundtrip_with_media() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("media");
        fs::create_dir_all(root.join("figure-1")).unwrap();
        fs::write(root.join("figure-1/a.jpg"), b"bild").unwrap();

        let json_path = dir.path().join("x.json");
        write(&root, &json_path, "{\"a\":1}", &[]).unwrap();
        let c = read(&json_path, &dir.path().join("ex1")).unwrap();
        assert_eq!(c.json, "{\"a\":1}");
        assert!(c.extract_dir.is_none());

        let zip_path = dir.path().join("x.zip");
        write(&root, &zip_path, "{\"b\":2}", &["figure-1/a.jpg".into(), "figure-1/fehlt.jpg".into()]).unwrap();
        let ex = dir.path().join("ex2");
        let c = read(&zip_path, &ex).unwrap();
        assert_eq!(c.json, "{\"b\":2}");
        assert_eq!(fs::read(ex.join("media/figure-1/a.jpg")).unwrap(), b"bild");
        assert!(write(&root, &dir.path().join("y.zip"), "{}", &["../evil".into()]).is_err());
    }

    #[test]
    fn ignores_traversal_and_requires_json() {
        let dir = tempfile::tempdir().unwrap();
        let zip_path = dir.path().join("bad.zip");
        {
            let mut w = zip::ZipWriter::new(File::create(&zip_path).unwrap());
            w.start_file("media/../../evil.txt", zip_options()).unwrap();
            w.write_all(b"x").unwrap();
            w.finish().unwrap();
        }
        assert!(read(&zip_path, &dir.path().join("ex")).is_err());
        assert!(!dir.path().parent().unwrap().join("evil.txt").exists());
    }
}
