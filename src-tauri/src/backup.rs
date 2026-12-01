//! Vollständiges Backup (Datenbank + Medien) als ZIP, Prüfung und atomare Wiederherstellung.
//! Ein Backup enthält `pole-position.db` (konsistenter Snapshot), `media/…` und `manifest.json` (SHA-256 je Datei).

use crate::{db, media};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const FORMAT: &str = "pole-position-backup";
const MANIFEST: &str = "manifest.json";
const DB_NAME: &str = "pole-position.db";
const MAX_ENTRIES: usize = 50_000;
const MAX_TOTAL_BYTES: u64 = 4 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ManifestFile {
    pub path: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub format: String,
    pub version: u32,
    pub app_version: String,
    pub schema_version: i64,
    pub created_at: String,
    pub figures: i64,
    pub workflows: i64,
    pub files: Vec<ManifestFile>,
}

// ---- Zeit ---------------------------------------------------------------------------------

fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

pub fn iso_now() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64;
    let (y, m, d) = civil(secs.div_euclid(86_400));
    let rem = secs.rem_euclid(86_400);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, (rem % 3600) / 60, rem % 60)
}

pub fn compact_stamp() -> String {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{}-{}", iso_now().replace([':', '-', 'T', 'Z'], ""), nanos % 1_000_000)
}

// ---- Hilfen -------------------------------------------------------------------------------

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn sha256_file(path: &Path) -> Result<(String, u64), String> {
    let mut f = File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    let mut size = 0u64;
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        size += n as u64;
    }
    Ok((hex(&hasher.finalize()), size))
}

fn options() -> zip::write::SimpleFileOptions {
    zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated)
}

fn add_file<W: Write + std::io::Seek>(zip: &mut zip::ZipWriter<W>, name: &str, path: &Path) -> Result<(), String> {
    zip.start_file(name, options()).map_err(|e| e.to_string())?;
    let mut f = File::open(path).map_err(|e| e.to_string())?;
    std::io::copy(&mut f, zip).map_err(|e| e.to_string())?;
    Ok(())
}

/// Erlaubt nur schlichte relative Pfade (keine absoluten Pfade, kein `..`).
pub fn safe_relative(name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || name.contains('\\') || name.contains(':') {
        return Err(format!("Ungültiger Dateiname im Archiv: {name}"));
    }
    let mut out = PathBuf::new();
    for c in Path::new(name).components() {
        match c {
            Component::Normal(p) => out.push(p),
            _ => return Err(format!("Ungültiger Dateiname im Archiv: {name}")),
        }
    }
    Ok(out)
}

fn count(conn: &Connection, table: &str) -> i64 {
    conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0)).unwrap_or(0)
}

fn schema_version(conn: &Connection) -> i64 {
    conn.query_row("SELECT COALESCE(MAX(version), 0) FROM schema_migrations", [], |r| r.get(0)).unwrap_or(0)
}

// ---- Backup erstellen ---------------------------------------------------------------------

pub fn create(conn: &Connection, data_dir: &Path, target: &Path) -> Result<Manifest, String> {
    let tmp = data_dir.join("tmp");
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let snapshot = tmp.join(format!("snapshot-{}.db", compact_stamp()));
    let snap_sql = snapshot.to_string_lossy().replace('\'', "''");
    conn.execute_batch(&format!("VACUUM INTO '{snap_sql}'")).map_err(|e| format!("Datenbank-Snapshot fehlgeschlagen: {e}"))?;

    let result = (|| {
        let media_root = data_dir.join("media");
        let media_files = media::list_files(&media_root)?;

        let part = PathBuf::from(format!("{}.part", target.to_string_lossy()));
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let file = File::create(&part).map_err(|e| format!("Backup-Datei konnte nicht angelegt werden: {e}"))?;
        let mut zip = zip::ZipWriter::new(file);
        let mut files = Vec::new();

        let (hash, size) = sha256_file(&snapshot)?;
        add_file(&mut zip, DB_NAME, &snapshot)?;
        files.push(ManifestFile { path: DB_NAME.into(), sha256: hash, size });

        for rel in &media_files {
            let src = media::resolve_rel(&media_root, rel)?;
            let name = format!("media/{rel}");
            let (hash, size) = sha256_file(&src)?;
            add_file(&mut zip, &name, &src)?;
            files.push(ManifestFile { path: name, sha256: hash, size });
        }

        let manifest = Manifest {
            format: FORMAT.into(),
            version: 1,
            app_version: env!("CARGO_PKG_VERSION").into(),
            schema_version: schema_version(conn),
            created_at: iso_now(),
            figures: count(conn, "figures"),
            workflows: count(conn, "workflows"),
            files,
        };
        zip.start_file(MANIFEST, options()).map_err(|e| e.to_string())?;
        zip.write_all(serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?.as_bytes())
            .map_err(|e| e.to_string())?;
        zip.finish().map_err(|e| e.to_string())?;
        fs::rename(&part, target).map_err(|e| {
            let _ = fs::remove_file(&part);
            format!("Backup-Datei konnte nicht gespeichert werden: {e}")
        })?;
        Ok(manifest)
    })();
    let _ = fs::remove_file(&snapshot);
    result
}

// ---- Prüfen und entpacken -----------------------------------------------------------------

/// Entpackt ein Backup nach `dest` und prüft Manifest, Dateiliste und SHA-256 jeder Datei.
pub fn extract_verify(zip_path: &Path, dest: &Path) -> Result<Manifest, String> {
    let file = File::open(zip_path).map_err(|_| "Die Backup-Datei konnte nicht geöffnet werden".to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|_| "Die Datei ist kein gültiges pole-position-Backup".to_string())?;
    if archive.len() > MAX_ENTRIES {
        return Err("Das Backup enthält zu viele Dateien".into());
    }

    let manifest: Manifest = {
        let entry = archive.by_name(MANIFEST).map_err(|_| "Im Backup fehlt die Datei manifest.json".to_string())?;
        let mut text = String::new();
        entry.take(5 * 1024 * 1024).read_to_string(&mut text).map_err(|e| e.to_string())?;
        serde_json::from_str(&text).map_err(|_| "Das Manifest des Backups ist beschädigt".to_string())?
    };
    if manifest.format != FORMAT || manifest.version != 1 {
        return Err("Unbekanntes Backup-Format".into());
    }
    if !manifest.files.iter().any(|f| f.path == DB_NAME) {
        return Err("Im Backup fehlt die Datenbank".into());
    }

    let mut expected: std::collections::HashMap<&str, &ManifestFile> = manifest.files.iter().map(|f| (f.path.as_str(), f)).collect();
    let mut total = 0u64;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().map_err(|_| "Ungültiger Dateiname im Archiv".to_string())?.to_string();
        if name == MANIFEST {
            continue;
        }
        let Some(info) = expected.remove(name.as_str()) else {
            return Err(format!("Unerwartete Datei im Backup: {name}"));
        };
        let rel = safe_relative(&name)?;
        if name != DB_NAME && !name.starts_with("media/") {
            return Err(format!("Unerwartete Datei im Backup: {name}"));
        }
        total += entry.size();
        if total > MAX_TOTAL_BYTES {
            return Err("Das Backup ist zu groß".into());
        }
        let out_path = dest.join(&rel);
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut out = File::create(&out_path).map_err(|e| e.to_string())?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 64 * 1024];
        let mut size = 0u64;
        loop {
            let n = entry.read(&mut buf).map_err(|_| format!("Die Datei {name} im Backup ist beschädigt"))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            size += n as u64;
        }
        if hex(&hasher.finalize()) != info.sha256 || size != info.size {
            return Err(format!("Die Datei {name} im Backup ist beschädigt (Prüfsumme stimmt nicht)"));
        }
    }
    if let Some((missing, _)) = expected.iter().next() {
        return Err(format!("Im Backup fehlt die Datei {missing}"));
    }
    Ok(manifest)
}

/// Prüft die entpackte Datenbank: Integrität, Fremdschlüssel, Version; migriert ältere Stände.
fn prepare_database(path: &Path) -> Result<(), String> {
    let mut conn = db::open(path)?;
    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    if integrity != "ok" {
        return Err("Die Datenbank im Backup ist beschädigt".into());
    }
    let violations: i64 = conn
        .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if violations > 0 {
        return Err("Die Datenbank im Backup enthält ungültige Verknüpfungen".into());
    }
    let has_versions: i64 = conn
        .query_row("SELECT COUNT(*) FROM sqlite_master WHERE name = 'schema_migrations'", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if has_versions == 0 {
        return Err("Die Datenbank im Backup ist keine pole-position-Datenbank".into());
    }
    db::migrate(&mut conn, None)?;
    conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;").map_err(|e| e.to_string())?;
    Ok(())
}

/// Prüft ein Backup vollständig, ohne etwas zu verändern.
pub fn inspect(data_dir: &Path, zip_path: &Path) -> Result<Manifest, String> {
    let work = data_dir.join("tmp").join(format!("inspect-{}", compact_stamp()));
    fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let result = extract_verify(zip_path, &work).and_then(|m| {
        let latest = db::MIGRATIONS.last().map(|m| m.0).unwrap_or(0);
        if m.schema_version > latest {
            return Err("Das Backup stammt aus einer neueren Version von pole-position. Bitte die App aktualisieren.".into());
        }
        prepare_database(&work.join(DB_NAME))?;
        Ok(m)
    });
    let _ = fs::remove_dir_all(&work);
    result
}

// ---- Wiederherstellen ---------------------------------------------------------------------

fn move_if_exists(from: &Path, to: &Path) -> Result<(), String> {
    if from.exists() {
        fs::rename(from, to).map_err(|e| format!("{}: {e}", from.display()))?;
    }
    Ok(())
}

/// Stellt ein Backup wieder her. Reihenfolge: prüfen → Sicherheits-Backup des aktuellen Stands → Tausch.
/// Bei jedem Fehler bleibt der bisherige Stand erhalten.
pub fn restore(conn_cell: &Mutex<Connection>, data_dir: &Path, zip_path: &Path) -> Result<Manifest, String> {
    let stamp = compact_stamp();
    let tmp = data_dir.join("tmp");
    let work = tmp.join(format!("restore-{stamp}"));
    let old = tmp.join(format!("old-{stamp}"));
    fs::create_dir_all(&work).map_err(|e| e.to_string())?;

    let outcome = (|| -> Result<Manifest, String> {
        let manifest = extract_verify(zip_path, &work)?;
        let latest = db::MIGRATIONS.last().map(|m| m.0).unwrap_or(0);
        if manifest.schema_version > latest {
            return Err("Das Backup stammt aus einer neueren Version von pole-position. Bitte die App aktualisieren.".into());
        }
        let new_db = work.join(DB_NAME);
        prepare_database(&new_db)?;

        let mut guard = conn_cell.lock().map_err(|_| "Datenbank ist nicht verfügbar".to_string())?;
        let safety = data_dir.join("backups").join(format!("pre-restore-{stamp}.zip"));
        create(&guard, data_dir, &safety).map_err(|e| format!("Sicherheits-Backup des aktuellen Stands fehlgeschlagen: {e}"))?;

        fs::create_dir_all(&old).map_err(|e| e.to_string())?;
        let db_path = data_dir.join(DB_NAME);
        let wal = data_dir.join(format!("{DB_NAME}-wal"));
        let shm = data_dir.join(format!("{DB_NAME}-shm"));
        let media_dir = data_dir.join("media");

        // Verbindung freigeben, damit die Dateien verschoben werden können
        let old_conn = std::mem::replace(&mut *guard, Connection::open_in_memory().map_err(|e| e.to_string())?);
        drop(old_conn);

        let swap = || -> Result<(), String> {
            move_if_exists(&db_path, &old.join(DB_NAME))?;
            move_if_exists(&wal, &old.join(format!("{DB_NAME}-wal")))?;
            move_if_exists(&shm, &old.join(format!("{DB_NAME}-shm")))?;
            move_if_exists(&media_dir, &old.join("media"))?;
            fs::rename(&new_db, &db_path).map_err(|e| e.to_string())?;
            let restored_media = work.join("media");
            if restored_media.exists() {
                fs::rename(&restored_media, &media_dir).map_err(|e| e.to_string())?;
            } else {
                fs::create_dir_all(&media_dir).map_err(|e| e.to_string())?;
            }
            Ok(())
        };

        match swap().and_then(|_| db::open(&db_path)) {
            Ok(conn) => {
                *guard = conn;
                Ok(manifest)
            }
            Err(e) => {
                // Zurückrollen: neue Reste entfernen, alten Stand zurückholen, Verbindung wieder öffnen
                let _ = fs::remove_file(&db_path);
                let _ = fs::remove_file(&wal);
                let _ = fs::remove_file(&shm);
                let _ = fs::remove_dir_all(&media_dir);
                let _ = move_if_exists(&old.join(DB_NAME), &db_path);
                let _ = move_if_exists(&old.join(format!("{DB_NAME}-wal")), &wal);
                let _ = move_if_exists(&old.join(format!("{DB_NAME}-shm")), &shm);
                let _ = move_if_exists(&old.join("media"), &media_dir);
                match db::open(&db_path) {
                    Ok(conn) => *guard = conn,
                    Err(e2) => return Err(format!("Wiederherstellung fehlgeschlagen ({e}); alter Stand konnte nicht geöffnet werden: {e2}")),
                }
                Err(format!("Wiederherstellung fehlgeschlagen, der bisherige Stand wurde beibehalten: {e}"))
            }
        }
    })();

    let _ = fs::remove_dir_all(&work);
    let _ = fs::remove_dir_all(&old);
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Env {
        _dir: tempfile::TempDir,
        data: PathBuf,
        conn: Mutex<Connection>,
    }

    fn env_with_data(name: &str) -> Env {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        fs::create_dir_all(data.join("media").join("figure-1")).unwrap();
        fs::write(data.join("media/figure-1/a.jpg"), b"bild-eins").unwrap();
        let mut conn = db::open(&data.join(DB_NAME)).unwrap();
        db::migrate(&mut conn, None).unwrap();
        conn.execute("INSERT INTO figures (id, name, created_at, updated_at) VALUES ('f1', ?1, 'x', 'x')", [name]).unwrap();
        Env { _dir: dir, data, conn: Mutex::new(conn) }
    }

    #[test]
    fn civil_dates() {
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(19_723), (2024, 1, 1));
        assert!(iso_now().ends_with('Z') && iso_now().len() == 20);
    }

    #[test]
    fn backup_roundtrip_restores_db_and_media() {
        let env = env_with_data("Original");
        let zip = env.data.join("backup.zip");
        let manifest = create(&env.conn.lock().unwrap(), &env.data, &zip).unwrap();
        assert_eq!(manifest.figures, 1);
        assert!(manifest.files.iter().any(|f| f.path == "media/figure-1/a.jpg"));
        assert_eq!(inspect(&env.data, &zip).unwrap().figures, 1);

        // Zustand ändern
        env.conn.lock().unwrap().execute("UPDATE figures SET name = 'Geändert'", []).unwrap();
        env.conn.lock().unwrap().execute("INSERT INTO figures (id, name, created_at, updated_at) VALUES ('f2', 'Neu', 'x', 'x')", []).unwrap();
        fs::write(env.data.join("media/figure-1/b.jpg"), b"zweites").unwrap();
        fs::remove_file(env.data.join("media/figure-1/a.jpg")).unwrap();

        restore(&env.conn, &env.data, &zip).unwrap();

        let conn = env.conn.lock().unwrap();
        let names: Vec<String> = conn.prepare("SELECT name FROM figures ORDER BY id").unwrap().query_map([], |r| r.get(0)).unwrap().flatten().collect();
        assert_eq!(names, vec!["Original"]);
        assert_eq!(fs::read(env.data.join("media/figure-1/a.jpg")).unwrap(), b"bild-eins");
        assert!(!env.data.join("media/figure-1/b.jpg").exists());
        // Sicherheits-Backup des vorherigen Stands existiert
        let safety: Vec<_> = fs::read_dir(env.data.join("backups")).unwrap().flatten().collect();
        assert_eq!(safety.len(), 1);
        let prev = inspect(&env.data, &safety[0].path()).unwrap();
        assert_eq!(prev.figures, 2);
        // Verbindung ist benutzbar (schreiben nach Restore)
        conn.execute("INSERT INTO figures (id, name, created_at, updated_at) VALUES ('f3', 'Danach', 'x', 'x')", []).unwrap();
    }

    #[test]
    fn rejects_tampered_and_invalid_backups_and_keeps_current_state() {
        let env = env_with_data("Original");
        let good = env.data.join("good.zip");
        create(&env.conn.lock().unwrap(), &env.data, &good).unwrap();

        // Manipulierte Mediendatei: gleicher Inhalt im Archiv, aber andere Prüfsumme im Manifest
        let tampered = env.data.join("tampered.zip");
        {
            let mut archive = zip::ZipArchive::new(File::open(&good).unwrap()).unwrap();
            let mut writer = zip::ZipWriter::new(File::create(&tampered).unwrap());
            for i in 0..archive.len() {
                let mut e = archive.by_index(i).unwrap();
                let name = e.name().unwrap().to_string();
                let mut data = Vec::new();
                e.read_to_end(&mut data).unwrap();
                if name == "media/figure-1/a.jpg" {
                    data = b"BOESE".to_vec();
                }
                writer.start_file(name, options()).unwrap();
                writer.write_all(&data).unwrap();
            }
            writer.finish().unwrap();
        }
        let err = restore(&env.conn, &env.data, &tampered).unwrap_err();
        assert!(err.contains("beschädigt"), "{err}");

        let garbage = env.data.join("garbage.zip");
        fs::write(&garbage, b"das ist kein zip").unwrap();
        assert!(restore(&env.conn, &env.data, &garbage).is_err());
        assert!(inspect(&env.data, &env.data.join("fehlt.zip")).is_err());

        // aktueller Stand unverändert und nutzbar
        let n: i64 = env.conn.lock().unwrap().query_row("SELECT COUNT(*) FROM figures", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
        assert_eq!(fs::read(env.data.join("media/figure-1/a.jpg")).unwrap(), b"bild-eins");
    }

    #[test]
    fn rejects_path_traversal_entries() {
        let env = env_with_data("Original");
        let evil = env.data.join("evil.zip");
        {
            let mut w = zip::ZipWriter::new(File::create(&evil).unwrap());
            let manifest = Manifest {
                format: FORMAT.into(),
                version: 1,
                app_version: "x".into(),
                schema_version: 1,
                created_at: iso_now(),
                figures: 0,
                workflows: 0,
                files: vec![
                    ManifestFile { path: DB_NAME.into(), sha256: "0".into(), size: 0 },
                    ManifestFile { path: "media/../../evil.txt".into(), sha256: "0".into(), size: 0 },
                ],
            };
            w.start_file(MANIFEST, options()).unwrap();
            w.write_all(serde_json::to_string(&manifest).unwrap().as_bytes()).unwrap();
            w.start_file(DB_NAME, options()).unwrap();
            w.start_file("media/../../evil.txt", options()).unwrap();
            w.write_all(b"x").unwrap();
            w.finish().unwrap();
        }
        assert!(restore(&env.conn, &env.data, &evil).is_err());
        assert!(!env.data.parent().unwrap().join("evil.txt").exists());
    }

    #[test]
    fn restore_migrates_older_schema_backups() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        fs::create_dir_all(data.join("media")).unwrap();
        // „altes“ Backup: nur Migration 1
        let old_db = dir.path().join("old.db");
        {
            let c = db::open(&old_db).unwrap();
            c.execute_batch(db::MIGRATIONS[0].2).unwrap();
            c.execute_batch("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT; INSERT INTO schema_migrations VALUES (1, '0001_init', 'x');").unwrap();
            c.execute("INSERT INTO figures (id, name, created_at, updated_at) VALUES ('alt', 'Alte Figur', 'x', 'x')", []).unwrap();
            c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;").unwrap();
        }
        let zip_path = dir.path().join("old.zip");
        {
            let mut w = zip::ZipWriter::new(File::create(&zip_path).unwrap());
            let (hash, size) = sha256_file(&old_db).unwrap();
            add_file(&mut w, DB_NAME, &old_db).unwrap();
            let m = Manifest {
                format: FORMAT.into(),
                version: 1,
                app_version: "0.1.0".into(),
                schema_version: 1,
                created_at: iso_now(),
                figures: 1,
                workflows: 0,
                files: vec![ManifestFile { path: DB_NAME.into(), sha256: hash, size }],
            };
            w.start_file(MANIFEST, options()).unwrap();
            w.write_all(serde_json::to_string(&m).unwrap().as_bytes()).unwrap();
            w.finish().unwrap();
        }
        let mut conn = db::open(&data.join(DB_NAME)).unwrap();
        db::migrate(&mut conn, None).unwrap();
        let cell = Mutex::new(conn);
        restore(&cell, &data, &zip_path).unwrap();
        let c = cell.lock().unwrap();
        let v: i64 = c.query_row("SELECT MAX(version) FROM schema_migrations", [], |r| r.get(0)).unwrap();
        assert_eq!(v, db::MIGRATIONS.last().unwrap().0);
        let n: i64 = c.query_row("SELECT COUNT(*) FROM workflows", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        let name: String = c.query_row("SELECT name FROM figures", [], |r| r.get(0)).unwrap();
        assert_eq!(name, "Alte Figur");
    }
}
