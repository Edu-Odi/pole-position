import type { ImportedMedia } from "@/domain/types";

/** Lokale Dateiverwaltung (Bilder). Implementierung: Tauri/Rust; in Tests ein Fake. */
export interface MediaStore {
  /** Öffnet den Datei-Dialog. `null`, wenn die Benutzerin abbricht. */
  pickImage(): Promise<string | null>;
  importImage(sourcePath: string, scope: string): Promise<ImportedMedia>;
  deleteFiles(relPaths: string[]): Promise<void>;
  /** Alle Mediendateien als relative Pfade. */
  listFiles(): Promise<string[]>;
  /** Anzeige-URL für einen relativen Medienpfad. */
  urlFor(relPath: string): string;
}

export interface AppInfo {
  dataDir: string;
  mediaDir: string;
  dbPath: string;
  backupsDir: string;
}

export interface BackupManifest {
  format: string;
  version: number;
  appVersion: string;
  schemaVersion: number;
  createdAt: string;
  figures: number;
  workflows: number;
  files: Array<{ path: string; sha256: string; size: number }>;
}

export interface SavePathOptions {
  title: string;
  defaultName: string;
  filterName: string;
  extensions: string[];
}

export interface OpenPathOptions {
  title: string;
  filterName: string;
  extensions: string[];
}

export interface AppPlatform {
  info(): Promise<AppInfo>;
  openDataDir(): Promise<void>;
  /** Datei-Dialoge: nur auf ausdrückliche Benutzeraktion. `null`, wenn die Benutzerin abbricht. */
  pickSavePath(opts: SavePathOptions): Promise<string | null>;
  pickOpenPath(opts: OpenPathOptions): Promise<string | null>;
  backupCreate(path: string): Promise<BackupManifest>;
  /** Prüft ein Backup vollständig, ohne etwas zu verändern. */
  backupInspect(path: string): Promise<BackupManifest>;
  backupRestore(path: string): Promise<BackupManifest>;
  exportWrite(path: string, json: string, mediaRelPaths: string[]): Promise<void>;
  exportRead(path: string): Promise<{ json: string; extractDir: string | null }>;
  tmpClear(): Promise<void>;
}
