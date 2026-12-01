import type { SqlExecutor } from "../ports";
import { ValidationError } from "@/domain/schemas";
import type { Category, CategoryWithCount, TagWithCount } from "@/domain/types";
import { ftsReindex } from "./figureRepository";

export interface CategoryInput {
  name: string;
  description: string;
  color: string;
  icon: string | null;
}

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function validate(input: CategoryInput): CategoryInput {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) throw new ValidationError("Bitte einen Namen eingeben", "name");
  if (name.length > 60) throw new ValidationError("Der Name darf höchstens 60 Zeichen lang sein", "name");
  if (!COLOR_RE.test(input.color)) throw new ValidationError("Bitte eine gültige Farbe wählen", "color");
  if (input.description.length > 500) throw new ValidationError("Maximal 500 Zeichen", "description");
  return { name, description: input.description.trim(), color: input.color.toLowerCase(), icon: input.icon || null };
}

function toCategory(r: Record<string, unknown>): CategoryWithCount {
  return {
    id: r.id as string,
    name: r.name as string,
    description: r.description as string,
    color: r.color as string,
    icon: (r.icon as string | null) ?? null,
    sortOrder: r.sort_order as number,
    isSystem: r.is_system === 1,
    figureCount: (r.figure_count as number | undefined) ?? 0,
  };
}

export class CategoryRepository {
  constructor(private readonly db: SqlExecutor) {}

  async list(): Promise<CategoryWithCount[]> {
    const rows = await this.db.query(
      `SELECT c.*, (SELECT COUNT(*) FROM figure_categories fc WHERE fc.category_id = c.id) AS figure_count
       FROM categories c ORDER BY c.sort_order, c.name COLLATE NOCASE`,
    );
    return rows.map(toCategory);
  }

  async get(id: string): Promise<Category | null> {
    const rows = await this.db.query("SELECT * FROM categories WHERE id = ?", [id]);
    return rows[0] ? toCategory(rows[0]) : null;
  }

  private async assertNameFree(name: string, exceptId?: string): Promise<void> {
    const rows = await this.db.query("SELECT id FROM categories WHERE name = ?", [name]);
    if (rows[0] && rows[0].id !== exceptId) {
      throw new ValidationError("Eine Kategorie mit diesem Namen existiert bereits", "name");
    }
  }

  async create(input: CategoryInput, now = new Date().toISOString()): Promise<string> {
    const c = validate(input);
    await this.assertNameFree(c.name);
    const id = crypto.randomUUID();
    await this.db.execute(
      `INSERT INTO categories (id, name, description, color, icon, sort_order, is_system, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories), 0, ?, ?)`,
      [id, c.name, c.description, c.color, c.icon, now, now],
    );
    return id;
  }

  async update(id: string, input: CategoryInput, now = new Date().toISOString()): Promise<void> {
    const c = validate(input);
    await this.assertNameFree(c.name, id);
    await this.db.batch([
      {
        sql: "UPDATE categories SET name = ?, description = ?, color = ?, icon = ?, updated_at = ? WHERE id = ?",
        params: [c.name, c.description, c.color, c.icon, now, id],
      },
      ...ftsReindex("SELECT figure_id FROM figure_categories WHERE category_id = ?", [id]),
    ]);
  }

  /** Entfernt die Kategorie; betroffene Figuren verlieren nur die Zuordnung. */
  async delete(id: string): Promise<void> {
    const affected = await this.db.query("SELECT figure_id FROM figure_categories WHERE category_id = ?", [id]);
    const ids = affected.map((r) => r.figure_id as string);
    await this.db.batch([
      { sql: "DELETE FROM categories WHERE id = ?", params: [id] },
      ...(ids.length
        ? ftsReindex(`SELECT value FROM json_each(?)`, [JSON.stringify(ids)])
        : []),
    ]);
  }
}

export class TagRepository {
  constructor(private readonly db: SqlExecutor) {}

  async list(): Promise<TagWithCount[]> {
    const rows = await this.db.query(
      `SELECT t.id, t.name, (SELECT COUNT(*) FROM figure_tags ft WHERE ft.tag_id = t.id) AS figure_count
       FROM tags t ORDER BY t.name COLLATE NOCASE`,
    );
    return rows.map((r) => ({ id: r.id as string, name: r.name as string, figureCount: r.figure_count as number }));
  }
}

export class SettingsRepository {
  constructor(private readonly db: SqlExecutor) {}

  async get<T>(key: string): Promise<T | null> {
    const rows = await this.db.query("SELECT value FROM app_settings WHERE key = ?", [key]);
    return rows[0] ? (JSON.parse(rows[0].value as string) as T) : null;
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.db.execute(
      "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      [key, JSON.stringify(value)],
    );
  }

  async remove(key: string): Promise<void> {
    await this.db.execute("DELETE FROM app_settings WHERE key = ?", [key]);
  }
}
