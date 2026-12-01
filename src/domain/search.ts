import type { FigureFilter } from "./types";

/**
 * Baut aus der Sucheingabe eine FTS5-Anfrage: jedes Wort wird zum Präfix-Term, alle Wörter müssen passen.
 * Sonderzeichen werden entfernt, damit Benutzereingaben die Anfragesyntax nicht beeinflussen können.
 */
export function buildFtsQuery(input: string): string | null {
  const tokens = input
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0)
    .slice(0, 12);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(" ");
}

export function hasActiveFilters(f: FigureFilter): boolean {
  return (
    f.query.trim().length > 0 ||
    f.difficulties.length > 0 ||
    f.categoryIds.length > 0 ||
    f.tagIds.length > 0 ||
    f.favoritesOnly
  );
}
