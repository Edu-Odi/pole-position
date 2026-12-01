import type { SqlExecutor, SqlStatement, SqlValue } from "../ports";
import type { CategoryRef, Difficulty, FigureType } from "@/domain/types";
import type {
  ConnectionInput,
  ConnectionRating,
  CourseLevel,
  Workflow,
  WorkflowConnection,
  WorkflowFilter,
  WorkflowMetaInput,
  WorkflowNode,
  WorkflowSection,
  WorkflowSummary,
} from "@/domain/workflow";

export interface LinearGroupInput {
  sectionId: string | null;
  nodeIds: string[];
}

export interface NewNode {
  id: string;
  workflowId: string;
  kind: "figure" | "note";
  figureId: string | null;
  label: string;
  sectionId: string | null;
  seq: number | null;
  durationMin: number | null;
  posX: number | null;
  posY: number | null;
}

export interface NodePatch {
  durationMin?: number | null;
  notes?: string;
  label?: string;
}

const touch = (workflowId: string, now: string): SqlStatement => ({
  sql: "UPDATE workflows SET updated_at = ? WHERE id = ?",
  params: [now, workflowId],
});

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

function toMeta(r: Record<string, unknown>) {
  return {
    id: r.id as string,
    name: r.name as string,
    description: r.description as string,
    courseLevel: r.course_level as CourseLevel,
    estimatedDurationMin: (r.estimated_duration_min as number | null) ?? null,
    goal: r.goal as string,
    notes: r.notes as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

export class WorkflowRepository {
  constructor(private readonly db: SqlExecutor) {}

  // ---- Lesen ----------------------------------------------------------------------------------

  async list(filter: WorkflowFilter): Promise<WorkflowSummary[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    const q = filter.query.trim();
    if (q) {
      const like = `%${likeEscape(q)}%`;
      where.push("(w.name LIKE ? ESCAPE '\\' OR w.description LIKE ? ESCAPE '\\' OR w.goal LIKE ? ESCAPE '\\')");
      params.push(like, like, like);
    }
    if (filter.level !== "all") {
      where.push("w.course_level = ?");
      params.push(filter.level);
    }
    const rows = await this.db.query(
      `SELECT w.*,
         (SELECT COUNT(*) FROM workflow_nodes n WHERE n.workflow_id = w.id) AS node_count,
         (SELECT COUNT(*) FROM workflow_nodes n WHERE n.workflow_id = w.id AND n.seq IS NOT NULL) AS main_count,
         (SELECT COALESCE(SUM(n.duration_min), 0) FROM workflow_nodes n WHERE n.workflow_id = w.id AND n.seq IS NOT NULL) AS total_min
       FROM workflows w ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY w.updated_at DESC, w.name COLLATE NOCASE`,
      params,
    );
    return rows.map((r) => ({
      ...toMeta(r),
      nodeCount: r.node_count as number,
      mainPathCount: r.main_count as number,
      totalDurationMin: r.total_min as number,
    }));
  }

  async get(id: string): Promise<Workflow | null> {
    const metaRows = await this.db.query("SELECT * FROM workflows WHERE id = ?", [id]);
    if (!metaRows[0]) return null;
    const [sections, nodes, connections] = await Promise.all([
      this.db.query("SELECT * FROM workflow_sections WHERE workflow_id = ? ORDER BY position, created_at", [id]),
      this.db.query(
        `SELECT n.*, f.name AS f_name, f.difficulty AS f_difficulty, f.figure_type AS f_type, m.thumb_path AS f_thumb,
           (SELECT json_object('id', c.id, 'name', c.name, 'color', c.color, 'icon', c.icon)
              FROM figure_categories fc JOIN categories c ON c.id = fc.category_id
             WHERE fc.figure_id = f.id ORDER BY fc.is_primary DESC, c.sort_order LIMIT 1) AS f_category
         FROM workflow_nodes n
         LEFT JOIN figures f ON f.id = n.figure_id
         LEFT JOIN figure_media m ON m.figure_id = f.id AND m.kind = 'illustration'
         WHERE n.workflow_id = ? ORDER BY n.seq IS NULL, n.seq, n.created_at, n.id`,
        [id],
      ),
      this.db.query("SELECT * FROM workflow_connections WHERE workflow_id = ? ORDER BY created_at, id", [id]),
    ]);

    return {
      ...toMeta(metaRows[0]),
      sections: sections.map(
        (s): WorkflowSection => ({
          id: s.id as string,
          name: s.name as string,
          description: s.description as string,
          notes: s.notes as string,
          plannedDurationMin: (s.planned_duration_min as number | null) ?? null,
          position: s.position as number,
        }),
      ),
      nodes: nodes.map((n): WorkflowNode => {
        const cat = typeof n.f_category === "string" ? (JSON.parse(n.f_category) as Omit<CategoryRef, "isPrimary">) : null;
        return {
          id: n.id as string,
          kind: n.kind as "figure" | "note",
          figureId: (n.figure_id as string | null) ?? null,
          label: n.label as string,
          sectionId: (n.section_id as string | null) ?? null,
          seq: (n.seq as number | null) ?? null,
          durationMin: (n.duration_min as number | null) ?? null,
          notes: n.notes as string,
          posX: (n.pos_x as number | null) ?? null,
          posY: (n.pos_y as number | null) ?? null,
          figure: n.figure_id
            ? {
                id: n.figure_id as string,
                name: n.f_name as string,
                difficulty: n.f_difficulty as Difficulty,
                figureType: n.f_type as FigureType,
                thumbPath: (n.f_thumb as string | null) ?? null,
                primaryCategory: cat ? { ...cat, isPrimary: true } : null,
              }
            : null,
        };
      }),
      connections: connections.map(
        (c): WorkflowConnection => ({
          id: c.id as string,
          sourceNodeId: c.source_node_id as string,
          targetNodeId: c.target_node_id as string,
          rating: c.rating as ConnectionRating,
          description: c.description as string,
          prerequisites: c.prerequisites as string,
          technicalNotes: c.technical_notes as string,
          alternativeNotes: c.alternative_notes as string,
        }),
      ),
    };
  }

  async count(): Promise<number> {
    return ((await this.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM workflows"))[0]?.n as number) ?? 0;
  }

  async dismissedFor(workflowId: string, nodeId: string): Promise<string[]> {
    const rows = await this.db.query(
      "SELECT figure_id FROM dismissed_suggestions WHERE workflow_id = ? AND context_node_id = ?",
      [workflowId, nodeId],
    );
    return rows.map((r) => r.figure_id as string);
  }

  // ---- Workflow -------------------------------------------------------------------------------

  async create(id: string, input: WorkflowMetaInput, now: string): Promise<void> {
    await this.db.execute(
      `INSERT INTO workflows (id, name, description, course_level, estimated_duration_min, goal, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.name, input.description, input.courseLevel, input.estimatedDurationMin, input.goal, input.notes, now, now],
    );
  }

  async update(id: string, input: WorkflowMetaInput, now: string): Promise<void> {
    await this.db.execute(
      `UPDATE workflows SET name = ?, description = ?, course_level = ?, estimated_duration_min = ?, goal = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [input.name, input.description, input.courseLevel, input.estimatedDurationMin, input.goal, input.notes, now, id],
    );
  }

  async delete(id: string): Promise<void> {
    await this.db.execute("DELETE FROM workflows WHERE id = ?", [id]);
  }

  /** Legt eine vollständige Kopie an (neue IDs, Struktur und Positionen bleiben erhalten). */
  async duplicate(source: Workflow, newId: string, name: string, now: string): Promise<void> {
    const sectionIds = new Map(source.sections.map((s) => [s.id, crypto.randomUUID()]));
    const nodeIds = new Map(source.nodes.map((n) => [n.id, crypto.randomUUID()]));
    const s: SqlStatement[] = [
      {
        sql: `INSERT INTO workflows (id, name, description, course_level, estimated_duration_min, goal, notes, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [newId, name, source.description, source.courseLevel, source.estimatedDurationMin, source.goal, source.notes, now, now],
      },
    ];
    for (const sec of source.sections) {
      s.push({
        sql: `INSERT INTO workflow_sections (id, workflow_id, name, description, notes, planned_duration_min, position, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [sectionIds.get(sec.id)!, newId, sec.name, sec.description, sec.notes, sec.plannedDurationMin, sec.position, now, now],
      });
    }
    for (const n of source.nodes) {
      s.push(
        this.insertNodeStatement(
          {
            id: nodeIds.get(n.id)!,
            workflowId: newId,
            kind: n.kind,
            figureId: n.figureId,
            label: n.label,
            sectionId: n.sectionId ? (sectionIds.get(n.sectionId) ?? null) : null,
            seq: n.seq,
            durationMin: n.durationMin,
            posX: n.posX,
            posY: n.posY,
          },
          n.notes,
          now,
        ),
      );
    }
    for (const c of source.connections) {
      s.push({
        sql: `INSERT INTO workflow_connections (id, workflow_id, source_node_id, target_node_id, rating, description, prerequisites,
                technical_notes, alternative_notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          crypto.randomUUID(),
          newId,
          nodeIds.get(c.sourceNodeId)!,
          nodeIds.get(c.targetNodeId)!,
          c.rating,
          c.description,
          c.prerequisites,
          c.technicalNotes,
          c.alternativeNotes,
          now,
          now,
        ],
      });
    }
    await this.db.batch(s);
  }

  // ---- Abschnitte -----------------------------------------------------------------------------

  async addSection(workflowId: string, id: string, name: string, now: string): Promise<void> {
    await this.db.batch([
      {
        sql: `INSERT INTO workflow_sections (id, workflow_id, name, position, created_at, updated_at)
              VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM workflow_sections WHERE workflow_id = ?), ?, ?)`,
        params: [id, workflowId, name, workflowId, now, now],
      },
      touch(workflowId, now),
    ]);
  }

  async updateSection(
    workflowId: string,
    id: string,
    patch: { name: string; description: string; notes: string; plannedDurationMin: number | null },
    now: string,
  ): Promise<void> {
    await this.db.batch([
      {
        sql: "UPDATE workflow_sections SET name = ?, description = ?, notes = ?, planned_duration_min = ?, updated_at = ? WHERE id = ? AND workflow_id = ?",
        params: [patch.name, patch.description, patch.notes, patch.plannedDurationMin, now, id, workflowId],
      },
      touch(workflowId, now),
    ]);
  }

  /** Karten des Abschnitts bleiben erhalten (Abschnitt wird leer gesetzt, nicht gelöscht). */
  async deleteSection(workflowId: string, id: string, now: string): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM workflow_sections WHERE id = ? AND workflow_id = ?", params: [id, workflowId] },
      touch(workflowId, now),
    ]);
  }

  async reorderSections(workflowId: string, ids: string[], now: string): Promise<void> {
    await this.db.batch([
      ...ids.map((id, i): SqlStatement => ({
        sql: "UPDATE workflow_sections SET position = ? WHERE id = ? AND workflow_id = ?",
        params: [i + 1, id, workflowId],
      })),
      touch(workflowId, now),
    ]);
  }

  // ---- Karten ---------------------------------------------------------------------------------

  private insertNodeStatement(n: NewNode, notes: string, now: string): SqlStatement {
    return {
      sql: `INSERT INTO workflow_nodes (id, workflow_id, kind, figure_id, label, section_id, seq, duration_min, notes, pos_x, pos_y, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [n.id, n.workflowId, n.kind, n.figureId, n.label, n.sectionId, n.seq, n.durationMin, notes, n.posX, n.posY, now, now],
    };
  }

  private linearStatements(workflowId: string, groups: LinearGroupInput[], tray: string[]): SqlStatement[] {
    const s: SqlStatement[] = [];
    let seq = 0;
    for (const g of groups) {
      for (const nodeId of g.nodeIds) {
        s.push({
          sql: "UPDATE workflow_nodes SET seq = ?, section_id = ? WHERE id = ? AND workflow_id = ?",
          params: [seq++, g.sectionId, nodeId, workflowId],
        });
      }
    }
    for (const nodeId of tray) {
      s.push({
        sql: "UPDATE workflow_nodes SET seq = NULL, section_id = NULL WHERE id = ? AND workflow_id = ?",
        params: [nodeId, workflowId],
      });
    }
    return s;
  }

  /** Fügt eine Karte ein; optional zusammen mit der neuen Reihenfolge und einer Verbindung (eine Transaktion). */
  async addNode(
    node: NewNode,
    now: string,
    opts: {
      linear?: { groups: LinearGroupInput[]; tray: string[] };
      connection?: { id: string; sourceNodeId: string };
    } = {},
  ): Promise<void> {
    const s: SqlStatement[] = [this.insertNodeStatement(node, "", now)];
    if (opts.linear) s.push(...this.linearStatements(node.workflowId, opts.linear.groups, opts.linear.tray));
    if (opts.connection) {
      s.push({
        sql: `INSERT INTO workflow_connections (id, workflow_id, source_node_id, target_node_id, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [opts.connection.id, node.workflowId, opts.connection.sourceNodeId, node.id, now, now],
      });
    }
    s.push(touch(node.workflowId, now));
    await this.db.batch(s);
  }

  async updateNode(workflowId: string, id: string, patch: NodePatch, now: string): Promise<void> {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    if (patch.durationMin !== undefined) {
      sets.push("duration_min = ?");
      params.push(patch.durationMin);
    }
    if (patch.notes !== undefined) {
      sets.push("notes = ?");
      params.push(patch.notes);
    }
    if (patch.label !== undefined) {
      sets.push("label = ?");
      params.push(patch.label);
    }
    if (sets.length === 0) return;
    sets.push("updated_at = ?");
    params.push(now, id, workflowId);
    await this.db.batch([
      { sql: `UPDATE workflow_nodes SET ${sets.join(", ")} WHERE id = ? AND workflow_id = ?`, params },
      touch(workflowId, now),
    ]);
  }

  async deleteNode(workflowId: string, id: string, now: string): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM workflow_nodes WHERE id = ? AND workflow_id = ?", params: [id, workflowId] },
      touch(workflowId, now),
    ]);
  }

  /** Schreibt die komplette Hauptpfad-Reihenfolge (Abschnittszuordnung inklusive). Karten in `tray` verlassen den Hauptpfad. */
  async applyLinear(workflowId: string, groups: LinearGroupInput[], tray: string[], now: string): Promise<void> {
    await this.db.batch([...this.linearStatements(workflowId, groups, tray), touch(workflowId, now)]);
  }

  async savePositions(workflowId: string, positions: Array<{ id: string; x: number; y: number }>, now: string): Promise<void> {
    if (positions.length === 0) return;
    await this.db.batch([
      ...positions.map((p): SqlStatement => ({
        sql: "UPDATE workflow_nodes SET pos_x = ?, pos_y = ? WHERE id = ? AND workflow_id = ?",
        params: [p.x, p.y, p.id, workflowId],
      })),
      touch(workflowId, now),
    ]);
  }

  // ---- Verbindungen ---------------------------------------------------------------------------

  async connectionExists(sourceId: string, targetId: string): Promise<boolean> {
    return (
      (await this.db.query("SELECT 1 AS x FROM workflow_connections WHERE source_node_id = ? AND target_node_id = ?", [sourceId, targetId]))
        .length > 0
    );
  }

  async createConnection(
    workflowId: string,
    id: string,
    sourceId: string,
    targetId: string,
    input: ConnectionInput,
    now: string,
    appendTarget: { seq: number; sectionId: string | null } | null,
  ): Promise<void> {
    const s: SqlStatement[] = [
      {
        sql: `INSERT INTO workflow_connections (id, workflow_id, source_node_id, target_node_id, rating, description, prerequisites,
                technical_notes, alternative_notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [id, workflowId, sourceId, targetId, input.rating, input.description, input.prerequisites, input.technicalNotes, input.alternativeNotes, now, now],
      },
    ];
    if (appendTarget) {
      s.push({
        sql: "UPDATE workflow_nodes SET seq = ?, section_id = ? WHERE id = ? AND workflow_id = ?",
        params: [appendTarget.seq, appendTarget.sectionId, targetId, workflowId],
      });
    }
    s.push(touch(workflowId, now));
    await this.db.batch(s);
  }

  async updateConnection(workflowId: string, id: string, input: ConnectionInput, now: string): Promise<void> {
    await this.db.batch([
      {
        sql: `UPDATE workflow_connections SET rating = ?, description = ?, prerequisites = ?, technical_notes = ?, alternative_notes = ?, updated_at = ?
              WHERE id = ? AND workflow_id = ?`,
        params: [input.rating, input.description, input.prerequisites, input.technicalNotes, input.alternativeNotes, now, id, workflowId],
      },
      touch(workflowId, now),
    ]);
  }

  async deleteConnection(workflowId: string, id: string, now: string): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM workflow_connections WHERE id = ? AND workflow_id = ?", params: [id, workflowId] },
      touch(workflowId, now),
    ]);
  }

  /** Hängt eine Verbindung um (anderer Start oder anderes Ziel); Bewertung und Texte bleiben erhalten. */
  async moveConnection(workflowId: string, id: string, sourceId: string, targetId: string, now: string): Promise<void> {
    await this.db.batch([
      {
        sql: "UPDATE workflow_connections SET source_node_id = ?, target_node_id = ?, updated_at = ? WHERE id = ? AND workflow_id = ?",
        params: [sourceId, targetId, now, id, workflowId],
      },
      touch(workflowId, now),
    ]);
  }

  // ---- Vorschläge -----------------------------------------------------------------------------

  async dismiss(workflowId: string, nodeId: string, figureId: string, now: string): Promise<void> {
    await this.db.execute(
      "INSERT OR IGNORE INTO dismissed_suggestions (workflow_id, context_node_id, figure_id, created_at) VALUES (?, ?, ?, ?)",
      [workflowId, nodeId, figureId, now],
    );
  }

  async restoreDismissed(workflowId: string, nodeId: string): Promise<void> {
    await this.db.execute("DELETE FROM dismissed_suggestions WHERE workflow_id = ? AND context_node_id = ?", [workflowId, nodeId]);
  }
}
