import { z } from "zod";
import type { SqlExecutor } from "@/data/ports";
import { FigureRepository } from "@/data/repositories/figureRepository";
import { WorkflowRepository, type LinearGroupInput } from "@/data/repositories/workflowRepository";
import { suggestNext, type SuggestionFigure, type SuggestionResult } from "@/domain/recommendation";
import { ValidationError } from "@/domain/schemas";
import {
  COURSE_LEVELS,
  CONNECTION_RATINGS,
  DEFAULT_NODE_DURATION_MIN,
  appendSlotAfter,
  appendTarget,
  autoLayout,
  buildLinearView,
  type ConnectionInput,
  type Workflow,
  type WorkflowFilter,
  type WorkflowMetaInput,
  type WorkflowNode,
  type WorkflowSummary,
} from "@/domain/workflow";

const metaSchema = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen eingeben").max(120, "Maximal 120 Zeichen"),
  description: z.string().max(2000, "Maximal 2000 Zeichen"),
  courseLevel: z.enum(COURSE_LEVELS),
  estimatedDurationMin: z
    .number()
    .int("Bitte ganze Minuten angeben")
    .min(0, "Die Dauer darf nicht negativ sein")
    .max(1440, "Maximal 1440 Minuten")
    .nullable(),
  goal: z.string().max(2000, "Maximal 2000 Zeichen"),
  notes: z.string().max(10000, "Maximal 10000 Zeichen"),
});

const connectionSchema = z.object({
  rating: z.enum(CONNECTION_RATINGS),
  description: z.string().max(2000),
  prerequisites: z.string().max(2000),
  technicalNotes: z.string().max(2000),
  alternativeNotes: z.string().max(2000),
});

const duration = z.number().int("Bitte ganze Minuten angeben").min(0, "Die Dauer darf nicht negativ sein").max(600, "Maximal 600 Minuten").nullable();

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new ValidationError(r.error.issues[0]?.message ?? "Ungültige Eingabe", String(r.error.issues[0]?.path[0] ?? ""));
  return r.data;
}

export const emptyConnection: ConnectionInput = {
  rating: "unreviewed",
  description: "",
  prerequisites: "",
  technicalNotes: "",
  alternativeNotes: "",
};

/** Wohin eine neue Karte im Linear Planner kommt. */
export type Placement =
  | { type: "end"; sectionId?: string | null }
  | { type: "after"; nodeId: string }
  | { type: "index"; sectionId: string | null; index: number }
  | { type: "tray" };

export interface AddNodeOptions {
  placement?: Placement;
  durationMin?: number | null;
  posX?: number | null;
  posY?: number | null;
  /** Neue Karte direkt mit dieser Karte verbinden (Verbindung bleibt „ungeprüft“). */
  connectFrom?: string;
}

export class WorkflowService {
  readonly workflows: WorkflowRepository;
  readonly figures: FigureRepository;

  constructor(readonly db: SqlExecutor) {
    this.workflows = new WorkflowRepository(db);
    this.figures = new FigureRepository(db);
  }

  private now = () => new Date().toISOString();

  // ---- Kurse ----------------------------------------------------------------------------------

  list(filter: WorkflowFilter): Promise<WorkflowSummary[]> {
    return this.workflows.list(filter);
  }

  get(id: string): Promise<Workflow | null> {
    return this.workflows.get(id);
  }

  count(): Promise<number> {
    return this.workflows.count();
  }

  async create(input: Partial<WorkflowMetaInput> & { name: string }): Promise<string> {
    const meta = parse(metaSchema, {
      description: "",
      courseLevel: "mixed",
      estimatedDurationMin: null,
      goal: "",
      notes: "",
      ...input,
    });
    const id = crypto.randomUUID();
    await this.workflows.create(id, { ...meta, name: meta.name.trim() }, this.now());
    return id;
  }

  async update(id: string, input: WorkflowMetaInput): Promise<void> {
    const meta = parse(metaSchema, input);
    await this.workflows.update(id, { ...meta, name: meta.name.trim() }, this.now());
  }

  async remove(id: string): Promise<void> {
    await this.workflows.delete(id);
  }

  async duplicate(id: string): Promise<string> {
    const source = await this.require(id);
    const newId = crypto.randomUUID();
    await this.workflows.duplicate(source, newId, `${source.name} (Kopie)`, this.now());
    return newId;
  }

  private async require(id: string): Promise<Workflow> {
    const wf = await this.workflows.get(id);
    if (!wf) throw new ValidationError("Der Kurs existiert nicht mehr");
    return wf;
  }

  // ---- Abschnitte -----------------------------------------------------------------------------

  async addSection(workflowId: string, name: string): Promise<string> {
    const clean = name.trim();
    if (!clean) throw new ValidationError("Bitte einen Namen für den Abschnitt eingeben", "name");
    const id = crypto.randomUUID();
    await this.workflows.addSection(workflowId, id, clean, this.now());
    return id;
  }

  async updateSection(
    workflowId: string,
    id: string,
    patch: { name: string; description: string; notes: string; plannedDurationMin: number | null },
  ): Promise<void> {
    const name = patch.name.trim();
    if (!name) throw new ValidationError("Bitte einen Namen für den Abschnitt eingeben", "name");
    const planned = parse(duration, patch.plannedDurationMin);
    await this.workflows.updateSection(workflowId, id, { ...patch, name, plannedDurationMin: planned }, this.now());
  }

  async deleteSection(workflowId: string, id: string): Promise<void> {
    await this.workflows.deleteSection(workflowId, id, this.now());
  }

  async reorderSections(workflowId: string, ids: string[]): Promise<void> {
    await this.workflows.reorderSections(workflowId, ids, this.now());
  }

  // ---- Karten ---------------------------------------------------------------------------------

  /** Aktuelle Reihenfolge als schreibbare Gruppen (eine Gruppe ohne Abschnitt steht immer vorn). */
  private linearGroups(wf: Workflow): { groups: LinearGroupInput[]; tray: string[] } {
    const view = buildLinearView(wf);
    const groups: LinearGroupInput[] = view.groups.map((g) => ({ sectionId: g.section?.id ?? null, nodeIds: g.nodes.map((n) => n.id) }));
    if (!groups.some((g) => g.sectionId === null)) groups.unshift({ sectionId: null, nodeIds: [] });
    return { groups, tray: view.tray.map((n) => n.id) };
  }

  private place(wf: Workflow, nodeId: string, placement: Placement): { groups: LinearGroupInput[]; tray: string[] } | null {
    const { groups, tray } = this.linearGroups(wf);
    if (placement.type === "tray") return { groups, tray: [...tray, nodeId] };

    let target: LinearGroupInput | undefined;
    let index = 0;
    if (placement.type === "after") {
      const g = groups.find((x) => x.nodeIds.includes(placement.nodeId));
      if (!g) return { groups, tray: [...tray, nodeId] };
      target = g;
      index = g.nodeIds.indexOf(placement.nodeId) + 1;
    } else if (placement.type === "index") {
      target = groups.find((g) => g.sectionId === placement.sectionId) ?? groups[groups.length - 1];
      index = Math.max(0, Math.min(placement.index, target!.nodeIds.length));
    } else {
      const wanted = placement.sectionId;
      target = wanted === undefined ? groups[groups.length - 1] : (groups.find((g) => g.sectionId === wanted) ?? groups[groups.length - 1]);
      index = target!.nodeIds.length;
    }
    target!.nodeIds.splice(index, 0, nodeId);
    return { groups, tray };
  }

  /** Fügt eine Figur als Karte hinzu. Jede Figur darf mehrfach vorkommen. */
  async addFigure(workflowId: string, figureId: string, opts: AddNodeOptions = {}): Promise<string> {
    if (!(await this.figures.exists(figureId))) throw new ValidationError("Die Figur existiert nicht mehr");
    return this.addNode(workflowId, { kind: "figure", figureId, label: "" }, opts);
  }

  /** Freie Karte, z. B. „Stretching“ oder „Pause“. */
  async addNote(workflowId: string, label: string, opts: AddNodeOptions = {}): Promise<string> {
    const clean = label.trim();
    if (!clean) throw new ValidationError("Bitte einen Text für die Karte eingeben", "label");
    return this.addNode(workflowId, { kind: "note", figureId: null, label: clean }, opts);
  }

  private async addNode(
    workflowId: string,
    base: { kind: "figure" | "note"; figureId: string | null; label: string },
    opts: AddNodeOptions,
  ): Promise<string> {
    const wf = await this.require(workflowId);
    const id = crypto.randomUUID();
    const placement: Placement = opts.placement ?? { type: "end" };
    const dur = opts.durationMin === undefined ? DEFAULT_NODE_DURATION_MIN : parse(duration, opts.durationMin);

    let connection: { id: string; sourceNodeId: string } | undefined;
    let linear: { groups: LinearGroupInput[]; tray: string[] } | undefined;
    let seq: number | null = null;
    let sectionId: string | null = null;

    if (opts.connectFrom) {
      if (!wf.nodes.some((n) => n.id === opts.connectFrom)) throw new ValidationError("Die Ausgangskarte existiert nicht mehr");
      connection = { id: crypto.randomUUID(), sourceNodeId: opts.connectFrom };
    }

    if (opts.connectFrom && opts.placement === undefined) {
      // Visual Flow: hängt nur an, wenn die Quelle das Ende des Hauptpfads ist; sonst Nebenzweig
      const slot = appendSlotAfter(wf, opts.connectFrom);
      if (slot) {
        seq = slot.seq;
        sectionId = slot.sectionId;
      }
    } else if (placement.type !== "tray") {
      linear = this.place(wf, id, placement) ?? undefined;
    } else {
      linear = { groups: this.linearGroups(wf).groups, tray: [...this.linearGroups(wf).tray, id] };
    }

    await this.workflows.addNode(
      {
        id,
        workflowId,
        kind: base.kind,
        figureId: base.figureId,
        label: base.label,
        sectionId,
        seq,
        durationMin: dur,
        posX: opts.posX ?? null,
        posY: opts.posY ?? null,
      },
      this.now(),
      { linear, connection },
    );
    return id;
  }

  async updateNode(
    workflowId: string,
    nodeId: string,
    patch: { durationMin?: number | null; notes?: string; label?: string },
  ): Promise<void> {
    const clean = { ...patch };
    if (patch.durationMin !== undefined) clean.durationMin = parse(duration, patch.durationMin);
    if (patch.label !== undefined && !patch.label.trim()) {
      const wf = await this.require(workflowId);
      if (wf.nodes.find((n) => n.id === nodeId)?.kind === "note") throw new ValidationError("Der Text der Karte darf nicht leer sein", "label");
    }
    if (patch.notes !== undefined && patch.notes.length > 5000) throw new ValidationError("Maximal 5000 Zeichen", "notes");
    await this.workflows.updateNode(workflowId, nodeId, clean, this.now());
  }

  async removeNode(workflowId: string, nodeId: string): Promise<void> {
    await this.workflows.deleteNode(workflowId, nodeId, this.now());
  }

  /** Neue Reihenfolge des Linear Planners (Drag & Drop). Es werden keine Karten oder Verbindungen gelöscht. */
  async applyLinear(workflowId: string, groups: LinearGroupInput[], tray: string[]): Promise<void> {
    const wf = await this.require(workflowId);
    const ids = new Set(wf.nodes.map((n) => n.id));
    const given = [...groups.flatMap((g) => g.nodeIds), ...tray];
    if (new Set(given).size !== given.length || given.length !== ids.size || given.some((id) => !ids.has(id))) {
      throw new ValidationError("Die Reihenfolge passt nicht zum Kurs – bitte Ansicht neu laden");
    }
    const sectionIds = new Set(wf.sections.map((s) => s.id));
    if (groups.some((g) => g.sectionId !== null && !sectionIds.has(g.sectionId))) {
      throw new ValidationError("Ein Abschnitt existiert nicht mehr – bitte Ansicht neu laden");
    }
    await this.workflows.applyLinear(workflowId, groups, tray, this.now());
  }

  /** Komplette Reihenfolge, so wie sie der Linear Planner anzeigt. */
  async linearLayout(workflowId: string): Promise<{ groups: LinearGroupInput[]; tray: string[] }> {
    return this.linearGroups(await this.require(workflowId));
  }

  async savePositions(workflowId: string, positions: Array<{ id: string; x: number; y: number }>): Promise<void> {
    await this.workflows.savePositions(workflowId, positions, this.now());
  }

  /** Karten ohne gespeicherte Position bekommen eine Startposition (wird gespeichert). */
  async ensureLayout(workflowId: string): Promise<Workflow> {
    const wf = await this.require(workflowId);
    const layout = autoLayout(wf);
    if (layout.size === 0) return wf;
    await this.workflows.savePositions(
      workflowId,
      [...layout].map(([id, p]) => ({ id, ...p })),
      wf.updatedAt,
    );
    return this.require(workflowId);
  }

  // ---- Verbindungen ---------------------------------------------------------------------------

  async connect(workflowId: string, sourceId: string, targetId: string, input: ConnectionInput = emptyConnection): Promise<string> {
    const wf = await this.require(workflowId);
    if (sourceId === targetId) throw new ValidationError("Eine Karte kann nicht mit sich selbst verbunden werden");
    if (!wf.nodes.some((n) => n.id === sourceId) || !wf.nodes.some((n) => n.id === targetId)) {
      throw new ValidationError("Eine der Karten existiert nicht mehr");
    }
    if (await this.workflows.connectionExists(sourceId, targetId)) throw new ValidationError("Diese Verbindung gibt es bereits");
    const data = parse(connectionSchema, input);
    const id = crypto.randomUUID();
    await this.workflows.createConnection(workflowId, id, sourceId, targetId, data, this.now(), appendTarget(wf, sourceId, targetId));
    return id;
  }

  async updateConnection(workflowId: string, id: string, input: ConnectionInput): Promise<void> {
    await this.workflows.updateConnection(workflowId, id, parse(connectionSchema, input), this.now());
  }

  async removeConnection(workflowId: string, id: string): Promise<void> {
    await this.workflows.deleteConnection(workflowId, id, this.now());
  }

  async reconnect(workflowId: string, id: string, sourceId: string, targetId: string): Promise<void> {
    const wf = await this.require(workflowId);
    if (sourceId === targetId) throw new ValidationError("Eine Karte kann nicht mit sich selbst verbunden werden");
    if (!wf.connections.some((c) => c.id === id)) throw new ValidationError("Die Verbindung existiert nicht mehr");
    if (!wf.nodes.some((n) => n.id === sourceId) || !wf.nodes.some((n) => n.id === targetId)) {
      throw new ValidationError("Eine der Karten existiert nicht mehr");
    }
    if (wf.connections.some((c) => c.id !== id && c.sourceNodeId === sourceId && c.targetNodeId === targetId)) {
      throw new ValidationError("Diese Verbindung gibt es bereits");
    }
    await this.workflows.moveConnection(workflowId, id, sourceId, targetId, this.now());
  }

  /** Bewertet (oder legt an) die Verbindung zwischen zwei Karten. */
  async setConnection(workflowId: string, sourceId: string, targetId: string, input: ConnectionInput): Promise<void> {
    const wf = await this.require(workflowId);
    const existing = wf.connections.find((c) => c.sourceNodeId === sourceId && c.targetNodeId === targetId);
    if (existing) await this.updateConnection(workflowId, existing.id, input);
    else await this.connect(workflowId, sourceId, targetId, input);
  }

  // ---- Smart Suggestions ----------------------------------------------------------------------

  /** Empfehlungen für Folgefiguren der gewählten Karte (nur Lesen; verändert Bibliothek und Kurs nicht). */
  async suggestions(workflowId: string, nodeId: string): Promise<SuggestionResult | null> {
    const wf = await this.require(workflowId);
    const node = wf.nodes.find((n) => n.id === nodeId);
    if (!node?.figureId) return null;
    const [{ figures, relations }, dismissed] = await Promise.all([
      this.figures.suggestionData(),
      this.workflows.dismissedFor(workflowId, nodeId),
    ]);
    const current = figures.find((f) => f.id === node.figureId);
    if (!current) return null;

    const { mainPath } = buildLinearView(wf);
    const at = mainPath.findIndex((n) => n.id === nodeId);
    const pathNodes = at >= 0 ? mainPath.slice(0, at + 1) : [node];
    return suggestNext({
      figures,
      relations,
      current: current as SuggestionFigure,
      pathFigureIds: pathNodes.flatMap((n) => (n.figureId ? [n.figureId] : [])),
      usedFigureIds: wf.nodes.flatMap((n) => (n.figureId ? [n.figureId] : [])),
      courseLevel: wf.courseLevel,
      dismissedFigureIds: dismissed,
    });
  }

  /**
   * Übernimmt eine Figur in den Kurs und verbindet sie mit der gewählten Karte (Bewertung bleibt „ungeprüft“).
   * Linear: direkt hinter der Karte. Visual Flow: rechts daneben; im Hauptpfad nur, wenn die Karte dessen Ende ist.
   */
  async adoptSuggestion(workflowId: string, contextNodeId: string, figureId: string, mode: "linear" | "flow"): Promise<string> {
    const wf = await this.require(workflowId);
    const ctx = wf.nodes.find((n) => n.id === contextNodeId);
    if (!ctx) throw new ValidationError("Die Karte existiert nicht mehr");
    if (mode === "linear") {
      const placement: Placement = ctx.seq !== null ? { type: "after", nodeId: contextNodeId } : { type: "tray" };
      return this.addFigure(workflowId, figureId, { placement, connectFrom: contextNodeId });
    }
    const sibling = wf.connections.filter((c) => c.sourceNodeId === contextNodeId).length;
    return this.addFigure(workflowId, figureId, {
      connectFrom: contextNodeId,
      posX: ctx.posX !== null ? ctx.posX + 320 : null,
      posY: ctx.posY !== null ? ctx.posY + sibling * 170 : null,
    });
  }

  dismissSuggestion(workflowId: string, nodeId: string, figureId: string): Promise<void> {
    return this.workflows.dismiss(workflowId, nodeId, figureId, this.now());
  }

  restoreDismissed(workflowId: string, nodeId: string): Promise<void> {
    return this.workflows.restoreDismissed(workflowId, nodeId);
  }
}

export type { WorkflowNode };
