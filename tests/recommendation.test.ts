import { describe, expect, it } from "vitest";
import { suggestNext, type SuggestionFigure, type SuggestionRelation } from "@/domain/recommendation";

let counter = 0;
function fig(name: string, patch: Partial<SuggestionFigure> = {}): SuggestionFigure {
  const cat = { id: "cat-spins", name: "Spins", color: "#fff", icon: null, isPrimary: true };
  return {
    id: `f-${name}-${++counter}`,
    name,
    difficulty: 2,
    figureType: "trick",
    primaryCategory: cat,
    categories: [cat],
    tags: [],
    thumbPath: null,
    isFavorite: false,
    prerequisiteFigureIds: [],
    hasPrerequisiteInfo: true,
    ...patch,
  };
}

const rel = (from: SuggestionFigure, to: SuggestionFigure, type: SuggestionRelation["type"], reason = "", description = ""): SuggestionRelation => ({
  fromId: from.id,
  toId: to.id,
  type,
  reason,
  description,
});

const flowCat = { id: "cat-flow", name: "Flow", color: "#fff", icon: null, isPrimary: true };
const inverts = { id: "cat-inverts", name: "Inverts", color: "#fff", icon: null, isPrimary: true };

function ctx(current: SuggestionFigure, figures: SuggestionFigure[], relations: SuggestionRelation[] = [], extra = {}) {
  return {
    figures: [current, ...figures],
    relations,
    current,
    pathFigureIds: [current.id],
    usedFigureIds: [current.id],
    courseLevel: "mixed" as const,
    ...extra,
  };
}

describe("Smart Suggestions", () => {
  it("empfiehlt ausdrücklich hinterlegte Folgefiguren mit Begründung", () => {
    const a = fig("Fireman Spin");
    const b = fig("Ballerina", { primaryCategory: flowCat, categories: [flowCat], difficulty: 3 });
    const r = suggestNext(ctx(a, [b], [rel(a, b, "recommended_successor", "Gleiche Drehrichtung", "Fließender Übergang")]));
    expect(r.items).toHaveLength(1);
    const item = r.items[0]!;
    expect(item.tier).toBe("recommended");
    expect(item.explicit?.type).toBe("recommended_successor");
    expect(item.reasons.map((x) => x.text)).toContain("Als Folgefigur hinterlegt – „Gleiche Drehrichtung“");
    expect(item.reasons.some((x) => x.text.includes("Fließender Übergang"))).toBe(true);
    expect(r.hasRelationsForCurrent).toBe(true);
  });

  it("stuft reine Heuristik höchstens als 'Möglicherweise passend' ein, nie als 'Empfohlen'", () => {
    const a = fig("Fireman Spin");
    const same = fig("Back Hook Spin", { difficulty: 2 });
    const r = suggestNext(ctx(a, [same]));
    expect(r.items).toHaveLength(1);
    expect(r.items[0]!.tier).toBe("maybe");
    expect(r.items.some((i) => i.tier === "recommended")).toBe(false);
    expect(r.hasRelationsForCurrent).toBe(false);
    expect(r.items[0]!.reasons.some((x) => x.text.startsWith("Gleiche Hauptkategorie"))).toBe(true);
  });

  it("zeigt Figuren ohne Gemeinsamkeit gar nicht, obwohl das Level passt", () => {
    const a = fig("Fireman Spin");
    const other = fig("Plank", { primaryCategory: inverts, categories: [inverts], figureType: "conditioning" });
    expect(suggestNext(ctx(a, [other])).items).toHaveLength(0);
  });

  it("markiert explizit nicht empfohlene Folgefiguren", () => {
    const a = fig("Fireman Spin");
    const b = fig("Handspring", { difficulty: 5 });
    const r = suggestNext(ctx(a, [b], [rel(a, b, "discouraged_successor", "Zu riskant direkt danach")]));
    expect(r.items[0]!.tier).toBe("not_recommended");
    expect(r.items[0]!.reasons[0]!.text).toContain("Zu riskant direkt danach");
  });

  it("sagt 'Voraussetzungen überprüfen', wenn benötigte Figuren im Ablauf fehlen", () => {
    const a = fig("Fireman Spin");
    const climb = fig("Basic Climb");
    const sit = fig("Pole Sit", { prerequisiteFigureIds: [climb.id] });
    const missing = suggestNext(ctx(a, [climb, sit], [rel(a, sit, "recommended_successor")]));
    const item = missing.items.find((i) => i.figure.id === sit.id)!;
    expect(item.tier).toBe("check_prerequisites");
    expect(item.reasons.some((r) => r.code === "missing_prerequisites" && r.text.includes("Basic Climb"))).toBe(true);

    const present = suggestNext(ctx(a, [climb, sit], [rel(a, sit, "recommended_successor")], { pathFigureIds: [climb.id, a.id] }));
    expect(present.items.find((i) => i.figure.id === sit.id)!.tier).toBe("recommended");
  });

  it("berücksichtigt Kurslevel und Schwierigkeitssprung, ohne Hinterlegtes zu verstecken", () => {
    const a = fig("Fireman Spin", { difficulty: 1 });
    const hard = fig("Iron X", { difficulty: 5 });
    const r = suggestNext(ctx(a, [hard], [rel(a, hard, "recommended_successor")], { courseLevel: "beginner" }));
    const item = r.items[0]!;
    expect(item.tier).toBe("recommended");
    const codes = item.reasons.map((x) => x.code);
    expect(codes).toContain("difficulty_jump");
    expect(codes).toContain("course_level_mismatch");
  });

  it("wertet bereits verwendete Figuren ab und ignoriert das Starter-Tag", () => {
    const a = fig("Fireman Spin", { tags: ["Starter"] });
    const b = fig("Back Hook Spin", { tags: ["Starter"] });
    const used = suggestNext(ctx(a, [b], [rel(a, b, "recommended_successor")], { usedFigureIds: [a.id, b.id] }));
    expect(used.items).toHaveLength(1);
    expect(used.items[0]!.reasons.some((r) => r.code === "already_used")).toBe(true);
    expect(suggestNext(ctx(a, [b], [], { usedFigureIds: [a.id, b.id] })).items).toHaveLength(0);
    const r = suggestNext(ctx(a, [b]));
    expect(r.items[0]!.reasons.some((x) => x.code === "shared_tags")).toBe(false);
  });

  it("blendet ausgeblendete Vorschläge aus und zählt sie", () => {
    const a = fig("Fireman Spin");
    const b = fig("Back Hook Spin");
    const r = suggestNext(ctx(a, [b], [], { dismissedFigureIds: [b.id] }));
    expect(r.items).toHaveLength(0);
    expect(r.dismissedCount).toBe(1);
  });

  it("schlägt nur Figuren aus der Bibliothek vor, sortiert nach Stufe, und verändert die Eingabe nicht", () => {
    const a = fig("A");
    const others = ["B", "C", "D", "E"].map((n) => fig(n));
    const relations = [rel(a, others[2]!, "recommended_successor"), rel(a, others[3]!, "discouraged_successor")];
    const context = ctx(a, others, relations);
    const before = JSON.stringify(context);
    const r = suggestNext(context);
    expect(JSON.stringify(context)).toBe(before);
    const ids = new Set(context.figures.map((f) => f.id));
    expect(r.items.every((i) => ids.has(i.figure.id) && i.figure.id !== a.id)).toBe(true);
    const order = r.items.map((i) => i.tier);
    expect(order[0]).toBe("recommended");
    expect(order[order.length - 1]).toBe("not_recommended");
  });

  it("listet alternative Figuren als passend (symmetrische Beziehung)", () => {
    const a = fig("Fireman Spin");
    const b = fig("Back Hook Spin", { primaryCategory: flowCat, categories: [flowCat], figureType: "spin" });
    const r = suggestNext(ctx(a, [b], [rel(b, a, "alternative")]));
    expect(r.items[0]!.tier).toBe("maybe");
    expect(r.items[0]!.reasons.some((x) => x.code === "alternative")).toBe(true);
  });
});
