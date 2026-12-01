//! SQLite-Zugriff: eine Verbindung hinter einem Mutex, Fremdschlüssel aktiv, WAL,
//! eingebettete Vorwärts-Migrationen und atomare Batches.

use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde::Deserialize;
use serde_json::{Map, Number, Value as Json};
use std::path::Path;

/// (Version, Name, SQL). Die SQL-Dateien werden auch von den TypeScript-Tests verwendet.
pub const MIGRATIONS: &[(i64, &str, &str)] = &[
    (1, "0001_init", include_str!("../../src/data/migrations/0001_init.sql")),
    (2, "0002_workflows", include_str!("../../src/data/migrations/0002_workflows.sql")),
];

#[derive(Debug, Deserialize)]
pub struct Statement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Json>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecResult {
    pub changes: usize,
}

pub fn open(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| format!("Datenbank konnte nicht geöffnet werden: {e}"))?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;",
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

fn applied_version(conn: &Connection) -> Result<i64, String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
           version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL
         ) STRICT;",
    )
    .map_err(|e| e.to_string())?;
    conn.query_row("SELECT COALESCE(MAX(version), 0) FROM schema_migrations", [], |r| r.get(0))
        .map_err(|e| e.to_string())
}

/// Wendet fehlende Migrationen an. Vor Änderungen an einer bestehenden Datenbank
/// wird ein Backup nach `backup_dir` geschrieben. Jede Migration läuft in einer Transaktion.
pub fn migrate(conn: &mut Connection, backup_dir: Option<&Path>) -> Result<Vec<String>, String> {
    let current = applied_version(conn)?;
    let latest = MIGRATIONS.last().map(|m| m.0).unwrap_or(0);
    if current > latest {
        return Err(format!(
            "Die Datenbank (Version {current}) ist neuer als diese App (Version {latest}). Bitte die App aktualisieren."
        ));
    }
    let pending: Vec<_> = MIGRATIONS.iter().filter(|m| m.0 > current).collect();
    if pending.is_empty() {
        return Ok(vec![]);
    }
    if current > 0 {
        if let Some(dir) = backup_dir {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            let target = dir.join(format!("pre-migration-v{current}-{}.db", timestamp()));
            let target_str = target.to_string_lossy().replace('\'', "''");
            conn.execute_batch(&format!("VACUUM INTO '{target_str}'"))
                .map_err(|e| format!("Backup vor der Migration fehlgeschlagen: {e}"))?;
        }
    }
    let mut applied = vec![];
    for (version, name, sql) in pending {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute_batch(sql).map_err(|e| format!("Migration {name} fehlgeschlagen: {e}"))?;
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
            rusqlite::params![version, name],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        applied.push((*name).to_string());
    }
    Ok(applied)
}

fn timestamp() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    secs.to_string()
}

fn to_sql(v: &Json) -> Result<SqlValue, String> {
    Ok(match v {
        Json::Null => SqlValue::Null,
        Json::Bool(b) => SqlValue::Integer(*b as i64),
        Json::Number(n) => {
            if let Some(i) = n.as_i64() {
                SqlValue::Integer(i)
            } else if let Some(f) = n.as_f64() {
                SqlValue::Real(f)
            } else {
                return Err("Ungültige Zahl".into());
            }
        }
        Json::String(s) => SqlValue::Text(s.clone()),
        _ => return Err("Parameter müssen null, Zahl, Text oder Boolean sein".into()),
    })
}

fn bind(params: &[Json]) -> Result<Vec<SqlValue>, String> {
    params.iter().map(to_sql).collect()
}

pub fn query(conn: &Connection, sql: &str, params: &[Json]) -> Result<Vec<Json>, String> {
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let names: Vec<String> = stmt.column_names().map(|s| s.to_string()).collect();
    let values = bind(params)?;
    let mut rows = stmt.query(params_from_iter(values.iter())).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut obj = Map::with_capacity(names.len());
        for (i, name) in names.iter().enumerate() {
            let v = match row.get_ref(i).map_err(|e| e.to_string())? {
                ValueRef::Null => Json::Null,
                ValueRef::Integer(n) => Json::Number(n.into()),
                ValueRef::Real(f) => Number::from_f64(f).map(Json::Number).unwrap_or(Json::Null),
                ValueRef::Text(t) => Json::String(String::from_utf8_lossy(t).into_owned()),
                ValueRef::Blob(_) => Json::Null,
            };
            obj.insert(name.clone(), v);
        }
        out.push(Json::Object(obj));
    }
    Ok(out)
}

pub fn execute(conn: &Connection, sql: &str, params: &[Json]) -> Result<ExecResult, String> {
    let values = bind(params)?;
    let changes = conn
        .execute(sql, params_from_iter(values.iter()))
        .map_err(|e| e.to_string())?;
    Ok(ExecResult { changes })
}

/// Führt alle Statements in einer Transaktion aus; bei einem Fehler wird nichts übernommen.
pub fn batch(conn: &mut Connection, statements: &[Statement]) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for s in statements {
        let values = bind(&s.params)?;
        tx.execute(&s.sql, params_from_iter(values.iter()))
            .map_err(|e| format!("{e} (SQL: {})", s.sql.chars().take(80).collect::<String>()))?;
    }
    tx.commit().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_db() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.db");
        (dir, path)
    }

    #[test]
    fn migrates_and_seeds_categories() {
        let (_d, path) = temp_db();
        let mut conn = open(&path).unwrap();
        let applied = migrate(&mut conn, None).unwrap();
        assert_eq!(applied, vec!["0001_init", "0002_workflows"]);
        let rows = query(&conn, "SELECT name FROM categories ORDER BY sort_order", &[]).unwrap();
        assert_eq!(rows.len(), 10);
        assert_eq!(rows[0]["name"], "Flow");
        assert!(migrate(&mut conn, None).unwrap().is_empty());
    }

    #[test]
    fn data_survives_reopen() {
        let (_d, path) = temp_db();
        {
            let mut conn = open(&path).unwrap();
            migrate(&mut conn, None).unwrap();
            execute(
                &conn,
                "INSERT INTO figures (id, name, created_at, updated_at) VALUES (?1, ?2, 'x', 'x')",
                &[json!("f1"), json!("Ballerina")],
            )
            .unwrap();
        }
        let mut conn = open(&path).unwrap();
        assert!(migrate(&mut conn, None).unwrap().is_empty());
        let rows = query(&conn, "SELECT name FROM figures", &[]).unwrap();
        assert_eq!(rows[0]["name"], "Ballerina");
    }

    #[test]
    fn batch_is_atomic_and_foreign_keys_enforced() {
        let (_d, path) = temp_db();
        let mut conn = open(&path).unwrap();
        migrate(&mut conn, None).unwrap();
        let stmts = vec![
            Statement {
                sql: "INSERT INTO figures (id, name, created_at, updated_at) VALUES ('a', 'A', 'x', 'x')".into(),
                params: vec![],
            },
            Statement {
                sql: "INSERT INTO favorites (figure_id, created_at) VALUES ('missing', 'x')".into(),
                params: vec![],
            },
        ];
        assert!(batch(&mut conn, &stmts).is_err());
        let rows = query(&conn, "SELECT COUNT(*) AS n FROM figures", &[]).unwrap();
        assert_eq!(rows[0]["n"], 0);
    }

    #[test]
    fn existing_database_is_backed_up_before_migrating() {
        let (dir, path) = temp_db();
        let mut conn = open(&path).unwrap();
        applied_version(&conn).unwrap();
        conn.execute_batch(MIGRATIONS[0].2).unwrap();
        conn.execute("INSERT INTO schema_migrations VALUES (1, '0001_init', 'x')", []).unwrap();
        conn.execute(
            "INSERT INTO figures (id, name, created_at, updated_at) VALUES ('f1', 'Alt', 'x', 'x')",
            [],
        )
        .unwrap();
        let backups = dir.path().join("backups");
        let applied = migrate(&mut conn, Some(&backups)).unwrap();
        assert_eq!(applied, vec!["0002_workflows"]);
        let files: Vec<_> = std::fs::read_dir(&backups).unwrap().flatten().collect();
        assert_eq!(files.len(), 1);
        let backup = Connection::open(files[0].path()).unwrap();
        let n: i64 = backup.query_row("SELECT COUNT(*) FROM figures", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
        let has_workflows: i64 = backup
            .query_row("SELECT COUNT(*) FROM sqlite_master WHERE name = 'workflows'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(has_workflows, 0);
    }

    #[test]
    fn rejects_newer_database() {
        let (_d, path) = temp_db();
        let mut conn = open(&path).unwrap();
        migrate(&mut conn, None).unwrap();
        conn.execute("INSERT INTO schema_migrations VALUES (99, 'future', 'x')", []).unwrap();
        assert!(migrate(&mut conn, None).unwrap_err().contains("neuer"));
    }
}
