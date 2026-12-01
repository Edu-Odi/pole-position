//! Lokale Medienverwaltung: Import mit Validierung, Neu-Kodierung, Thumbnails und Pfad-Sandbox.
//! Alle Dateien liegen unter `<datenordner>/media/<scope>/`; die Datenbank kennt nur relative Pfade.

use image::{imageops::FilterType, DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Cursor;
use std::path::{Component, Path, PathBuf};

const MAX_FILE_BYTES: u64 = 30 * 1024 * 1024;
const MAX_DIMENSION: u32 = 12_000;
const MAX_PIXELS: u64 = 80_000_000;
const MAX_SIDE: u32 = 1600;
const THUMB_SIDE: u32 = 480;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedImage {
    pub rel_path: String,
    pub thumb_path: String,
    pub sha256: String,
    pub width: u32,
    pub height: u32,
}

/// Erlaubt nur schlichte Ordnernamen wie `figure-1a2b`.
pub fn validate_scope(scope: &str) -> Result<(), String> {
    let ok = !scope.is_empty()
        && scope.len() <= 80
        && scope.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && scope.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(())
    } else {
        Err("Ungültiger Medienbereich".into())
    }
}

/// Löst einen relativen Pfad innerhalb des Medienordners auf und lehnt alles ab,
/// was ihn verlassen könnte (absolute Pfade, `..`, Laufwerke, UNC).
pub fn resolve_rel(media_root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() || rel.contains('\\') || rel.contains(':') {
        return Err("Ungültiger Medienpfad".into());
    }
    let mut out = media_root.to_path_buf();
    let mut depth = 0;
    for comp in Path::new(rel).components() {
        match comp {
            Component::Normal(part) => {
                out.push(part);
                depth += 1;
            }
            _ => return Err("Ungültiger Medienpfad".into()),
        }
    }
    if depth == 0 {
        return Err("Ungültiger Medienpfad".into());
    }
    Ok(out)
}

fn encode(img: &DynamicImage, has_alpha: bool) -> Result<(Vec<u8>, &'static str), String> {
    let mut buf = Cursor::new(Vec::new());
    if has_alpha {
        img.write_to(&mut buf, ImageFormat::Png).map_err(|e| e.to_string())?;
        Ok((buf.into_inner(), "png"))
    } else {
        let rgb = DynamicImage::ImageRgb8(img.to_rgb8());
        let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 88);
        rgb.write_with_encoder(enc).map_err(|e| e.to_string())?;
        Ok((buf.into_inner(), "jpg"))
    }
}

fn fit(img: &DynamicImage, side: u32) -> DynamicImage {
    if img.width() <= side && img.height() <= side {
        img.clone()
    } else {
        img.resize(side, side, FilterType::Lanczos3)
    }
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, bytes).map_err(|e| format!("Datei konnte nicht gespeichert werden: {e}"))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("Datei konnte nicht gespeichert werden: {e}")
    })
}

/// Importiert ein Bild (PNG, JPEG oder WebP). Der Inhalt wird geprüft, ausgerichtet (EXIF),
/// verkleinert und neu kodiert; Metadaten gehen dabei verloren. Der Dateiname ist der Hash des Ergebnisses.
pub fn import_image(media_root: &Path, source: &Path, scope: &str) -> Result<ImportedImage, String> {
    validate_scope(scope)?;
    let meta = std::fs::metadata(source).map_err(|_| "Die Bilddatei konnte nicht gelesen werden".to_string())?;
    if !meta.is_file() {
        return Err("Bitte eine Bilddatei auswählen".into());
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err("Die Bilddatei ist größer als 30 MB".into());
    }
    let bytes = std::fs::read(source).map_err(|_| "Die Bilddatei konnte nicht gelesen werden".to_string())?;

    let reader = ImageReader::new(Cursor::new(&bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    match reader.format() {
        Some(ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP) => {}
        _ => return Err("Nur PNG-, JPEG- und WebP-Bilder werden unterstützt".into()),
    }
    let (w, h) = reader
        .into_dimensions()
        .map_err(|_| "Das Bild ist beschädigt oder kein gültiges Bild".to_string())?;
    if w == 0 || h == 0 || w > MAX_DIMENSION || h > MAX_DIMENSION || (w as u64) * (h as u64) > MAX_PIXELS {
        return Err("Das Bild ist zu groß (max. 12000 px je Seite)".into());
    }

    let reader = ImageReader::new(Cursor::new(&bytes)).with_guessed_format().map_err(|e| e.to_string())?;
    let mut decoder = reader.into_decoder().map_err(|_| "Das Bild konnte nicht gelesen werden".to_string())?;
    let orientation = decoder.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder).map_err(|_| "Das Bild konnte nicht gelesen werden".to_string())?;
    img.apply_orientation(orientation);
    let has_alpha = img.color().has_alpha();

    let main = fit(&img, MAX_SIDE);
    let thumb = fit(&img, THUMB_SIDE);
    let (main_bytes, ext) = encode(&main, has_alpha)?;
    let (thumb_bytes, _) = encode(&thumb, has_alpha)?;

    let digest = hex_lower(&Sha256::digest(&main_bytes));
    let short = &digest[..24];
    let dir = media_root.join(scope);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let main_name = format!("{short}.{ext}");
    let thumb_name = format!("{short}_thumb.{ext}");
    write_atomic(&dir.join(&main_name), &main_bytes)?;
    write_atomic(&dir.join(&thumb_name), &thumb_bytes)?;

    Ok(ImportedImage {
        rel_path: format!("{scope}/{main_name}"),
        thumb_path: format!("{scope}/{thumb_name}"),
        sha256: digest,
        width: main.width(),
        height: main.height(),
    })
}

fn hex_lower(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Löscht Mediendateien. Fehlende Dateien sind kein Fehler; ungültige Pfade schon.
pub fn delete_files(media_root: &Path, rel_paths: &[String]) -> Result<usize, String> {
    let mut removed = 0;
    for rel in rel_paths {
        let path = resolve_rel(media_root, rel)?;
        match std::fs::remove_file(&path) {
            Ok(()) => removed += 1,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("Datei konnte nicht gelöscht werden: {e}")),
        }
        if let Some(parent) = path.parent() {
            if parent != media_root {
                let _ = std::fs::remove_dir(parent); // nur wenn leer
            }
        }
    }
    Ok(removed)
}

/// Listet alle Dateien im Medienordner als relative Pfade (`scope/datei`), sortiert.
pub fn list_files(media_root: &Path) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    let Ok(scopes) = std::fs::read_dir(media_root) else {
        return Ok(out);
    };
    for scope in scopes.flatten() {
        if !scope.path().is_dir() {
            continue;
        }
        let scope_name = scope.file_name().to_string_lossy().into_owned();
        for file in std::fs::read_dir(scope.path()).map_err(|e| e.to_string())?.flatten() {
            if file.path().is_file() {
                out.push(format!("{scope_name}/{}", file.file_name().to_string_lossy()));
            }
        }
    }
    out.sort();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb, Rgba};

    fn write_png(path: &Path, w: u32, h: u32, alpha: bool) {
        if alpha {
            ImageBuffer::from_pixel(w, h, Rgba([200u8, 30, 150, 128])).save(path).unwrap();
        } else {
            ImageBuffer::from_pixel(w, h, Rgb([120u8, 40, 200])).save(path).unwrap();
        }
    }

    #[test]
    fn imports_resizes_and_creates_thumbnail() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("media");
        let src = dir.path().join("big.png");
        write_png(&src, 2400, 1800, false);
        let r = import_image(&root, &src, "figure-abc").unwrap();
        assert!(r.rel_path.starts_with("figure-abc/") && r.rel_path.ends_with(".jpg"));
        assert_eq!(r.width, 1600);
        assert!(resolve_rel(&root, &r.rel_path).unwrap().exists());
        let (tw, _) = image::image_dimensions(resolve_rel(&root, &r.thumb_path).unwrap()).unwrap();
        assert_eq!(tw, 480);
    }

    #[test]
    fn same_content_gets_same_name_and_alpha_stays_png() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("media");
        let src = dir.path().join("a.png");
        write_png(&src, 100, 100, true);
        let a = import_image(&root, &src, "figure-1").unwrap();
        let b = import_image(&root, &src, "figure-1").unwrap();
        assert_eq!(a, b);
        assert!(a.rel_path.ends_with(".png"));
    }

    #[test]
    fn rejects_non_images_and_bad_scopes() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("media");
        let txt = dir.path().join("note.png");
        std::fs::write(&txt, b"das ist kein bild").unwrap();
        assert!(import_image(&root, &txt, "figure-1").is_err());
        let src = dir.path().join("ok.png");
        write_png(&src, 10, 10, false);
        for bad in ["", "..", "a/b", "a\\b", "../x", "C:"] {
            assert!(import_image(&root, &src, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn path_sandbox() {
        let root = Path::new("C:\\data\\media");
        assert!(resolve_rel(root, "figure-1/a.jpg").is_ok());
        for bad in ["../a.jpg", "/etc/passwd", "C:/x.jpg", "a/../../b", "a\\b.jpg", "", "figure-1/../../x"] {
            assert!(resolve_rel(root, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn lists_files_relative() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("media");
        assert!(list_files(&root).unwrap().is_empty());
        let src = dir.path().join("a.png");
        write_png(&src, 20, 20, false);
        let r = import_image(&root, &src, "figure-1").unwrap();
        let mut expected = vec![r.rel_path, r.thumb_path];
        expected.sort();
        assert_eq!(list_files(&root).unwrap(), expected);
    }

    #[test]
    fn delete_removes_files_and_empty_dirs() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("media");
        let src = dir.path().join("a.png");
        write_png(&src, 50, 50, false);
        let r = import_image(&root, &src, "figure-9").unwrap();
        let n = delete_files(&root, &[r.rel_path.clone(), r.thumb_path.clone(), "figure-9/missing.jpg".into()]).unwrap();
        assert_eq!(n, 2);
        assert!(!root.join("figure-9").exists());
        assert!(delete_files(&root, &["../evil".into()]).is_err());
    }
}
