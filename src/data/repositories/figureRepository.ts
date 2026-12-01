import type { Row, SqlExecutor, SqlStatement, SqlValue } from "../ports";
import { buildFtsQuery } from "@/domain/search";
import { ValidationError } from "@/domain/schemas";
import type { SuggestionFigure, SuggestionRelation } from "@/domain/recommendation";
import {
  EMPTY_FILTER,
  CategoryRef,
  ContentStatus,
  DeleteImpact,
  Difficulty,
  Figure,
  FigureFilter,
  FigureInput,
  FigureRef,
  FigureRelations,
  FigureSummary,
  FigureType,
  MediaChange,
  MediaRef,
  RelationEntry,
  RelationInput,
} from "@/domain/types";

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/** Statements, die den Volltextindex für die Figuren einer Teilmenge neu aufbauen. */
export function ftsReindex(idSubquery: string, params: SqlValue[]): SqlStatement[] {
  return [
    {
      sql: `DELETE FROM figures_fts WHERE rowid IN (SELECT rowid FROM figures WHERE id IN (${idSubquery}))`,
      params,
    },
    {
      sql: `INSERT INTO figures_fts (rowid, figure_id, name, aliases, description, tags, categories)
            SELECT f.rowid, f.id, f.name,
              COALESCE((SELECT group_concat(a.alias, ' ') FROM figure_aliases a WHERE a.figure_id = f.id), ''),
              f.description,
              COALESCE((SELECT group_concat(t.name, ' ') FROM figure_tags ft JOIN tags t ON t.id = ft.tag_id
                        WHERE ft.figure_id = f.id), ''),
              COALESCE((SELECT group_concat(c.name, ' ') FROM figure_categories fc JOIN categories c ON c.id = fc.category_id
                        WHERE fc.figure_id = f.id), '')
            FROM figures f WHERE f.id IN (${idSubquery})`,
      params,
    },
  ];
}

interface CategoryJson {
  id: string;
  name: string;
  color: string;
  icon: string | null;
  isPrimary: number;
  sortOrder: number;
}

function parseCategories(json: unknown): CategoryRef[] {
  if (typeof json !== "string") return [];
  const list = JSON.parse(json) as CategoryJson[];
  return list
    .sort((a, b) => b.isPrimary - a.isPrimary || a.sortOrder - b.sortOrder)
    .map((c) => ({ id: c.id, name: c.name, color: c.color, icon: c.icon, isPrimary: c.isPrimary === 1 }));
}

function parseTags(json: unknown): string[] {
  if (typeof json !== "string") return [];
  return (JSON.parse(json) as Array<string | null>)
    .filter((t): t is string => typeof t === "string")
    .sort((a, b) => a.localeCompare(b, "de"));
}

const CATEGORIES_JSON = `(SELECT json_group_array(json_object('id', c.id, 'name', c.name, 'color', c.color, 'icon', c.icon,
    'isPrimary', fc.is_primary, 'sortOrder', c.sort_order))
  FROM figure_categories fc JOIN categories c ON c.id = fc.category_id WHERE fc.figure_id = f.id)`;
const TAGS_JSON = `(SELECT json_group_array(t.name) FROM figure_tags ft JOIN tags t ON t.id = ft.tag_id WHERE ft.figure_id = f.id)`;

function toSummary(r: Row): FigureSummary {
  const categories = parseCategories(r.categories_json);
  return {
    id: r.id as string,
    name: r.name as string,
    description: r.description as string,
    difficulty: r.difficulty as Difficulty,
    figureType: r.figure_type as FigureType,
    contentStatus: r.content_status as ContentStatus,
    isFavorite: r.is_favorite === 1,
    thumbPath: (r.thumb_path as string | null) ?? null,
    categories,
    primaryCategory: categories.find((c) => c.isPrimary) ?? categories[0] ?? null,
    tags: parseTags(r.tags_json),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

export class FigureRepository {
  constructor(private readonly db: SqlExecutor) {}

  async list(filter: FigureFilter): Promise<FigureSummary[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];

    const fts = buildFtsQuery(filter.query);
    if (fts) {
      where.push("f.rowid IN (SELECT rowid FROM figures_fts WHERE figures_fts MATCH ?)");
      params.push(fts);
    }
    if (filter.difficulties.length > 0) {
      where.push(`f.difficulty IN (${placeholders(filter.difficulties.length)})`);
      params.push(...filter.difficulties);
    }
    if (filter.categoryIds.length > 0) {
      where.push(
        `EXISTS (SELECT 1 FROM figure_categories x WHERE x.figure_id = f.id AND x.category_id IN (${placeholders(filter.categoryIds.length)}))`,
      );
      params.push(...filter.categoryIds);
    }
    if (filter.tagIds.length > 0) {
      where.push(
        `EXISTS (SELECT 1 FROM figure_tags x WHERE x.figure_id = f.id AND x.tag_id IN (${placeholders(filter.tagIds.length)}))`,
      );
      params.push(...filter.tagIds);
    }
    if (filter.favoritesOnly) where.push("fav.figure_id IS NOT NULL");

    const dir = filter.direction === "desc" ? "DESC" : "ASC";
    const order =
      filter.sort === "difficulty"
        ? `f.difficulty ${dir}, f.name COLLATE NOCASE ASC`
        : filter.sort === "updated"
          ? `f.updated_at ${dir}, f.name COLLATE NOCASE ASC`
          : `f.name COLLATE NOCASE ${dir}`;

    const rows = await this.db.query(
      `SELECT f.id, f.name, f.description, f.difficulty, f.figure_type, f.content_status, f.created_at, f.updated_at,
              (fav.figure_id IS NOT NULL) AS is_favorite, m.thumb_path AS thumb_path,
              ${CATEGORIES_JSON} AS categories_json, ${TAGS_JSON} AS tags_json
       FROM figures f
       LEFT JOIN favorites fav ON fav.figure_id = f.id
       LEFT JOIN figure_media m ON m.figure_id = f.id AND m.kind = 'illustration'
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY ${order}`,
      params,
    );
    return rows.map(toSummary);
  }

  async count(): Promise<number> {
    const rows = await this.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM figures");
    return rows[0]?.n ?? 0;
  }

  /** Anzahl Figuren je Schwierigkeitsgrad (Index 0 = Level 1). */
  async difficultyDistribution(): Promise<number[]> {
    const rows = await this.db.query<{ d: number; n: number }>("SELECT difficulty AS d, COUNT(*) AS n FROM figures GROUP BY difficulty");
    const out = [0, 0, 0, 0, 0];
    for (const r of rows) out[r.d - 1] = r.n;
    return out;
  }

  async listRefs(): Promise<FigureRef[]> {
    const rows = await this.db.query("SELECT id, name, difficulty FROM figures ORDER BY name COLLATE NOCASE");
    return rows.map((r) => ({ id: r.id as string, name: r.name as string, difficulty: r.difficulty as Difficulty }));
  }

  async exists(id: string): Promise<boolean> {
    return (await this.db.query("SELECT 1 AS x FROM figures WHERE id = ?", [id])).length > 0;
  }

  async findIdBySourceKey(sourceKey: string): Promise<string | null> {
    const rows = await this.db.query("SELECT id FROM figures WHERE source_key = ?", [sourceKey]);
    return (rows[0]?.id as string | undefined) ?? null;
  }

  async get(id: string): Promise<Figure | null> {
    const rows = await this.db.query(
      `SELECT f.*, (fav.figure_id IS NOT NULL) AS is_favorite, ${CATEGORIES_JSON} AS categories_json, ${TAGS_JSON} AS tags_json
       FROM figures f LEFT JOIN favorites fav ON fav.figure_id = f.id WHERE f.id = ?`,
      [id],
    );
    const r = rows[0];
    if (!r) return null;

    const [aliases, items, prereqs, relRows, media, requiredBy] = await Promise.all([
      this.db.query("SELECT alias FROM figure_aliases WHERE figure_id = ? ORDER BY alias COLLATE NOCASE", [id]),
      this.db.query("SELECT kind, text FROM figure_items WHERE figure_id = ? ORDER BY kind, position", [id]),
      this.db.query(
        `SELECT p.kind, p.text, p.required_figure_id, f.name AS req_name, f.difficulty AS req_difficulty
         FROM figure_prerequisites p LEFT JOIN figures f ON f.id = p.required_figure_id
         WHERE p.figure_id = ? ORDER BY p.kind, p.position`,
        [id],
      ),
      this.db.query(
        `SELECT r.relation_type, r.from_figure_id, r.to_figure_id, r.description, r.reason,
                ff.name AS from_name, ff.difficulty AS from_difficulty, tf.name AS to_name, tf.difficulty AS to_difficulty
         FROM figure_relations r
         JOIN figures ff ON ff.id = r.from_figure_id JOIN figures tf ON tf.id = r.to_figure_id
         WHERE r.from_figure_id = ? OR r.to_figure_id = ?
         ORDER BY CASE WHEN r.from_figure_id = ? THEN tf.name ELSE ff.name END COLLATE NOCASE`,
        [id, id, id],
      ),
      this.db.query("SELECT id, kind, rel_path, thumb_path, sha256, width, height FROM figure_media WHERE figure_id = ?", [id]),
      this.db.query(
        `SELECT f.id, f.name, f.difficulty FROM figure_prerequisites p JOIN figures f ON f.id = p.figure_id
         WHERE p.required_figure_id = ? AND p.kind = 'figure' ORDER BY f.name COLLATE NOCASE`,
        [id],
      ),
    ]);

    const itemsOf = (kind: string) => items.filter((i) => i.kind === kind).map((i) => i.text as string);
    const relations: FigureRelations = { predecessors: [], successors: [], discouraged: [], alternatives: [] };
    for (const rel of relRows) {
      const outgoing = rel.from_figure_id === id;
      const type = rel.relation_type as string;
      const entry: RelationEntry = {
        figureId: (outgoing ? rel.to_figure_id : rel.from_figure_id) as string,
        name: (outgoing ? rel.to_name : rel.from_name) as string,
        difficulty: (outgoing ? rel.to_difficulty : rel.from_difficulty) as Difficulty,
        description: rel.description as string,
        reason: rel.reason as string,
      };
      if (type === "recommended_successor") (outgoing ? relations.successors : relations.predecessors).push(entry);
      else if (type === "discouraged_successor" && outgoing) relations.discouraged.push(entry);
      else if (type === "alternative") relations.alternatives.push(entry);
    }

    const mediaOf = (kind: string): MediaRef | null => {
      const m = media.find((x) => x.kind === kind);
      return m
        ? {
            id: m.id as string,
            relPath: m.rel_path as string,
            thumbPath: m.thumb_path as string,
            sha256: m.sha256 as string,
            width: m.width as number,
            height: m.height as number,
          }
        : null;
    };

    const categories = parseCategories(r.categories_json);
    return {
      id: r.id as string,
      name: r.name as string,
      description: r.description as string,
      difficulty: r.difficulty as Difficulty,
      figureType: r.figure_type as FigureType,
      contentStatus: r.content_status as ContentStatus,
      execution: r.execution as string,
      videoUrl: (r.video_url as string | null) ?? "",
      aliases: aliases.map((a) => a.alias as string),
      categories,
      primaryCategory: categories.find((c) => c.isPrimary) ?? categories[0] ?? null,
      tags: parseTags(r.tags_json),
      isFavorite: r.is_favorite === 1,
      dos: itemsOf("do"),
      donts: itemsOf("dont"),
      safety: itemsOf("safety"),
      mistakes: itemsOf("mistake"),
      tips: itemsOf("tip"),
      prerequisiteFigures: prereqs
        .filter((p) => p.kind === "figure")
        .map((p) => ({
          id: p.required_figure_id as string,
          name: p.req_name as string,
          difficulty: p.req_difficulty as Difficulty,
        })),
      grips: prereqs.filter((p) => p.kind === "grip").map((p) => p.text as string),
      skills: prereqs.filter((p) => p.kind === "skill").map((p) => p.text as string),
      relations,
      requiredBy: requiredBy.map((x) => ({ id: x.id as string, name: x.name as string, difficulty: x.difficulty as Difficulty })),
      illustration: mediaOf("illustration"),
      photo: mediaOf("photo"),
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    };
  }

  /** Eingabe, die dem aktuellen Stand der Figur entspricht (Ausgangspunkt für den Editor). */
  static toInput(f: Figure): FigureInput {
    const rel = (list: RelationEntry[]): RelationInput[] =>
      list.map((e) => ({ figureId: e.figureId, description: e.description, reason: e.reason }));
    return {
      id: f.id,
      name: f.name,
      description: f.description,
      difficulty: f.difficulty,
      figureType: f.figureType,
      contentStatus: f.contentStatus,
      execution: f.execution,
      videoUrl: f.videoUrl,
      aliases: [...f.aliases],
      primaryCategoryId: f.primaryCategory?.id ?? null,
      additionalCategoryIds: f.categories.filter((c) => c.id !== f.primaryCategory?.id).map((c) => c.id),
      tags: [...f.tags],
      isFavorite: f.isFavorite,
      dos: [...f.dos],
      donts: [...f.donts],
      safety: [...f.safety],
      mistakes: [...f.mistakes],
      tips: [...f.tips],
      prerequisiteFigureIds: f.prerequisiteFigures.map((p) => p.id),
      grips: [...f.grips],
      skills: [...f.skills],
      predecessors: rel(f.relations.predecessors),
      successors: rel(f.relations.successors),
      discouraged: rel(f.relations.discouraged),
      alternatives: rel(f.relations.alternatives),
      illustration: { action: "keep" },
      photo: { action: "keep" },
    };
  }

  /**
   * Legt eine Figur an oder aktualisiert sie, inklusive aller Unterdaten, in einer Transaktion.
   * Die Eingabe muss bereits validiert sein.
   */
  async save(input: FigureInput, opts: { sourceKey?: string; now?: string } = {}): Promise<void> {
    const now = opts.now ?? new Date().toISOString();
    await this.assertNoContradictions(input);
    await this.db.batch(this.buildSave(input, now, opts.sourceKey ?? null));
  }

  private async assertNoContradictions(input: FigureInput): Promise<void> {
    if (input.predecessors.length === 0) return;
    const ids = input.predecessors.map((p) => p.figureId);
    const rows = await this.db.query(
      `SELECT f.name FROM figure_relations r JOIN figures f ON f.id = r.from_figure_id
       WHERE r.relation_type = 'discouraged_successor' AND r.to_figure_id = ? AND r.from_figure_id IN (${placeholders(ids.length)})`,
      [input.id, ...ids],
    );
    if (rows[0]) {
      throw new ValidationError(
        `„${rows[0].name as string}“ hat diese Figur bereits als nicht empfohlene Folgefigur hinterlegt und kann nicht zugleich Vorgänger sein`,
        "predecessors",
      );
    }
  }

  private buildSave(input: FigureInput, now: string, sourceKey: string | null): SqlStatement[] {
    const id = input.id;
    const s: SqlStatement[] = [];

    s.push({
      sql: `INSERT INTO figures (id, source_key, name, description, difficulty, figure_type, content_status, execution, video_url, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description,
              difficulty = excluded.difficulty, figure_type = excluded.figure_type, content_status = excluded.content_status,
              execution = excluded.execution, video_url = excluded.video_url, updated_at = excluded.updated_at`,
      params: [
        id,
        sourceKey,
        input.name,
        input.description,
        input.difficulty,
        input.figureType,
        input.contentStatus,
        input.execution,
        input.videoUrl || null,
        now,
        now,
      ],
    });

    s.push({ sql: "DELETE FROM figure_aliases WHERE figure_id = ?", params: [id] });
    for (const alias of input.aliases) {
      s.push({ sql: "INSERT INTO figure_aliases (figure_id, alias) VALUES (?, ?)", params: [id, alias] });
    }

    s.push({ sql: "DELETE FROM figure_categories WHERE figure_id = ?", params: [id] });
    if (input.primaryCategoryId) {
      s.push({
        sql: "INSERT INTO figure_categories (figure_id, category_id, is_primary) VALUES (?, ?, 1)",
        params: [id, input.primaryCategoryId],
      });
    }
    for (const categoryId of input.additionalCategoryIds) {
      s.push({
        sql: "INSERT INTO figure_categories (figure_id, category_id, is_primary) VALUES (?, ?, 0)",
        params: [id, categoryId],
      });
    }

    s.push({ sql: "DELETE FROM figure_tags WHERE figure_id = ?", params: [id] });
    for (const tag of input.tags) {
      s.push({
        sql: "INSERT OR IGNORE INTO tags (id, name, created_at) VALUES (?, ?, ?)",
        params: [crypto.randomUUID(), tag, now],
      });
      s.push({
        sql: "INSERT INTO figure_tags (figure_id, tag_id) SELECT ?, id FROM tags WHERE name = ?",
        params: [id, tag],
      });
    }
    s.push({ sql: "DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM figure_tags)" });

    s.push({ sql: "DELETE FROM figure_items WHERE figure_id = ?", params: [id] });
    const itemGroups: Array<[string, string[]]> = [
      ["do", input.dos],
      ["dont", input.donts],
      ["safety", input.safety],
      ["mistake", input.mistakes],
      ["tip", input.tips],
    ];
    for (const [kind, texts] of itemGroups) {
      texts.forEach((text, position) =>
        s.push({
          sql: "INSERT INTO figure_items (id, figure_id, kind, position, text) VALUES (?, ?, ?, ?, ?)",
          params: [crypto.randomUUID(), id, kind, position, text],
        }),
      );
    }

    s.push({ sql: "DELETE FROM figure_prerequisites WHERE figure_id = ?", params: [id] });
    input.prerequisiteFigureIds.forEach((requiredId, position) =>
      s.push({
        sql: "INSERT INTO figure_prerequisites (id, figure_id, kind, required_figure_id, text, position) VALUES (?, ?, 'figure', ?, NULL, ?)",
        params: [crypto.randomUUID(), id, requiredId, position],
      }),
    );
    for (const [kind, texts] of [
      ["grip", input.grips],
      ["skill", input.skills],
    ] as const) {
      texts.forEach((text, position) =>
        s.push({
          sql: "INSERT INTO figure_prerequisites (id, figure_id, kind, required_figure_id, text, position) VALUES (?, ?, ?, NULL, ?, ?)",
          params: [crypto.randomUUID(), id, kind, text, position],
        }),
      );
    }

    s.push(...this.relationStatements(id, "recommended_successor", "from", input.successors, now));
    s.push(...this.relationStatements(id, "recommended_successor", "to", input.predecessors, now));
    s.push(...this.relationStatements(id, "discouraged_successor", "from", input.discouraged, now));
    s.push(...this.alternativeStatements(id, input.alternatives, now));

    s.push(
      input.isFavorite
        ? { sql: "INSERT OR IGNORE INTO favorites (figure_id, created_at) VALUES (?, ?)", params: [id, now] }
        : { sql: "DELETE FROM favorites WHERE figure_id = ?", params: [id] },
    );

    s.push(...this.mediaStatements(id, "illustration", input.illustration, now));
    s.push(...this.mediaStatements(id, "photo", input.photo, now));

    s.push(...ftsReindex("SELECT ?", [id]));
    return s;
  }

  /** Synchronisiert die Beziehungen einer Art, die von dieser Figur aus gepflegt werden. */
  private relationStatements(
    id: string,
    type: string,
    side: "from" | "to",
    entries: RelationInput[],
    now: string,
  ): SqlStatement[] {
    const own = side === "from" ? "from_figure_id" : "to_figure_id";
    const other = side === "from" ? "to_figure_id" : "from_figure_id";
    const ids = entries.map((e) => e.figureId);
    const out: SqlStatement[] = [
      {
        sql: `DELETE FROM figure_relations WHERE ${own} = ? AND relation_type = ?${
          ids.length ? ` AND ${other} NOT IN (${placeholders(ids.length)})` : ""
        }`,
        params: [id, type, ...ids],
      },
    ];
    for (const e of entries) {
      const from = side === "from" ? id : e.figureId;
      const to = side === "from" ? e.figureId : id;
      out.push(this.upsertRelation(from, to, type, e, now));
    }
    return out;
  }

  private alternativeStatements(id: string, entries: RelationInput[], now: string): SqlStatement[] {
    const ids = entries.map((e) => e.figureId);
    const out: SqlStatement[] = [
      {
        sql: `DELETE FROM figure_relations WHERE relation_type = 'alternative' AND (from_figure_id = ? OR to_figure_id = ?)${
          ids.length
            ? ` AND (CASE WHEN from_figure_id = ? THEN to_figure_id ELSE from_figure_id END) NOT IN (${placeholders(ids.length)})`
            : ""
        }`,
        params: [id, id, ...(ids.length ? [id, ...ids] : [])],
      },
    ];
    for (const e of entries) {
      const [from, to] = id < e.figureId ? [id, e.figureId] : [e.figureId, id];
      out.push(this.upsertRelation(from, to, "alternative", e, now));
    }
    return out;
  }

  private upsertRelation(from: string, to: string, type: string, e: RelationInput, now: string): SqlStatement {
    return {
      sql: `INSERT INTO figure_relations (id, from_figure_id, to_figure_id, relation_type, description, reason, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (from_figure_id, to_figure_id, relation_type)
            DO UPDATE SET description = excluded.description, reason = excluded.reason, updated_at = excluded.updated_at`,
      params: [crypto.randomUUID(), from, to, type, e.description, e.reason, now, now],
    };
  }

  private mediaStatements(id: string, kind: "illustration" | "photo", change: MediaChange, now: string): SqlStatement[] {
    if (change.action === "keep") return [];
    if (change.action === "remove") {
      return [{ sql: "DELETE FROM figure_media WHERE figure_id = ? AND kind = ?", params: [id, kind] }];
    }
    const m = change.media;
    return [
      {
        sql: `INSERT INTO figure_media (id, figure_id, kind, rel_path, thumb_path, sha256, width, height, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (figure_id, kind) DO UPDATE SET id = excluded.id, rel_path = excluded.rel_path,
                thumb_path = excluded.thumb_path, sha256 = excluded.sha256, width = excluded.width,
                height = excluded.height, created_at = excluded.created_at`,
        params: [crypto.randomUUID(), id, kind, m.relPath, m.thumbPath, m.sha256, m.width, m.height, now],
      },
    ];
  }

  async setFavorite(id: string, favorite: boolean, now = new Date().toISOString()): Promise<void> {
    await this.db.batch([
      favorite
        ? { sql: "INSERT OR IGNORE INTO favorites (figure_id, created_at) VALUES (?, ?)", params: [id, now] }
        : { sql: "DELETE FROM favorites WHERE figure_id = ?", params: [id] },
    ]);
  }

  /** Alle Figuren und Beziehungen in der Form, die die Empfehlungslogik braucht (nur Lesen). */
  async suggestionData(): Promise<{ figures: SuggestionFigure[]; relations: SuggestionRelation[] }> {
    const [list, prereqs, rels] = await Promise.all([
      this.list(EMPTY_FILTER),
      this.db.query("SELECT figure_id, kind, required_figure_id FROM figure_prerequisites"),
      this.db.query("SELECT from_figure_id, to_figure_id, relation_type, description, reason FROM figure_relations"),
    ]);
    const requiredBy = new Map<string, string[]>();
    const hasInfo = new Set<string>();
    for (const p of prereqs) {
      hasInfo.add(p.figure_id as string);
      if (p.kind === "figure" && p.required_figure_id) {
        const arr = requiredBy.get(p.figure_id as string) ?? [];
        arr.push(p.required_figure_id as string);
        requiredBy.set(p.figure_id as string, arr);
      }
    }
    return {
      figures: list.map((f) => ({
        id: f.id,
        name: f.name,
        difficulty: f.difficulty,
        figureType: f.figureType,
        primaryCategory: f.primaryCategory,
        categories: f.categories,
        tags: f.tags,
        thumbPath: f.thumbPath,
        isFavorite: f.isFavorite,
        prerequisiteFigureIds: requiredBy.get(f.id) ?? [],
        hasPrerequisiteInfo: hasInfo.has(f.id),
      })),
      relations: rels.map((r) => ({
        fromId: r.from_figure_id as string,
        toId: r.to_figure_id as string,
        type: r.relation_type as SuggestionRelation["type"],
        description: r.description as string,
        reason: r.reason as string,
      })),
    };
  }

  async mediaPathsOf(id: string): Promise<string[]> {
    const rows = await this.db.query("SELECT rel_path, thumb_path FROM figure_media WHERE figure_id = ?", [id]);
    return rows.flatMap((r) => [r.rel_path as string, r.thumb_path as string]);
  }

  /** Welche der Pfade werden von keiner Figur und keiner Einstellung mehr verwendet? */
  async unreferencedPaths(paths: string[]): Promise<string[]> {
    const unique = [...new Set(paths)];
    if (unique.length === 0) return [];
    const used = await this.db.query(
      `SELECT rel_path AS p FROM figure_media WHERE rel_path IN (${placeholders(unique.length)})
       UNION SELECT thumb_path FROM figure_media WHERE thumb_path IN (${placeholders(unique.length)})
       UNION SELECT json_extract(value, '$.relPath') FROM app_settings WHERE key = 'default_illustration'
       UNION SELECT json_extract(value, '$.thumbPath') FROM app_settings WHERE key = 'default_illustration'`,
      [...unique, ...unique],
    );
    const usedSet = new Set(used.map((r) => r.p as string | null));
    return unique.filter((p) => !usedSet.has(p));
  }

  async deleteImpact(id: string): Promise<DeleteImpact> {
    const [rel, req, media, workflows] = await Promise.all([
      this.db.query<{ n: number }>(
        "SELECT COUNT(*) AS n FROM figure_relations WHERE from_figure_id = ? OR to_figure_id = ?",
        [id, id],
      ),
      this.db.query(
        `SELECT f.id, f.name, f.difficulty FROM figure_prerequisites p JOIN figures f ON f.id = p.figure_id
         WHERE p.required_figure_id = ? AND p.kind = 'figure' ORDER BY f.name COLLATE NOCASE`,
        [id],
      ),
      this.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM figure_media WHERE figure_id = ?", [id]),
      this.db.query(
        `SELECT DISTINCT w.id, w.name FROM workflow_nodes n JOIN workflows w ON w.id = n.workflow_id
         WHERE n.figure_id = ? ORDER BY w.name COLLATE NOCASE`,
        [id],
      ),
    ]);
    return {
      relationCount: rel[0]?.n ?? 0,
      requiredBy: req.map((x) => ({ id: x.id as string, name: x.name as string, difficulty: x.difficulty as Difficulty })),
      hasMedia: (media[0]?.n ?? 0) > 0,
      usedInWorkflows: workflows.map((w) => ({ id: w.id as string, name: w.name as string })),
    };
  }

  async delete(id: string): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM figures_fts WHERE rowid IN (SELECT rowid FROM figures WHERE id = ?)", params: [id] },
      { sql: "DELETE FROM figures WHERE id = ?", params: [id] },
      { sql: "DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM figure_tags)" },
    ]);
  }
}
