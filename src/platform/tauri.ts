import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import type { Row, SqlExecutor, SqlStatement, SqlValue } from "@/data/ports";
import type { AppInfo, AppPlatform, BackupManifest, MediaStore, OpenPathOptions, SavePathOptions } from "@/platform/ports";
import type { ImportedMedia } from "@/domain/types";

function errorMessage(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : "Unbekannter Fehler";
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw new Error(errorMessage(e));
  }
}

export class TauriSql implements SqlExecutor {
  query<T extends Row = Row>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return call<T[]>("db_query", { sql, params });
  }
  execute(sql: string, params: SqlValue[] = []): Promise<{ changes: number }> {
    return call("db_execute", { sql, params });
  }
  batch(statements: SqlStatement[]): Promise<void> {
    return call("db_batch", { statements: statements.map((s) => ({ sql: s.sql, params: s.params ?? [] })) });
  }
}

export class TauriPlatform implements AppPlatform, MediaStore {
  private mediaDir: string | null = null;

  async info(): Promise<AppInfo> {
    const info = await call<AppInfo>("app_info");
    this.mediaDir = info.mediaDir;
    return info;
  }
  openDataDir(): Promise<void> {
    return call("open_data_dir");
  }
  pickSavePath(opts: SavePathOptions): Promise<string | null> {
    return call<string | null>("pick_save_path", { ...opts });
  }
  pickOpenPath(opts: OpenPathOptions): Promise<string | null> {
    return call<string | null>("pick_open_path", { ...opts });
  }
  backupCreate(path: string): Promise<BackupManifest> {
    return call("backup_create", { path });
  }
  backupInspect(path: string): Promise<BackupManifest> {
    return call("backup_inspect", { path });
  }
  backupRestore(path: string): Promise<BackupManifest> {
    return call("backup_restore", { path });
  }
  exportWrite(path: string, json: string, mediaRelPaths: string[]): Promise<void> {
    return call("export_write", { path, json, mediaRelPaths });
  }
  exportRead(path: string): Promise<{ json: string; extractDir: string | null }> {
    return call("export_read", { path });
  }
  tmpClear(): Promise<void> {
    return call("tmp_clear");
  }
  pickImage(): Promise<string | null> {
    return call<string | null>("pick_image");
  }
  importImage(sourcePath: string, scope: string): Promise<ImportedMedia> {
    return call<ImportedMedia>("media_import", { sourcePath, scope });
  }
  async deleteFiles(relPaths: string[]): Promise<void> {
    if (relPaths.length > 0) await call<number>("media_delete", { relPaths });
  }
  listFiles(): Promise<string[]> {
    return call<string[]>("media_list");
  }
  urlFor(relPath: string): string {
    if (!this.mediaDir) throw new Error("Medienordner ist noch nicht geladen");
    return convertFileSrc(`${this.mediaDir}\\${relPath.replaceAll("/", "\\")}`);
  }
}
