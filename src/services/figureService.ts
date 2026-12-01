import { z } from "zod";
import type { SqlExecutor } from "@/data/ports";
import {
  CategoryRepository,
  SettingsRepository,
  TagRepository,
  type CategoryInput,
} from "@/data/repositories/categoryRepository";
import { FigureRepository } from "@/data/repositories/figureRepository";
import { ValidationError, validateFigureInput } from "@/domain/schemas";
import {
  FIGURE_TYPES,
  type DeleteImpact,
  type Difficulty,
  type Figure,
  type FigureFilter,
  type FigureInput,
  type FigureRef,
  type FigureSummary,
  type FigureType,
  type ImportedMedia,
  type MediaChange,
} from "@/domain/types";
import type { MediaStore } from "@/platform/ports";

export const STARTER_TAG = "Starter";
const DEFAULT_ILLUSTRATION_KEY = "default_illustration";

const starterSchema = z.object({
  figures: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      level: z.number().int().min(1).max(5),
      type: z.string().optional(),
      categories: z.array(z.string()).default([]),
      description: z.string().default(""),
      aliases: z.array(z.string()).default([]),
      prerequisites: z.array(z.string()).default([]),
      dos: z.array(z.string()).default([]),
      donts: z.array(z.string()).default([]),
      safety_notes: z.array(z.string()).default([]),
      video_url: z.string().nullable().optional(),
      status: z.string().optional(),
    }),
  ),
});

type StarterFigure = z.infer<typeof starterSchema>["figures"][number];

export interface StarterImportResult {
  created: number;
  skipped: number;
  /** Bereits vorhandene Figuren, bei denen leere Felder ergänzt wurden. */
  enriched: number;
  categoriesCreated: number;
}

export interface DefaultIllustration {
  relPath: string;
  thumbPath: string;
}

function friendly(e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof ValidationError) return e;
  if (msg.includes("FOREIGN KEY")) {
    return new ValidationError("Eine verknüpfte Kategorie oder Figur existiert nicht mehr. Bitte die Auswahl prüfen.");
  }
  if (msg.includes("UNIQUE")) return new ValidationError("Dieser Eintrag existiert bereits.");
  return e instanceof Error ? e : new Error(msg);
}

export function figureMediaScope(figureId: string): string {
  return `figure-${figureId}`;
}

export class FigureService {
  readonly figures: FigureRepository;
  readonly categories: CategoryRepository;
  readonly tags: TagRepository;
  readonly settings: SettingsRepository;

  constructor(
    readonly db: SqlExecutor,
    readonly media: MediaStore,
  ) {
    this.figures = new FigureRepository(db);
    this.categories = new CategoryRepository(db);
    this.tags = new TagRepository(db);
    this.settings = new SettingsRepository(db);
  }

  // ---- Lesen ----------------------------------------------------------------------------------

  list(filter: FigureFilter): Promise<FigureSummary[]> {
    return this.figures.list(filter);
  }

  get(id: string): Promise<Figure | null> {
    return this.figures.get(id);
  }

  listRefs(): Promise<FigureRef[]> {
    return this.figures.listRefs();
  }

  count(): Promise<number> {
    return this.figures.count();
  }

  difficultyDistribution(): Promise<number[]> {
    return this.figures.difficultyDistribution();
  }

  newInput(defaults: Partial<FigureInput> = {}): FigureInput {
    return {
      id: crypto.randomUUID(),
      name: "",
      description: "",
      difficulty: 1,
      figureType: "trick",
      contentStatus: "reviewed",
      execution: "",
      videoUrl: "",
      aliases: [],
      primaryCategoryId: null,
      additionalCategoryIds: [],
      tags: [],
      isFavorite: false,
      dos: [],
      donts: [],
      safety: [],
      mistakes: [],
      tips: [],
      prerequisiteFigureIds: [],
      grips: [],
      skills: [],
      predecessors: [],
      successors: [],
      discouraged: [],
      alternatives: [],
      illustration: { action: "keep" },
      photo: { action: "keep" },
      ...defaults,
    };
  }

  async inputFor(id: string): Promise<FigureInput | null> {
    const figure = await this.figures.get(id);
    return figure ? FigureRepository.toInput(figure) : null;
  }

  // ---- Schreiben ------------------------------------------------------------------------------

  /** Speichert (Neuanlage oder Änderung) und räumt ersetzte Bilddateien auf. Gibt die ID zurück. */
  async save(input: FigureInput): Promise<string> {
    const clean = validateFigureInput(input);
    const before = (await this.figures.exists(clean.id)) ? await this.figures.mediaPathsOf(clean.id) : [];
    try {
      await this.figures.save(clean);
    } catch (e) {
      throw friendly(e);
    }
    await this.deleteIfUnreferenced(before);
    return clean.id;
  }

  async getDeleteImpact(id: string): Promise<DeleteImpact> {
    return this.figures.deleteImpact(id);
  }

  async remove(id: string): Promise<void> {
    const impact = await this.figures.deleteImpact(id);
    if (impact.usedInWorkflows.length > 0) {
      throw new ValidationError(
        `Die Figur wird in ${impact.usedInWorkflows.length === 1 ? "dem Kurs" : "den Kursen"} ${impact.usedInWorkflows
          .map((w) => `„${w.name}“`)
          .join(", ")} verwendet. Bitte entferne sie dort zuerst.`,
      );
    }
    const paths = await this.figures.mediaPathsOf(id);
    await this.figures.delete(id);
    await this.deleteIfUnreferenced(paths);
  }

  /** Kopie mit gleichen Inhalten. Beziehungen und Favorit werden bewusst nicht übernommen. */
  async duplicate(id: string): Promise<string> {
    const figure = await this.figures.get(id);
    if (!figure) throw new ValidationError("Die Figur existiert nicht mehr");
    const base = FigureRepository.toInput(figure);
    const shared = (m: Figure["illustration"]): MediaChange =>
      m ? { action: "set", media: { relPath: m.relPath, thumbPath: m.thumbPath, sha256: m.sha256, width: m.width, height: m.height } } : { action: "keep" };
    const copy: FigureInput = {
      ...base,
      id: crypto.randomUUID(),
      name: `${figure.name} (Kopie)`,
      isFavorite: false,
      predecessors: [],
      successors: [],
      discouraged: [],
      alternatives: [],
      illustration: shared(figure.illustration),
      photo: shared(figure.photo),
    };
    return this.save(copy);
  }

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    await this.figures.setFavorite(id, favorite);
  }

  // ---- Medien ---------------------------------------------------------------------------------

  async importFigureImage(figureId: string, sourcePath: string): Promise<ImportedMedia> {
    return this.media.importImage(sourcePath, figureMediaScope(figureId));
  }

  /** Räumt Dateien auf, die im Editor importiert wurden, aber nicht (mehr) verwendet werden. */
  async cleanupImports(imports: ImportedMedia[]): Promise<void> {
    await this.deleteIfUnreferenced(imports.flatMap((m) => [m.relPath, m.thumbPath]));
  }

  private async deleteIfUnreferenced(paths: string[]): Promise<void> {
    const orphans = await this.figures.unreferencedPaths(paths);
    if (orphans.length > 0) await this.media.deleteFiles(orphans);
  }

  /** Dateien im Medienordner, die keine Figur und keine Einstellung mehr verwendet. */
  async findOrphanedMedia(): Promise<string[]> {
    return this.figures.unreferencedPaths(await this.media.listFiles());
  }

  async removeOrphanedMedia(): Promise<number> {
    const orphans = await this.findOrphanedMedia();
    await this.media.deleteFiles(orphans);
    return orphans.length;
  }

  async getDefaultIllustration(): Promise<DefaultIllustration | null> {
    return this.settings.get<DefaultIllustration>(DEFAULT_ILLUSTRATION_KEY);
  }

  async setDefaultIllustration(sourcePath: string): Promise<DefaultIllustration> {
    const previous = await this.getDefaultIllustration();
    const imported = await this.media.importImage(sourcePath, "defaults");
    const value: DefaultIllustration = { relPath: imported.relPath, thumbPath: imported.thumbPath };
    await this.settings.set(DEFAULT_ILLUSTRATION_KEY, value);
    if (previous) await this.deleteIfUnreferenced([previous.relPath, previous.thumbPath]);
    return value;
  }

  async clearDefaultIllustration(): Promise<void> {
    const previous = await this.getDefaultIllustration();
    await this.settings.remove(DEFAULT_ILLUSTRATION_KEY);
    if (previous) await this.deleteIfUnreferenced([previous.relPath, previous.thumbPath]);
  }

  // ---- Kategorien -----------------------------------------------------------------------------

  createCategory(input: CategoryInput): Promise<string> {
    return this.categories.create(input);
  }
  updateCategory(id: string, input: CategoryInput): Promise<void> {
    return this.categories.update(id, input);
  }
  deleteCategory(id: string): Promise<void> {
    return this.categories.delete(id);
  }

  // ---- Beispieldaten --------------------------------------------------------------------------

  /** Importiert die Starter-Figuren als Entwurf. Bereits importierte Figuren werden übersprungen. */
  async importStarter(raw: unknown): Promise<StarterImportResult> {
    const parsed = starterSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError("Die Starterdaten sind ungültig");

    const categories = await this.categories.list();
    const byName = new Map(categories.map((c) => [c.name.toLocaleLowerCase("de"), c.id]));
    let categoriesCreated = 0;
    let created = 0;
    let skipped = 0;
    let enriched = 0;
    for (const f of parsed.data.figures) {
      const existingId = await this.figures.findIdBySourceKey(f.id);
      if (existingId) {
        if (await this.fillEmptyFields(existingId, f)) enriched++;
        else skipped++;
        continue;
      }
      const ids: string[] = [];
      for (const name of f.categories) {
        const key = name.trim().toLocaleLowerCase("de");
        let id = byName.get(key);
        if (!id) {
          id = await this.categories.create({ name, description: "", color: "#a855f7", icon: null });
          byName.set(key, id);
          categoriesCreated++;
        }
        ids.push(id);
      }
      const figureType: FigureType = (FIGURE_TYPES as readonly string[]).includes(f.type ?? "")
        ? (f.type as FigureType)
        : "other";
      const input = this.newInput({
        name: f.name.trim(),
        description: f.description,
        difficulty: f.level as Difficulty,
        figureType,
        contentStatus: f.status === "reviewed" ? "reviewed" : "draft",
        aliases: f.aliases,
        primaryCategoryId: ids[0] ?? null,
        additionalCategoryIds: ids.slice(1),
        tags: [STARTER_TAG],
        dos: f.dos,
        donts: f.donts,
        safety: f.safety_notes,
        skills: f.prerequisites,
        videoUrl: f.video_url ?? "",
      });
      await this.figures.save(validateFigureInput(input), { sourceKey: f.id });
      created++;
    }
    return { created, skipped, enriched, categoriesCreated };
  }

  /** Ergänzt bei einer bereits importierten Figur nur Felder, die leer sind. Vorhandene Eingaben bleiben unverändert. */
  private async fillEmptyFields(id: string, f: StarterFigure): Promise<boolean> {
    const input = await this.inputFor(id);
    if (!input) return false;
    const fill = <K extends "aliases" | "dos" | "donts" | "safety" | "skills">(key: K, values: string[]) => {
      // Ältere Starterdaten enthielten Figuren-IDs (z. B. "fig-003") statt Namen als Voraussetzung
      const placeholder = key === "skills" && input.skills.length > 0 && input.skills.every((s) => /^fig-\d+$/.test(s));
      if ((input[key].length === 0 || placeholder) && values.length > 0) {
        input[key] = values as FigureInput[K];
        return true;
      }
      return false;
    };
    const changed = [
      fill("aliases", f.aliases),
      fill("dos", f.dos),
      fill("donts", f.donts),
      fill("safety", f.safety_notes),
      fill("skills", f.prerequisites),
    ].some(Boolean);
    if (!changed) return false;
    await this.figures.save(validateFigureInput(input));
    return true;
  }
}
