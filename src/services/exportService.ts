import { z } from "zod";
import type { SqlExecutor } from "@/data/ports";
import { ValidationError } from "@/domain/schemas";
import {
  CONTENT_STATUSES,
  FIGURE_TYPES,
  type Difficulty,
  type FigureInput,
  type RelationInput,
} from "@/domain/types";
import { CONNECTION_RATINGS, COURSE_LEVELS, type Workflow, type WorkflowNode } from "@/domain/workflow";
import type { FigureService } from "./figureService";

import type { WorkflowService } from "./workflowService";

export const EXPORT_FORMAT = "pole-position-export";
export const EXPORT_VERSION = 1;

const text = z.string().max(20000);
const list = z.array(z.string().max(2000)).max(500);
const relation = z.object({ figureId: z.string().min(1), description: text, reason: text });

const figureSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  description: text,
  difficulty: z.number().int().min(1).max(5),
  figureType: z.enum(FIGURE_TYPES),
  contentStatus: z.enum(CONTENT_STATUSES),
  execution: text,
  videoUrl: text,
  aliases: list,
  categories: list,
  primaryCategory: z.string().nullable(),
  tags: list,
  isFavorite: z.boolean(),
  dos: list,
  donts: list,
  safety: list,
  mistakes: list,
  tips: list,
  prerequisiteFigureIds: list,
  grips: list,
  skills: list,
  predecessors: z.array(relation).max(500),
  successors: z.array(relation).max(500),
  discouraged: z.array(relation).max(500),
  alternatives: z.array(relation).max(500),
  illustration: z.string().max(500).nullable(),
  photo: z.string().max(500).nullable(),
});

const nullableMinutes = z.number().int().min(0).max(1440).nullable();

const workflowSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  description: text,
  courseLevel: z.enum(COURSE_LEVELS),
  estimatedDurationMin: nullableMinutes,
  goal: text,
  notes: text,
  sections: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().trim().min(1).max(120),
        description: text,
        notes: text,
        plannedDurationMin: nullableMinutes,
        position: z.number().int(),
      }),
    )
    .max(200),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1),
        kind: z.enum(["figure", "note"]),
        figureId: z.string().nullable(),
        figureName: z.string().max(200),
        label: z.string().max(200),
        sectionId: z.string().nullable(),
        seq: z.number().int().nullable(),
        durationMin: nullableMinutes,
        notes: text,
        posX: z.number().nullable(),
        posY: z.number().nullable(),
      }),
    )
    .max(2000),
  connections: z
    .array(
      z.object({
        sourceNodeId: z.string().min(1),
        targetNodeId: z.string().min(1),
        rating: z.enum(CONNECTION_RATINGS),
        description: text,
        prerequisites: text,
        technicalNotes: text,
        alternativeNotes: text,
      }),
    )
    .max(5000),
});

const categorySchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: text,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  icon: z.string().max(40).nullable(),
});

export const exportFileSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.string(),
  categories: z.array(categorySchema).max(500).default([]),
  figures: z.array(figureSchema).max(20000).default([]),
  workflows: z.array(workflowSchema).max(5000).default([]),
});

export type ExportFile = z.infer<typeof exportFileSchema>;
type ExportFigure = ExportFile["figures"][number];
type ExportWorkflow = ExportFile["workflows"][number];

export type ConflictStrategy = "skip" | "copy";

export interface ImportPreview {
  figures: { total: number; newCount: number; existing: number };
  workflows: { total: number; newCount: number; existing: number };
  categoriesToCreate: string[];
  hasImages: boolean;
}

export interface ImportReport {
  figuresCreated: number;
  figuresSkipped: number;
  figuresCopied: number;
  categoriesCreated: number;
  imagesImported: number;
  workflowsCreated: number;
  workflowsSkipped: number;
  /** Namen von Figuren, die in Kursen vorkommen, aber nicht gefunden wurden (Karte wurde zur freien Karte). */
  missingFigures: string[];
  warnings: string[];
}

export interface ExportResult {
  json: string;
  /** Relative Pfade der Bilder, die mit in ein ZIP gehören. */
  mediaPaths: string[];
  figureCount: number;
  workflowCount: number;
}

const nocase = (s: string) => s.toLocaleLowerCase("de");

export class ExportService {
  constructor(
    private readonly db: SqlExecutor,
    private readonly figures: FigureService,
    private readonly planner: WorkflowService,
  ) {}

  // ---- Export ---------------------------------------------------------------------------------

  private async figureEntry(
    id: string,
    categoryMap: Map<string, ExportFile["categories"][number]>,
    allCategories: Awaited<ReturnType<FigureService["categories"]["list"]>>,
  ): Promise<{ entry: ExportFigure; media: string[] } | null> {
    const f = await this.figures.get(id);
    if (!f) return null;
    const input = await this.figures.inputFor(id);
    if (!input) return null;
    for (const c of f.categories) {
      const full = allCategories.find((x) => x.id === c.id);
      if (full && !categoryMap.has(nocase(full.name))) {
        categoryMap.set(nocase(full.name), { name: full.name, description: full.description, color: full.color, icon: full.icon });
      }
    }
    const rel = (l: RelationInput[]) => l.map((r) => ({ figureId: r.figureId, description: r.description, reason: r.reason }));
    return {
      entry: {
        id: f.id,
        name: f.name,
        description: f.description,
        difficulty: f.difficulty,
        figureType: f.figureType,
        contentStatus: f.contentStatus,
        execution: f.execution,
        videoUrl: f.videoUrl,
        aliases: f.aliases,
        categories: f.categories.filter((c) => !c.isPrimary).map((c) => c.name),
        primaryCategory: f.primaryCategory?.name ?? null,
        tags: f.tags,
        isFavorite: f.isFavorite,
        dos: f.dos,
        donts: f.donts,
        safety: f.safety,
        mistakes: f.mistakes,
        tips: f.tips,
        prerequisiteFigureIds: input.prerequisiteFigureIds,
        grips: f.grips,
        skills: f.skills,
        predecessors: rel(input.predecessors),
        successors: rel(input.successors),
        discouraged: rel(input.discouraged),
        alternatives: rel(input.alternatives),
        illustration: f.illustration?.relPath ?? null,
        photo: f.photo?.relPath ?? null,
      },
      media: [f.illustration, f.photo].flatMap((m) => (m ? [m.relPath] : [])),
    };
  }

  private async workflowEntry(id: string): Promise<ExportWorkflow | null> {
    const wf = await this.planner.get(id);
    if (!wf) return null;
    return {
      id: wf.id,
      name: wf.name,
      description: wf.description,
      courseLevel: wf.courseLevel,
      estimatedDurationMin: wf.estimatedDurationMin,
      goal: wf.goal,
      notes: wf.notes,
      sections: wf.sections.map((s) => ({ id: s.id, name: s.name, description: s.description, notes: s.notes, plannedDurationMin: s.plannedDurationMin, position: s.position })),
      nodes: wf.nodes.map((n) => ({
        id: n.id,
        kind: n.kind,
        figureId: n.figureId,
        figureName: n.figure?.name ?? "",
        label: n.label,
        sectionId: n.sectionId,
        seq: n.seq,
        durationMin: n.durationMin,
        notes: n.notes,
        posX: n.posX,
        posY: n.posY,
      })),
      connections: wf.connections.map((c) => ({
        sourceNodeId: c.sourceNodeId,
        targetNodeId: c.targetNodeId,
        rating: c.rating,
        description: c.description,
        prerequisites: c.prerequisites,
        technicalNotes: c.technicalNotes,
        alternativeNotes: c.alternativeNotes,
      })),
    };
  }

  /**
   * Exportiert Figuren (alle oder eine Auswahl) und/oder Kurse. Bei Kursen können die verwendeten
   * Figuren mit exportiert werden, damit der Kurs auch auf einem anderen Rechner vollständig ist.
   */
  async export(opts: { figureIds?: string[] | "all"; workflowIds?: string[]; includeUsedFigures?: boolean }): Promise<ExportResult> {
    const workflows: ExportWorkflow[] = [];
    for (const id of opts.workflowIds ?? []) {
      const w = await this.workflowEntry(id);
      if (w) workflows.push(w);
    }
    let figureIds = new Set<string>();
    if (opts.figureIds === "all") figureIds = new Set((await this.figures.listRefs()).map((f) => f.id));
    else for (const id of opts.figureIds ?? []) figureIds.add(id);
    if (opts.includeUsedFigures) {
      for (const w of workflows) for (const n of w.nodes) if (n.figureId) figureIds.add(n.figureId);
    }

    const categoryMap = new Map<string, ExportFile["categories"][number]>();
    const figures: ExportFigure[] = [];
    const mediaPaths: string[] = [];
    const allCategories = await this.figures.categories.list();
    for (const id of figureIds) {
      const e = await this.figureEntry(id, categoryMap, allCategories);
      if (e) {
        figures.push(e.entry);
        mediaPaths.push(...e.media);
      }
    }
    figures.sort((a, b) => a.name.localeCompare(b.name, "de"));

    const file: ExportFile = {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      categories: [...categoryMap.values()],
      figures,
      workflows,
    };
    return { json: JSON.stringify(file, null, 2), mediaPaths: [...new Set(mediaPaths)], figureCount: figures.length, workflowCount: workflows.length };
  }

  // ---- Import ---------------------------------------------------------------------------------

  parse(raw: string): ExportFile {
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new ValidationError("Die Datei ist keine gültige pole-position-Exportdatei (kein JSON)");
    }
    if (typeof data === "object" && data && (data as { format?: unknown }).format !== EXPORT_FORMAT) {
      throw new ValidationError("Die Datei ist keine pole-position-Exportdatei");
    }
    const parsed = exportFileSchema.safeParse(data);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(`Die Exportdatei ist ungültig oder von einer neueren Version (${issue?.path.join(".") || "Format"}: ${issue?.message ?? "unbekannt"})`);
    }
    return parsed.data;
  }

  async preview(file: ExportFile): Promise<ImportPreview> {
    const categories = await this.figures.categories.list();
    const known = new Set(categories.map((c) => nocase(c.name)));
    let existingFigures = 0;
    for (const f of file.figures) if (await this.figures.figures.exists(f.id)) existingFigures++;
    let existingWorkflows = 0;
    for (const w of file.workflows) if (await this.planner.get(w.id)) existingWorkflows++;
    const missingCats = new Set<string>();
    for (const f of file.figures) for (const n of [f.primaryCategory, ...f.categories]) if (n && !known.has(nocase(n))) missingCats.add(n);
    return {
      figures: { total: file.figures.length, newCount: file.figures.length - existingFigures, existing: existingFigures },
      workflows: { total: file.workflows.length, newCount: file.workflows.length - existingWorkflows, existing: existingWorkflows },
      categoriesToCreate: [...missingCats],
      hasImages: file.figures.some((f) => f.illustration || f.photo),
    };
  }

  /**
   * Importiert Figuren und Kurse. Bereits vorhandene Einträge (gleiche ID) werden übersprungen oder als Kopie
   * angelegt – bestehende Daten werden nie überschrieben. Nicht auflösbare Verweise werden gemeldet.
   */
  async import(file: ExportFile, opts: { onConflict: ConflictStrategy; mediaDir?: string | null }): Promise<ImportReport> {
    const report: ImportReport = {
      figuresCreated: 0,
      figuresSkipped: 0,
      figuresCopied: 0,
      categoriesCreated: 0,
      imagesImported: 0,
      workflowsCreated: 0,
      workflowsSkipped: 0,
      missingFigures: [],
      warnings: [],
    };

    // Kategorien
    const catByName = new Map((await this.figures.categories.list()).map((c) => [nocase(c.name), c.id]));
    const catData = new Map(file.categories.map((c) => [nocase(c.name), c]));
    const categoryId = async (name: string): Promise<string> => {
      const key = nocase(name);
      let id = catByName.get(key);
      if (!id) {
        const d = catData.get(key);
        id = await this.figures.createCategory({ name, description: d?.description ?? "", color: d?.color ?? "#a855f7", icon: d?.icon ?? null });
        catByName.set(key, id);
        report.categoriesCreated++;
      }
      return id;
    };

    // Figuren: erster Durchgang (ohne Beziehungen)
    const idMap = new Map<string, string>();
    const created: Array<{ file: ExportFigure; id: string }> = [];
    for (const f of file.figures) {
      const exists = await this.figures.figures.exists(f.id);
      if (exists && opts.onConflict === "skip") {
        idMap.set(f.id, f.id);
        report.figuresSkipped++;
        continue;
      }
      const id = exists ? crypto.randomUUID() : f.id;
      idMap.set(f.id, id);
      const primary = f.primaryCategory ? await categoryId(f.primaryCategory) : null;
      const additional: string[] = [];
      for (const n of f.categories) additional.push(await categoryId(n));
      const input: FigureInput = this.figures.newInput({
        id,
        name: f.name,
        description: f.description,
        difficulty: f.difficulty as Difficulty,
        figureType: f.figureType,
        contentStatus: f.contentStatus,
        execution: f.execution,
        videoUrl: f.videoUrl,
        aliases: f.aliases,
        primaryCategoryId: primary,
        additionalCategoryIds: additional,
        tags: f.tags,
        isFavorite: f.isFavorite,
        dos: f.dos,
        donts: f.donts,
        safety: f.safety,
        mistakes: f.mistakes,
        tips: f.tips,
        grips: f.grips,
        skills: f.skills,
      });
      for (const kind of ["illustration", "photo"] as const) {
        const rel = f[kind];
        if (!rel || !opts.mediaDir) continue;
        try {
          const imported = await this.figures.importFigureImage(id, `${opts.mediaDir}/media/${rel}`);
          input[kind] = { action: "set", media: imported };
          report.imagesImported++;
        } catch (e) {
          report.warnings.push(`Bild von „${f.name}“ konnte nicht übernommen werden: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      try {
        await this.figures.save(input);
        created.push({ file: f, id });
        if (exists) report.figuresCopied++;
        else report.figuresCreated++;
      } catch (e) {
        idMap.delete(f.id);
        report.warnings.push(`Figur „${f.name}“ wurde nicht importiert: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // Zweiter Durchgang: Voraussetzungen und Beziehungen (nur zu Figuren, die es gibt)
    const resolve = async (fileId: string): Promise<string | null> => {
      const mapped = idMap.get(fileId);
      if (mapped) return mapped;
      return (await this.figures.figures.exists(fileId)) ? fileId : null;
    };
    for (const { file: f, id } of created) {
      let dropped = 0;
      const mapRel = async (l: RelationInput[]): Promise<RelationInput[]> => {
        const out: RelationInput[] = [];
        for (const r of l) {
          const target = await resolve(r.figureId);
          if (target && target !== id) out.push({ ...r, figureId: target });
          else dropped++;
        }
        return out;
      };
      const prereq: string[] = [];
      for (const pid of f.prerequisiteFigureIds) {
        const t = await resolve(pid);
        if (t && t !== id) prereq.push(t);
        else dropped++;
      }
      const input = await this.figures.inputFor(id);
      if (!input) continue;
      const withRelations: FigureInput = {
        ...input,
        prerequisiteFigureIds: prereq,
        predecessors: await mapRel(f.predecessors),
        successors: await mapRel(f.successors),
        discouraged: await mapRel(f.discouraged),
        alternatives: await mapRel(f.alternatives),
      };
      try {
        await this.figures.save(withRelations);
      } catch (e) {
        report.warnings.push(`Beziehungen von „${f.name}“ wurden nicht übernommen: ${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      if (dropped > 0) report.warnings.push(`„${f.name}“: ${dropped} Verweis(e) auf Figuren, die nicht vorhanden sind, wurden nicht übernommen.`);
    }

    // Kurse
    const missing = new Set<string>();
    for (const w of file.workflows) {
      const exists = !!(await this.planner.get(w.id));
      if (exists && opts.onConflict === "skip") {
        report.workflowsSkipped++;
        continue;
      }
      const newId = exists ? crypto.randomUUID() : w.id;
      const nodes: WorkflowNode[] = [];
      for (const n of w.nodes) {
        let figureId: string | null = null;
        if (n.kind === "figure") {
          figureId = n.figureId ? await resolve(n.figureId) : null;
          if (!figureId && n.figureName) {
            const byName = await this.db.query("SELECT id FROM figures WHERE name = ? COLLATE NOCASE LIMIT 1", [n.figureName]);
            figureId = (byName[0]?.id as string | undefined) ?? null;
          }
        }
        const isFigure = n.kind === "figure" && figureId !== null;
        if (n.kind === "figure" && !figureId) missing.add(n.figureName || "Unbekannte Figur");
        nodes.push({
          id: n.id,
          kind: isFigure ? "figure" : "note",
          figureId: isFigure ? figureId : null,
          label: isFigure ? "" : n.kind === "note" ? n.label : `${n.figureName || "Unbekannte Figur"} (Figur fehlt)`,
          sectionId: n.sectionId,
          seq: n.seq,
          durationMin: n.durationMin,
          notes: n.notes,
          posX: n.posX,
          posY: n.posY,
          figure: null,
        });
      }
      const nodeIds = new Set(nodes.map((n) => n.id));
      const source: Workflow = {
        id: w.id,
        name: exists ? `${w.name} (Import)` : w.name,
        description: w.description,
        courseLevel: w.courseLevel,
        estimatedDurationMin: w.estimatedDurationMin,
        goal: w.goal,
        notes: w.notes,
        createdAt: "",
        updatedAt: "",
        sections: w.sections,
        nodes,
        connections: w.connections
          .filter((c) => nodeIds.has(c.sourceNodeId) && nodeIds.has(c.targetNodeId) && c.sourceNodeId !== c.targetNodeId)
          .map((c, i) => ({ id: `c${i}`, ...c })),
      };
      try {
        await this.planner.workflows.duplicate(source, newId, source.name, new Date().toISOString());
        report.workflowsCreated++;
      } catch (e) {
        report.warnings.push(`Kurs „${w.name}“ wurde nicht importiert: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    report.missingFigures = [...missing];
    return report;
  }
}
