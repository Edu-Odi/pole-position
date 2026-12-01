import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Row, SqlExecutor, SqlStatement, SqlValue } from "@/data/ports";
import type { ImportedMedia } from "@/domain/types";
import type { MediaStore } from "@/platform/ports";
import { FigureService } from "@/services/figureService";
import { WorkflowService } from "@/services/workflowService";

const MIGRATIONS_DIR = path.resolve(__dirname, "../src/data/migrations");

const cleanups: Array<() => void> = [];
export function cleanupTestResources(): void {
  while (cleanups.length) {
    try {
      cleanups.pop()!();
    } catch {
      /* Datei evtl. noch gesperrt */
    }
  }
}

const bind = (params: SqlValue[] = []) => params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p));

/** Gleiche Semantik wie der Rust-Executor: FK aktiv, Batches atomar. */
export class BetterSqliteExecutor implements SqlExecutor {
  constructor(readonly raw: Database.Database) {}

  async query<T extends Row = Row>(sql: string, params?: SqlValue[]): Promise<T[]> {
    return this.raw.prepare(sql).all(...bind(params)) as T[];
  }
  async execute(sql: string, params?: SqlValue[]): Promise<{ changes: number }> {
    return { changes: this.raw.prepare(sql).run(...bind(params)).changes };
  }
  async batch(statements: SqlStatement[]): Promise<void> {
    const run = this.raw.transaction((list: SqlStatement[]) => {
      for (const s of list) this.raw.prepare(s.sql).run(...bind(s.params));
    });
    run(statements);
  }
}

export function openDb(file: string): BetterSqliteExecutor {
  const raw = new Database(file);
  raw.pragma("foreign_keys = ON");
  raw.pragma("journal_mode = WAL");
  const exists = raw.prepare("SELECT name FROM sqlite_master WHERE name = 'schema_migrations'").get();
  if (!exists) {
    raw.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT");
  }
  const applied = new Set(raw.prepare("SELECT version FROM schema_migrations").all().map((r) => (r as { version: number }).version));
  for (const file of fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    const version = Number.parseInt(file.slice(0, 4), 10);
    if (applied.has(version)) continue;
    raw.exec("BEGIN");
    raw.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
    raw.prepare("INSERT INTO schema_migrations VALUES (?, ?, datetime('now'))").run(version, file);
    raw.exec("COMMIT");
  }
  cleanups.push(() => raw.close());
  return new BetterSqliteExecutor(raw);
}

export function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pole-position-test-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Dateisystem-basierter Ersatz für den Rust-Medienimport (ohne Bildverarbeitung). */
export class FakeMediaStore implements MediaStore {
  constructor(readonly root: string) {}

  async pickImage(): Promise<string | null> {
    return null;
  }
  async importImage(sourcePath: string, scope: string): Promise<ImportedMedia> {
    const bytes = fs.readFileSync(sourcePath);
    const sha = createHash("sha256").update(bytes).digest("hex");
    const dir = path.join(this.root, scope);
    fs.mkdirSync(dir, { recursive: true });
    const main = `${scope}/${sha.slice(0, 24)}.png`;
    const thumb = `${scope}/${sha.slice(0, 24)}_thumb.png`;
    fs.writeFileSync(path.join(this.root, main), bytes);
    fs.writeFileSync(path.join(this.root, thumb), bytes);
    return { relPath: main, thumbPath: thumb, sha256: sha, width: 100, height: 100 };
  }
  async deleteFiles(relPaths: string[]): Promise<void> {
    for (const rel of relPaths) fs.rmSync(path.join(this.root, rel), { force: true });
  }
  async listFiles(): Promise<string[]> {
    if (!fs.existsSync(this.root)) return [];
    return fs.readdirSync(this.root).flatMap((scope) => fs.readdirSync(path.join(this.root, scope)).map((f) => `${scope}/${f}`));
  }
  urlFor(relPath: string): string {
    return path.join(this.root, relPath);
  }
  exists(relPath: string): boolean {
    return fs.existsSync(path.join(this.root, relPath));
  }
}

export function createTestEnv(dir = tempDir()) {
  const db = openDb(path.join(dir, "test.db"));
  const media = new FakeMediaStore(path.join(dir, "media"));
  const service = new FigureService(db, media);
  const planner = new WorkflowService(db);
  return { dir, db, media, service, planner };
}

export function writeImage(dir: string, name: string, content = name): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `PNG-${content}`);
  return file;
}
