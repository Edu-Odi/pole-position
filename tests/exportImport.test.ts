import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildLinearView } from "@/domain/workflow";
import { ExportService } from "@/services/exportService";
import { createTestEnv, writeImage } from "./helpers";

function exporter(env: ReturnType<typeof createTestEnv>) {
  return new ExportService(env.db, env.service, env.planner);
}

async function seed(env: ReturnType<typeof createTestEnv>) {
  const { service, planner, dir } = env;
  const cat = await service.createCategory({ name: "Show", description: "Bühne", color: "#112233", icon: "heart" });
  const a = await service.save(
    service.newInput({
      name: "Fireman Spin",
      description: "Klassiker",
      difficulty: 2,
      primaryCategoryId: cat,
      additionalCategoryIds: ["cat-spins"],
      tags: ["Basis"],
      isFavorite: true,
      dos: ["Core"],
      grips: ["Cup Grip"],
      skills: ["Kraft"],
      aliases: ["Fireman"],
      videoUrl: "https://example.com/v",
    }),
  );
  const b = await service.save(service.newInput({ name: "Ballerina", difficulty: 3, primaryCategoryId: "cat-flexibility", prerequisiteFigureIds: [a] }));
  const c = await service.save(service.newInput({ name: "Hang", difficulty: 3 }));
  await service.save({
    ...(await service.inputFor(a))!,
    successors: [{ figureId: b, description: "Fließend", reason: "Drehung" }],
    discouraged: [{ figureId: c, description: "", reason: "Zu früh" }],
    alternatives: [{ figureId: c, description: "", reason: "" }].slice(0, 0),
  });
  const img = await service.importFigureImage(a, writeImage(dir, "a.png", "bild-a"));
  await service.save({ ...(await service.inputFor(a))!, illustration: { action: "set", media: img } });

  const wf = await planner.create({ name: "Kurs", courseLevel: "intermediate", goal: "Ziel", estimatedDurationMin: 60 });
  const sec = await planner.addSection(wf, "Technik");
  const n1 = await planner.addFigure(wf, a, { placement: { type: "end", sectionId: sec }, durationMin: 10 });
  const n2 = await planner.addFigure(wf, b, { connectFrom: n1, posX: 5, posY: 6 });
  await planner.addNote(wf, "Stretching", { durationMin: 3 });
  await planner.setConnection(wf, n1, n2, { rating: "recommended", description: "gut", prerequisites: "p", technicalNotes: "t", alternativeNotes: "alt" });
  return { a, b, c, wf, cat, img };
}

/** Simuliert das Entpacken eines ZIP: Bilder liegen unter <ordner>/media/<rel>. */
function stageMedia(env: ReturnType<typeof createTestEnv>, relPaths: string[]) {
  const dir = path.join(env.dir, "staged");
  for (const rel of relPaths) {
    const target = path.join(dir, "media", rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(env.media.root, rel), target);
  }
  return dir;
}

describe("Export und Import", () => {
  it("exportiert Figuren und Kurse und importiert sie vollständig in eine leere Bibliothek", async () => {
    const src = createTestEnv();
    const s = await seed(src);
    const before = JSON.stringify(await src.service.list({ query: "", difficulties: [], categoryIds: [], tagIds: [], favoritesOnly: false, sort: "name", direction: "asc" }));

    const ex = await exporter(src).export({ figureIds: "all", workflowIds: [s.wf] });
    expect(ex.figureCount).toBe(3);
    expect(ex.mediaPaths).toHaveLength(1);
    expect(JSON.stringify(await src.service.list({ query: "", difficulties: [], categoryIds: [], tagIds: [], favoritesOnly: false, sort: "name", direction: "asc" }))).toBe(before);

    const dst = createTestEnv();
    const imp = exporter(dst);
    const file = imp.parse(ex.json);
    const preview = await imp.preview(file);
    expect(preview).toMatchObject({ figures: { total: 3, newCount: 3, existing: 0 }, workflows: { total: 1, newCount: 1 }, categoriesToCreate: ["Show"], hasImages: true });

    const report = await imp.import(file, { onConflict: "skip", mediaDir: stageMedia(src, ex.mediaPaths) });
    expect(report).toMatchObject({ figuresCreated: 3, figuresSkipped: 0, categoriesCreated: 1, imagesImported: 1, workflowsCreated: 1, missingFigures: [], warnings: [] });

    const fireman = (await dst.service.get(s.a))!;
    expect(fireman).toMatchObject({ name: "Fireman Spin", description: "Klassiker", difficulty: 2, isFavorite: true, tags: ["Basis"], dos: ["Core"], grips: ["Cup Grip"], skills: ["Kraft"], aliases: ["Fireman"], videoUrl: "https://example.com/v" });
    expect(fireman.primaryCategory).toMatchObject({ name: "Show", color: "#112233", icon: "heart" });
    expect(fireman.categories.map((c) => c.name).sort()).toEqual(["Show", "Spins"]);
    expect(fireman.relations.successors.map((r) => [r.name, r.description, r.reason])).toEqual([["Ballerina", "Fließend", "Drehung"]]);
    expect(fireman.relations.discouraged.map((r) => r.name)).toEqual(["Hang"]);
    expect(fireman.illustration).not.toBeNull();
    expect(dst.media.exists(fireman.illustration!.relPath)).toBe(true);
    const ballerina = (await dst.service.get(s.b))!;
    expect(ballerina.prerequisiteFigures.map((p) => p.name)).toEqual(["Fireman Spin"]);
    expect(ballerina.relations.predecessors.map((p) => p.name)).toEqual(["Fireman Spin"]);

    const wf = (await dst.planner.get(s.wf))!;
    expect(wf).toMatchObject({ name: "Kurs", courseLevel: "intermediate", goal: "Ziel", estimatedDurationMin: 60 });
    const orig = (await src.planner.get(s.wf))!;
    const names = (w: typeof wf) => buildLinearView(w).mainPath.map((n) => n.figure?.name ?? n.label);
    expect(names(wf)).toEqual(names(orig));
    expect(wf.sections.map((x) => x.name)).toEqual(["Technik"]);
    expect(wf.connections).toHaveLength(1);
    expect(wf.connections[0]).toMatchObject({ rating: "recommended", description: "gut", prerequisites: "p", technicalNotes: "t", alternativeNotes: "alt" });
    expect(wf.nodes.find((n) => n.figure?.name === "Ballerina")).toMatchObject({ posX: 5, posY: 6 });
  });

  it("überschreibt nie: vorhandene Einträge werden übersprungen oder als Kopie angelegt", async () => {
    const env = createTestEnv();
    const s = await seed(env);
    const ex = await exporter(env).export({ figureIds: "all", workflowIds: [s.wf] });
    const imp = exporter(env);
    const file = imp.parse(ex.json);
    expect(await imp.preview(file)).toMatchObject({ figures: { newCount: 0, existing: 3 }, workflows: { existing: 1 } });

    await env.service.save({ ...(await env.service.inputFor(s.b))!, name: "Ballerina lokal geändert" });
    const skip = await imp.import(file, { onConflict: "skip" });
    expect(skip).toMatchObject({ figuresCreated: 0, figuresSkipped: 3, workflowsSkipped: 1, workflowsCreated: 0 });
    expect((await env.service.get(s.b))!.name).toBe("Ballerina lokal geändert");
    expect(await env.service.count()).toBe(3);

    const copy = await imp.import(file, { onConflict: "copy" });
    expect(copy).toMatchObject({ figuresCopied: 3, figuresCreated: 0, workflowsCreated: 1 });
    expect(await env.service.count()).toBe(6);
    expect((await env.service.get(s.b))!.name).toBe("Ballerina lokal geändert");
    const wfs = await env.planner.list({ query: "", level: "all" });
    expect(wfs.map((w) => w.name).sort()).toEqual(["Kurs", "Kurs (Import)"]);
    // Kopien verweisen aufeinander, nicht auf die Originale
    const copiedFireman = (await env.service.list({ query: "Fireman", difficulties: [], categoryIds: [], tagIds: [], favoritesOnly: false, sort: "name", direction: "asc" })).find((f) => f.id !== s.a)!;
    const detail = (await env.service.get(copiedFireman.id))!;
    expect(detail.relations.successors).toHaveLength(1);
    expect(detail.relations.successors[0]!.figureId).not.toBe(s.b);
  });

  it("meldet nicht auflösbare Verweise und Kurs-Figuren, die fehlen, statt sie stillschweigend zu verwerfen", async () => {
    const src = createTestEnv();
    const s = await seed(src);
    // nur Figur A mit dem Kurs exportieren (B und C fehlen)
    const ex = await exporter(src).export({ figureIds: [s.a], workflowIds: [s.wf] });
    const dst = createTestEnv();
    const imp = exporter(dst);
    const report = await imp.import(imp.parse(ex.json), { onConflict: "skip" });
    expect(report.figuresCreated).toBe(1);
    expect(report.missingFigures).toEqual(["Ballerina"]);
    expect(report.warnings.some((w) => w.includes("Fireman Spin") && w.includes("nicht vorhanden"))).toBe(true);
    const wf = (await dst.planner.get(s.wf))!;
    const labels = wf.nodes.map((n) => n.label).filter(Boolean).sort();
    expect(labels).toEqual(["Ballerina (Figur fehlt)", "Stretching"]);
    expect(wf.nodes).toHaveLength(3);
    expect(wf.connections).toHaveLength(1);
  });

  it("findet fehlende Kurs-Figuren über den Namen, wenn die ID abweicht", async () => {
    const src = createTestEnv();
    const s = await seed(src);
    const ex = await exporter(src).export({ workflowIds: [s.wf] });
    const dst = createTestEnv();
    const local = await dst.service.save(dst.service.newInput({ name: "ballerina" }));
    await dst.service.save(dst.service.newInput({ name: "Fireman Spin" }));
    const imp = exporter(dst);
    const report = await imp.import(imp.parse(ex.json), { onConflict: "skip" });
    expect(report.missingFigures).toEqual([]);
    const wf = (await dst.planner.get(s.wf))!;
    expect(wf.nodes.find((n) => n.figureId === local)).toBeTruthy();
  });

  it("lehnt ungültige, fremde und zu neue Dateien mit verständlicher Meldung ab", async () => {
    const env = createTestEnv();
    const imp = exporter(env);
    expect(() => imp.parse("das ist kein json")).toThrow("kein JSON");
    expect(() => imp.parse(JSON.stringify({ hello: "world" }))).toThrow("keine pole-position-Exportdatei");
    expect(() => imp.parse(JSON.stringify({ format: "pole-position-export", version: 2 }))).toThrow("ungültig");
    const bad = { format: "pole-position-export", version: 1, exportedAt: "x", figures: [{ id: "1", name: "", difficulty: 9 }] };
    expect(() => imp.parse(JSON.stringify(bad))).toThrow("ungültig");
    expect(await env.service.count()).toBe(0);
  });

  it("überspringt Figuren mit ungültigen Daten einzeln, ohne den Rest zu blockieren", async () => {
    const env = createTestEnv();
    const imp = exporter(env);
    const base = {
      description: "", difficulty: 2, figureType: "trick", contentStatus: "draft", execution: "", videoUrl: "javascript:alert(1)", aliases: [], categories: [], primaryCategory: null,
      tags: [], isFavorite: false, dos: [], donts: [], safety: [], mistakes: [], tips: [], prerequisiteFigureIds: [], grips: [], skills: [],
      predecessors: [], successors: [], discouraged: [], alternatives: [], illustration: null, photo: null,
    };
    const file = { format: "pole-position-export", version: 1, exportedAt: "x", categories: [], figures: [{ ...base, id: "x1", name: "Gut", videoUrl: "" }, { ...base, id: "x2", name: "Schlecht" }], workflows: [] };
    const report = await imp.import(imp.parse(JSON.stringify(file)), { onConflict: "skip" });
    expect(report.figuresCreated).toBe(1);
    expect(report.warnings.some((w) => w.includes("Schlecht") && w.includes("Video-URL"))).toBe(true);
    expect((await env.service.get("x1"))!.contentStatus).toBe("draft");
  });
});
