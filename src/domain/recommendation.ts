import { COURSE_LEVEL_LABELS, COURSE_LEVEL_RANGE, type CourseLevel } from "./workflow";
import type { CategoryRef, Difficulty, FigureType } from "./types";

/**
 * Smart Suggestions: regelbasiert, vollständig lokal und nachvollziehbar.
 * Kandidaten stammen ausschließlich aus der Bibliothek. Nur ausdrücklich hinterlegte Beziehungen
 * (Trainerin) können „Empfohlen“ ergeben; reine Heuristik ergibt höchstens „Möglicherweise passend“.
 * Die Funktion verändert nichts.
 */

export type SuggestionTier = "recommended" | "maybe" | "check_prerequisites" | "not_recommended";

export const SUGGESTION_TIER_LABELS: Record<SuggestionTier, string> = {
  recommended: "Empfohlen",
  maybe: "Möglicherweise passend",
  check_prerequisites: "Voraussetzungen überprüfen",
  not_recommended: "Nicht empfohlen",
};

export const SUGGESTION_TIER_ORDER: SuggestionTier[] = ["recommended", "maybe", "check_prerequisites", "not_recommended"];

/** Tags, die keine inhaltliche Ähnlichkeit ausdrücken (z. B. Markierung der Beispieldaten). */
const IGNORED_TAGS = new Set(["starter"]);

export interface SuggestionFigure {
  id: string;
  name: string;
  difficulty: Difficulty;
  figureType: FigureType;
  primaryCategory: CategoryRef | null;
  categories: CategoryRef[];
  tags: string[];
  thumbPath: string | null;
  isFavorite: boolean;
  /** Figuren, die laut Bibliothek vorher beherrscht werden sollten. */
  prerequisiteFigureIds: string[];
  /** Hat die Figur überhaupt Voraussetzungs-Angaben (Figuren, Griffarten, Fähigkeiten)? */
  hasPrerequisiteInfo: boolean;
}

export interface SuggestionRelation {
  fromId: string;
  toId: string;
  type: "recommended_successor" | "discouraged_successor" | "alternative" | "combination";
  description: string;
  reason: string;
}

export interface SuggestionContext {
  figures: SuggestionFigure[];
  relations: SuggestionRelation[];
  current: SuggestionFigure;
  /** Figuren im Ablauf bis einschließlich der aktuellen Karte (für die Prüfung der Voraussetzungen). */
  pathFigureIds: string[];
  /** Alle Figuren, die der Kurs bereits verwendet. */
  usedFigureIds: string[];
  courseLevel: CourseLevel;
  dismissedFigureIds?: string[];
}

export type ReasonPolarity = "positive" | "negative" | "neutral";

export interface SuggestionReason {
  code: string;
  polarity: ReasonPolarity;
  text: string;
}

export interface Suggestion {
  figure: SuggestionFigure;
  tier: SuggestionTier;
  score: number;
  reasons: SuggestionReason[];
  /** Ausdrücklich hinterlegte Beziehung (nur dann kann „Empfohlen“ entstehen). */
  explicit: SuggestionRelation | null;
}

export interface SuggestionResult {
  items: Suggestion[];
  /** Hat die aktuelle Figur überhaupt hinterlegte Beziehungen? */
  hasRelationsForCurrent: boolean;
  dismissedCount: number;
}

const MAYBE_THRESHOLD = 4;
const MAX_MAYBE = 12;

const pos = (code: string, text: string): SuggestionReason => ({ code, polarity: "positive", text });
const neg = (code: string, text: string): SuggestionReason => ({ code, polarity: "negative", text });
const neu = (code: string, text: string): SuggestionReason => ({ code, polarity: "neutral", text });

function withReason(base: string, reason: string): string {
  return reason.trim() ? `${base} – „${reason.trim()}“` : base;
}

export function suggestNext(ctx: SuggestionContext): SuggestionResult {
  const { current } = ctx;
  const dismissed = new Set(ctx.dismissedFigureIds ?? []);
  const used = new Set(ctx.usedFigureIds);
  const path = new Set(ctx.pathFigureIds);
  const byId = new Map(ctx.figures.map((f) => [f.id, f]));
  const [minLevel, maxLevel] = COURSE_LEVEL_RANGE[ctx.courseLevel];

  const relationsOf = (otherId: string) =>
    ctx.relations.filter(
      (r) =>
        (r.fromId === current.id && r.toId === otherId) ||
        (r.type === "alternative" || r.type === "combination" ? r.fromId === otherId && r.toId === current.id : false),
    );

  const hasRelationsForCurrent = ctx.relations.some(
    (r) => r.fromId === current.id && (r.type === "recommended_successor" || r.type === "discouraged_successor"),
  );

  let dismissedCount = 0;
  const items: Suggestion[] = [];

  for (const candidate of ctx.figures) {
    if (candidate.id === current.id) continue;
    if (dismissed.has(candidate.id)) {
      dismissedCount++;
      continue;
    }

    const reasons: SuggestionReason[] = [];
    let score = 0;
    let relatedness = 0;
    const rels = relationsOf(candidate.id);
    const recommended = rels.find((r) => r.type === "recommended_successor") ?? null;
    const discouraged = rels.find((r) => r.type === "discouraged_successor") ?? null;
    const alternative = rels.find((r) => r.type === "alternative" || r.type === "combination") ?? null;

    if (recommended) {
      score += 10;
      reasons.push(pos("explicit_successor", withReason("Als Folgefigur hinterlegt", recommended.reason)));
      if (recommended.description.trim()) reasons.push(neu("transition_note", `Übergang: ${recommended.description.trim()}`));
    }
    if (discouraged) {
      reasons.push(neg("explicit_discouraged", withReason("Als nicht empfohlene Folgefigur hinterlegt", discouraged.reason)));
    }
    if (alternative) {
      score += 3;
      relatedness++;
      reasons.push(
        pos(
          alternative.type === "alternative" ? "alternative" : "combination",
          alternative.type === "alternative" ? "Als alternative Figur hinterlegt" : "Als Kombinationsmöglichkeit hinterlegt",
        ),
      );
    }

    // Gemeinsame Merkmale
    if (current.primaryCategory && candidate.primaryCategory?.id === current.primaryCategory.id) {
      score += 2;
      relatedness++;
      reasons.push(pos("same_primary_category", `Gleiche Hauptkategorie (${current.primaryCategory.name})`));
    }
    const currentCats = new Set(current.categories.map((c) => c.id));
    const samePrimary = !!current.primaryCategory && candidate.primaryCategory?.id === current.primaryCategory.id;
    const sharedExtra = candidate.categories.filter((c) => currentCats.has(c.id) && !(samePrimary && c.id === current.primaryCategory?.id));
    if (sharedExtra.length > 0) {
      score += Math.min(sharedExtra.length, 2);
      relatedness++;
      reasons.push(pos("shared_category", `Gemeinsame Kategorie: ${sharedExtra.map((c) => c.name).join(", ")}`));
    }
    const currentTags = new Set(current.tags.map((t) => t.toLocaleLowerCase("de")).filter((t) => !IGNORED_TAGS.has(t)));
    const sharedTags = candidate.tags.filter((t) => currentTags.has(t.toLocaleLowerCase("de")) && !IGNORED_TAGS.has(t.toLocaleLowerCase("de")));
    if (sharedTags.length > 0) {
      score += Math.min(sharedTags.length, 2);
      relatedness++;
      reasons.push(pos("shared_tags", `Gemeinsame Tags: ${sharedTags.join(", ")}`));
    }
    if (candidate.figureType === "transition" && current.figureType !== "transition") {
      score += 1;
      relatedness++;
      reasons.push(pos("transition_type", "Übergangsfigur"));
    } else if (candidate.figureType === current.figureType) {
      score += 1;
      relatedness++;
      reasons.push(pos("same_type", "Gleicher Figurentyp"));
    }

    // Schwierigkeitsgrad
    const delta = candidate.difficulty - current.difficulty;
    if (delta >= 3) {
      score -= 3;
      reasons.push(neg("difficulty_jump", `Großer Sprung im Schwierigkeitsgrad (Level ${current.difficulty} → ${candidate.difficulty})`));
    } else if (delta === 2) {
      score -= 1;
      reasons.push(neg("difficulty_step", `Deutlich schwerer (Level ${current.difficulty} → ${candidate.difficulty})`));
    } else if (Math.abs(delta) <= 1) {
      score += 2;
      reasons.push(pos("similar_difficulty", "Ähnlicher Schwierigkeitsgrad"));
    }

    // Kurslevel
    if (candidate.difficulty >= minLevel && candidate.difficulty <= maxLevel) {
      if (ctx.courseLevel !== "mixed") {
        score += 2;
        reasons.push(pos("course_level_fit", `Passt zum Kurslevel ${COURSE_LEVEL_LABELS[ctx.courseLevel]}`));
      }
    } else {
      score -= 3;
      reasons.push(neg("course_level_mismatch", `Level ${candidate.difficulty} liegt außerhalb des Kurslevels ${COURSE_LEVEL_LABELS[ctx.courseLevel]}`));
    }

    if (used.has(candidate.id)) {
      score -= 4;
      reasons.push(neg("already_used", "Bereits im Kurs verwendet"));
    }

    // Voraussetzungen
    const missing = candidate.prerequisiteFigureIds.filter((id) => !path.has(id));
    if (missing.length > 0) {
      const names = missing.map((id) => byId.get(id)?.name ?? "Unbekannte Figur");
      reasons.push(neg("missing_prerequisites", `Voraussetzung fehlt im bisherigen Ablauf: ${names.join(", ")}`));
    } else if (candidate.prerequisiteFigureIds.length > 0) {
      reasons.push(pos("prerequisites_present", "Benötigte Figuren sind bereits im Ablauf"));
    }
    if (!candidate.hasPrerequisiteInfo) {
      reasons.push(neu("no_prerequisite_info", "Keine Voraussetzungen hinterlegt – bitte selbst prüfen"));
    }

    let tier: SuggestionTier | null = null;
    if (discouraged) tier = "not_recommended";
    else if (missing.length > 0 && (recommended || (relatedness > 0 && score >= MAYBE_THRESHOLD))) tier = "check_prerequisites";
    else if (recommended) tier = "recommended";
    else if (relatedness > 0 && score >= MAYBE_THRESHOLD) tier = "maybe";

    if (!tier) continue;
    items.push({ figure: candidate, tier, score, reasons, explicit: recommended ?? discouraged ?? alternative });
  }

  const tierRank = new Map(SUGGESTION_TIER_ORDER.map((t, i) => [t, i]));
  items.sort(
    (a, b) =>
      tierRank.get(a.tier)! - tierRank.get(b.tier)! || b.score - a.score || a.figure.name.localeCompare(b.figure.name, "de"),
  );

  // „Möglicherweise passend“ begrenzen, damit die Liste überschaubar bleibt
  let maybe = 0;
  const limited = items.filter((i) => (i.tier === "maybe" ? ++maybe <= MAX_MAYBE : true));
  return { items: limited, hasRelationsForCurrent, dismissedCount };
}
