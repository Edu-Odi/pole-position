export type SqlValue = string | number | boolean | null;
export type Row = Record<string, unknown>;

export interface SqlStatement {
  sql: string;
  params?: SqlValue[];
}

/** Zugriff auf SQLite. Implementierungen: Tauri (Rust/rusqlite) und better-sqlite3 (Tests). */
export interface SqlExecutor {
  query<T extends Row = Row>(sql: string, params?: SqlValue[]): Promise<T[]>;
  execute(sql: string, params?: SqlValue[]): Promise<{ changes: number }>;
  /** Alle Statements atomar in einer Transaktion. */
  batch(statements: SqlStatement[]): Promise<void>;
}
