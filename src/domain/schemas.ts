import { z } from "zod";
import { CONTENT_STATUSES, FIGURE_TYPES, type FigureInput, type RelationInput } from "./types";

export class ValidationError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

const text = (max: number) => z.string().max(max, `Maximal ${max} Zeichen`);
const textList = (max = 500) => z.array(z.string().trim().min(1).max(max));

const relationSchema = z.object({
  figureId: z.string().min(1),
  description: text(1000),
  reason: text(1000),
});

const mediaChangeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("keep") }),
  z.object({ action: z.literal("remove") }),
  z.object({
    action: z.literal("set"),
    media: z.object({
      relPath: z.string().min(1),
      thumbPath: z.string().min(1),
      sha256: z.string().min(1),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
  }),
]);

export const figureInputSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Bitte einen Namen eingeben").max(120, "Maximal 120 Zeichen"),
  description: text(2000),
  difficulty: z.number().int().min(1, "Schwierigkeitsgrad 1–5").max(5, "Schwierigkeitsgrad 1–5"),
  figureType: z.enum(FIGURE_TYPES),
  contentStatus: z.enum(CONTENT_STATUSES),
  execution: text(10000),
  videoUrl: text(2000),
  aliases: textList(120),
  primaryCategoryId: z.string().nullable(),
  additionalCategoryIds: z.array(z.string()),
  tags: z.array(z.string().trim().min(1).max(40)),
  isFavorite: z.boolean(),
  dos: textList(),
  donts: textList(),
  safety: textList(),
  mistakes: textList(),
  tips: textList(),
  prerequisiteFigureIds: z.array(z.string()),
  grips: textList(120),
  skills: textList(120),
  predecessors: z.array(relationSchema),
  successors: z.array(relationSchema),
  discouraged: z.array(relationSchema),
  alternatives: z.array(relationSchema),
  illustration: mediaChangeSchema,
  photo: mediaChangeSchema,
});

export function isValidVideoUrl(value: string): boolean {
  if (!value.trim()) return true;
  try {
    const u = new URL(value.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function uniqueCi(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = raw.trim().replace(/\s+/g, " ");
    const key = v.toLocaleLowerCase("de");
    if (v && !seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

function dedupeRelations(list: RelationInput[]): RelationInput[] {
  const seen = new Set<string>();
  return list.filter((r) => (seen.has(r.figureId) ? false : (seen.add(r.figureId), true)));
}

/** Prüft und bereinigt eine Figureneingabe. Wirft `ValidationError` mit verständlicher Meldung. */
export function validateFigureInput(input: FigureInput): FigureInput {
  const trimmed = (list: string[]) => list.map((s) => s.trim()).filter(Boolean);
  const prepared: FigureInput = {
    ...input,
    name: input.name.trim(),
    description: input.description.trim(),
    videoUrl: input.videoUrl.trim(),
    aliases: uniqueCi(input.aliases),
    tags: uniqueCi(input.tags),
    dos: trimmed(input.dos),
    donts: trimmed(input.donts),
    safety: trimmed(input.safety),
    mistakes: trimmed(input.mistakes),
    tips: trimmed(input.tips),
    grips: uniqueCi(input.grips),
    skills: uniqueCi(input.skills),
    prerequisiteFigureIds: [...new Set(input.prerequisiteFigureIds)],
    predecessors: dedupeRelations(input.predecessors),
    successors: dedupeRelations(input.successors),
    discouraged: dedupeRelations(input.discouraged),
    alternatives: dedupeRelations(input.alternatives),
  };
  const parsed = figureInputSchema.safeParse(prepared);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ValidationError(issue?.message ?? "Ungültige Eingabe", String(issue?.path[0] ?? ""));
  }
  if (!isValidVideoUrl(prepared.videoUrl)) {
    throw new ValidationError("Die Video-URL muss mit http:// oder https:// beginnen", "videoUrl");
  }
  const id = input.id;
  const clean: FigureInput = { ...prepared };

  const additional = new Set(clean.additionalCategoryIds);
  if (clean.primaryCategoryId) additional.delete(clean.primaryCategoryId);
  clean.additionalCategoryIds = [...additional];

  const lists: Array<[string, string[]]> = [
    ["prerequisiteFigureIds", clean.prerequisiteFigureIds],
    ["predecessors", clean.predecessors.map((r) => r.figureId)],
    ["successors", clean.successors.map((r) => r.figureId)],
    ["discouraged", clean.discouraged.map((r) => r.figureId)],
    ["alternatives", clean.alternatives.map((r) => r.figureId)],
  ];
  for (const [field, ids] of lists) {
    if (ids.includes(id)) throw new ValidationError("Eine Figur kann nicht mit sich selbst verknüpft werden", field);
  }
  const successorIds = new Set(clean.successors.map((r) => r.figureId));
  if (clean.discouraged.some((r) => successorIds.has(r.figureId))) {
    throw new ValidationError(
      "Eine Figur kann nicht gleichzeitig empfohlene und nicht empfohlene Folgefigur sein",
      "discouraged",
    );
  }
  return clean;
}
