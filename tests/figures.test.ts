import { describe, expect, it } from "vitest";
import path from "node:path";
import { ValidationError } from "@/domain/schemas";
import { EMPTY_FILTER, type FigureFilter, type FigureInput } from "@/domain/types";
import { FigureService } from "@/services/figureService";
import { createTestEnv, FakeMediaStore, openDb, tempDir, writeImage } from "./helpers";
import starter from "@/data/starter/figures.json";

const filter = (patch: Partial<FigureFilter> = {}): FigureFilter => ({ ...EMPTY_FILTER, ...patch });

async function create(service: FigureService, name: string, patch: Partial<FigureInput> = {}): Promise<string> {
  return service.save(service.newInput({ name, ...patch }));
}

describe("Figuren anlegen und lesen", () => {
  it("speichert alle Felder und liest sie vollständig zurück", async () => {
    const { service } = createTestEnv();
    const prereq = await create(service, "Basic Climb");
    const id = await create(service, "Inside Leg Hang", {
      description: "Überkopfposition",
      difficulty: 3,
      figureType: "trick",
      contentStatus: "draft",
      execution: "Schritt für Schritt",
      videoUrl: "https://www.youtube.com/watch?v=abc",
      aliases: ["ILH"],
      primaryCategoryId: "cat-inverts",
      additionalCategoryIds: ["cat-strength", "cat-flexibility"],
      tags: ["Anfänger", "Kraft"],
      isFavorite: true,
      dos: ["Core anspannen"],
      donts: ["Nicht ruckartig"],
      safety: ["Immer spotten"],
      mistakes: ["Hüfte zu tief"],
      tips: ["Langsam starten"],
      prerequisiteFigureIds: [prereq],
      grips: ["Cup Grip"],
      skills: ["Bauchmuskelkraft"],
    });

    const f = (await service.get(id))!;
    expect(f).toMatchObject({
      name: "Inside Leg Hang",
      description: "Überkopfposition",
      difficulty: 3,
      contentStatus: "draft",
      execution: "Schritt für Schritt",
      videoUrl: "https://www.youtube.com/watch?v=abc",
      aliases: ["ILH"],
      isFavorite: true,
      dos: ["Core anspannen"],
      donts: ["Nicht ruckartig"],
      safety: ["Immer spotten"],
      mistakes: ["Hüfte zu tief"],
      tips: ["Langsam starten"],
      grips: ["Cup Grip"],
      skills: ["Bauchmuskelkraft"],
    });
    expect(f.primaryCategory?.name).toBe("Inverts");
    expect(f.categories.map((c) => c.name).sort()).toEqual(["Flexibility", "Inverts", "Strength"]);
    expect(f.tags).toEqual(["Anfänger", "Kraft"]);
    expect(f.prerequisiteFigures.map((p) => p.name)).toEqual(["Basic Climb"]);
    expect((await service.get(prereq))!.requiredBy.map((p) => p.name)).toEqual(["Inside Leg Hang"]);
  });

  it("lehnt ungültige Eingaben mit verständlicher Meldung ab", async () => {
    const { service } = createTestEnv();
    await expect(service.save(service.newInput({ name: "   " }))).rejects.toThrow("Bitte einen Namen eingeben");
    await expect(service.save(service.newInput({ name: "X", difficulty: 6 as never }))).rejects.toThrow(ValidationError);
    await expect(service.save(service.newInput({ name: "X", videoUrl: "javascript:alert(1)" }))).rejects.toThrow("Video-URL");
    const id = service.newInput().id;
    await expect(service.save(service.newInput({ id, name: "X", prerequisiteFigureIds: [id] }))).rejects.toThrow("mit sich selbst");
    await expect(service.save(service.newInput({ name: "X", primaryCategoryId: "gibt-es-nicht" }))).rejects.toThrow(
      "existiert nicht mehr",
    );
    expect(await service.count()).toBe(0);
  });
});

describe("Figuren bearbeiten", () => {
  it("ändert Felder, Kategorien, Tags und Listen und räumt Verwaistes auf", async () => {
    const { service } = createTestEnv();
    const id = await create(service, "Pirouette", {
      difficulty: 1,
      primaryCategoryId: "cat-spins",
      tags: ["alt", "bleibt"],
      dos: ["a", "b"],
    });
    const before = (await service.get(id))!;

    const input = (await service.inputFor(id))!;
    await new Promise((r) => setTimeout(r, 5));
    await service.save({
      ...input,
      name: "Pirouette Variante",
      difficulty: 4,
      primaryCategoryId: "cat-flow",
      additionalCategoryIds: ["cat-spins"],
      tags: ["bleibt", "neu"],
      dos: ["b"],
    });

    const after = (await service.get(id))!;
    expect(after.name).toBe("Pirouette Variante");
    expect(after.difficulty).toBe(4);
    expect(after.primaryCategory?.name).toBe("Flow");
    expect(after.categories.map((c) => c.name).sort()).toEqual(["Flow", "Spins"]);
    expect(after.tags).toEqual(["bleibt", "neu"]);
    expect(after.dos).toEqual(["b"]);
    expect(after.updatedAt > before.updatedAt).toBe(true);
    expect(after.createdAt).toBe(before.createdAt);
    expect((await service.tags.list()).map((t) => t.name)).toEqual(["bleibt", "neu"]);
  });

  it("verhindert Duplikate bei Tags (Groß-/Kleinschreibung) und Aliassen", async () => {
    const { service } = createTestEnv();
    const id = await create(service, "A", { tags: ["Kraft", "kraft", " KRAFT "], aliases: ["x", "X"] });
    const f = (await service.get(id))!;
    expect(f.tags).toEqual(["Kraft"]);
    expect(f.aliases).toEqual(["x"]);
  });
});

describe("Figuren löschen und duplizieren", () => {
  it("löscht Figur samt Unterdaten, Suchindex, Tags und Bilddateien", async () => {
    const { service, db, media, dir } = createTestEnv();
    const other = await create(service, "Andere");
    const id = await create(service, "Zu löschen", {
      tags: ["einzigartig"],
      primaryCategoryId: "cat-flow",
      dos: ["x"],
      isFavorite: true,
      predecessors: [{ figureId: other, description: "", reason: "" }],
    });
    const imported = await service.importFigureImage(id, writeImage(dir, "a.png"));
    await service.save({ ...(await service.inputFor(id))!, illustration: { action: "set", media: imported } });
    expect(media.exists(imported.relPath)).toBe(true);

    const impact = await service.getDeleteImpact(id);
    expect(impact).toMatchObject({ relationCount: 1, hasMedia: true });

    await service.remove(id);

    expect(await service.get(id)).toBeNull();
    expect(media.exists(imported.relPath)).toBe(false);
    expect(media.exists(imported.thumbPath)).toBe(false);
    for (const table of ["figure_items", "figure_categories", "figure_tags", "figure_relations", "favorites", "figure_media"]) {
      expect(await db.query(`SELECT 1 FROM ${table}`)).toHaveLength(0);
    }
    expect(await service.tags.list()).toHaveLength(0);
    expect(await service.list(filter({ query: "löschen" }))).toHaveLength(0);
    expect(await service.get(other)).not.toBeNull();
  });

  it("löscht eine Figur, die andere als Voraussetzung nennen, und entfernt nur den Verweis", async () => {
    const { service } = createTestEnv();
    const base = await create(service, "Basic Climb");
    const adv = await create(service, "Pole Sit", { prerequisiteFigureIds: [base] });
    expect((await service.getDeleteImpact(base)).requiredBy.map((r) => r.name)).toEqual(["Pole Sit"]);
    await service.remove(base);
    expect((await service.get(adv))!.prerequisiteFigures).toEqual([]);
  });

  it("dupliziert Inhalte, aber weder Favorit noch Beziehungen; Bilddateien werden geteilt", async () => {
    const { service, media, dir } = createTestEnv();
    const other = await create(service, "Nachbar");
    const id = await create(service, "Original", {
      difficulty: 2,
      primaryCategoryId: "cat-spins",
      tags: ["t"],
      dos: ["do"],
      isFavorite: true,
      successors: [{ figureId: other, description: "d", reason: "r" }],
    });
    const img = await service.importFigureImage(id, writeImage(dir, "o.png"));
    await service.save({ ...(await service.inputFor(id))!, illustration: { action: "set", media: img } });

    const copyId = await service.duplicate(id);
    const copy = (await service.get(copyId))!;
    expect(copy).toMatchObject({ name: "Original (Kopie)", difficulty: 2, isFavorite: false, dos: ["do"], tags: ["t"] });
    expect(copy.relations.successors).toHaveLength(0);
    expect(copy.illustration?.relPath).toBe(img.relPath);

    await service.remove(id);
    expect(media.exists(img.relPath)).toBe(true);
    await service.remove(copyId);
    expect(media.exists(img.relPath)).toBe(false);
  });
});

describe("Bilder", () => {
  it("lädt hoch, ersetzt und entfernt Illustration und Foto; Datenbank speichert nur relative Pfade", async () => {
    const { service, media, dir, db } = createTestEnv();
    const id = await create(service, "Mit Bild");
    const first = await service.importFigureImage(id, writeImage(dir, "1.png", "eins"));
    const photo = await service.importFigureImage(id, writeImage(dir, "p.png", "foto"));
    await service.save({
      ...(await service.inputFor(id))!,
      illustration: { action: "set", media: first },
      photo: { action: "set", media: photo },
    });

    let f = (await service.get(id))!;
    expect(f.illustration?.relPath).toBe(first.relPath);
    expect(f.photo?.relPath).toBe(photo.relPath);
    for (const r of await db.query("SELECT rel_path, thumb_path FROM figure_media")) {
      expect(path.isAbsolute(r.rel_path as string)).toBe(false);
      expect(r.rel_path as string).not.toContain("..");
    }
    expect((await service.list(filter()))[0]!.thumbPath).toBe(first.thumbPath);

    const second = await service.importFigureImage(id, writeImage(dir, "2.png", "zwei"));
    await service.save({ ...(await service.inputFor(id))!, illustration: { action: "set", media: second } });
    f = (await service.get(id))!;
    expect(f.illustration?.relPath).toBe(second.relPath);
    expect(media.exists(first.relPath)).toBe(false);
    expect(media.exists(second.relPath)).toBe(true);

    await service.save({ ...(await service.inputFor(id))!, illustration: { action: "remove" } });
    f = (await service.get(id))!;
    expect(f.illustration).toBeNull();
    expect(f.photo).not.toBeNull();
    expect(media.exists(second.relPath)).toBe(false);
    expect(media.exists(photo.relPath)).toBe(true);
  });

  it("verwirft importierte, aber nicht gespeicherte Bilder", async () => {
    const { service, media, dir } = createTestEnv();
    const img = await service.importFigureImage(service.newInput().id, writeImage(dir, "x.png"));
    expect(media.exists(img.relPath)).toBe(true);
    await service.cleanupImports([img]);
    expect(media.exists(img.relPath)).toBe(false);
  });

  it("verwaltet ein eigenes Standardbild, das beim Ersetzen aufgeräumt wird", async () => {
    const { service, media, dir } = createTestEnv();
    expect(await service.getDefaultIllustration()).toBeNull();
    const a = await service.setDefaultIllustration(writeImage(dir, "a.png", "a"));
    expect(media.exists(a.relPath)).toBe(true);
    const b = await service.setDefaultIllustration(writeImage(dir, "b.png", "b"));
    expect(media.exists(a.relPath)).toBe(false);
    expect((await service.getDefaultIllustration())!.relPath).toBe(b.relPath);
    await service.clearDefaultIllustration();
    expect(media.exists(b.relPath)).toBe(false);
    expect(await service.getDefaultIllustration()).toBeNull();
  });

  it("findet und entfernt verwaiste Mediendateien, ohne verwendete anzutasten", async () => {
    const { service, media, dir } = createTestEnv();
    const id = await create(service, "Mit Bild");
    const used = await service.importFigureImage(id, writeImage(dir, "used.png", "used"));
    await service.save({ ...(await service.inputFor(id))!, illustration: { action: "set", media: used } });
    const def = await service.setDefaultIllustration(writeImage(dir, "def.png", "def"));
    const stray = await service.importFigureImage("anderer-editor", writeImage(dir, "stray.png", "stray"));

    const orphans = await service.findOrphanedMedia();
    expect(orphans.sort()).toEqual([stray.relPath, stray.thumbPath].sort());
    expect(await service.removeOrphanedMedia()).toBe(2);
    expect(media.exists(stray.relPath)).toBe(false);
    expect(media.exists(used.relPath) && media.exists(used.thumbPath)).toBe(true);
    expect(media.exists(def.relPath) && media.exists(def.thumbPath)).toBe(true);
    expect(await service.findOrphanedMedia()).toEqual([]);
  });

  it("lehnt unsichere relative Pfade schon in der Datenbank ab", async () => {
    const { service, db } = createTestEnv();
    const id = await create(service, "X");
    const bad = (rel: string) =>
      db.execute(
        "INSERT INTO figure_media (id, figure_id, kind, rel_path, thumb_path, sha256, width, height, created_at) VALUES ('m', ?, 'photo', ?, 'a/b.png', 's', 1, 1, 'x')",
        [id, rel],
      );
    await expect(bad("../../evil.png")).rejects.toThrow();
    await expect(bad("C:\\evil.png")).rejects.toThrow();
    await expect(bad("/abs/evil.png")).rejects.toThrow();
    await expect(bad("figure-1/ok.png")).resolves.toBeDefined();
  });
});

describe("Kategorien", () => {
  it("legt die zehn Startkategorien an", async () => {
    const { service } = createTestEnv();
    const names = (await service.categories.list()).map((c) => c.name);
    expect(names).toEqual([
      "Flow", "Spins", "Static", "Acrobatics", "Inverts", "Strength", "Flexibility", "Floorwork", "Transitions", "Combos",
    ]);
  });

  it("erstellt, bearbeitet und löscht Kategorien; Zuordnung und Suche folgen", async () => {
    const { service } = createTestEnv();
    const catId = await service.createCategory({ name: "Pole Sport", description: "x", color: "#ff00aa", icon: "dumbbell" });
    const id = await create(service, "Figur", { primaryCategoryId: catId });
    expect((await service.categories.list()).find((c) => c.id === catId)!.figureCount).toBe(1);
    expect(await service.list(filter({ query: "sport" }))).toHaveLength(1);

    await service.updateCategory(catId, { name: "Showtime", description: "", color: "#00ffaa", icon: null });
    expect((await service.get(id))!.primaryCategory).toMatchObject({ name: "Showtime", color: "#00ffaa" });
    expect(await service.list(filter({ query: "sport" }))).toHaveLength(0);
    expect(await service.list(filter({ query: "showtime" }))).toHaveLength(1);

    await expect(service.createCategory({ name: "showtime", description: "", color: "#000000", icon: null })).rejects.toThrow(
      "existiert bereits",
    );
    await expect(service.createCategory({ name: "X", description: "", color: "rot", icon: null })).rejects.toThrow("Farbe");

    await service.deleteCategory(catId);
    const f = (await service.get(id))!;
    expect(f.categories).toHaveLength(0);
    expect(await service.list(filter({ query: "showtime" }))).toHaveLength(0);
    expect(await service.get(id)).not.toBeNull();
  });

  it("hält pro Figur höchstens eine Hauptkategorie (Datenbank-Constraint)", async () => {
    const { service, db } = createTestEnv();
    const id = await create(service, "X", { primaryCategoryId: "cat-flow" });
    await expect(
      db.execute("INSERT INTO figure_categories (figure_id, category_id, is_primary) VALUES (?, 'cat-spins', 1)", [id]),
    ).rejects.toThrow();
  });
});

describe("Figurenbeziehungen", () => {
  it("speichert Beziehungen einmalig und zeigt sie von beiden Seiten", async () => {
    const { service } = createTestEnv();
    const a = await create(service, "Jasmine-Test A");
    const b = await create(service, "Ballerina");
    const c = await create(service, "Leg Hang");
    const d = await create(service, "Alt");

    await service.save({
      ...(await service.inputFor(a))!,
      successors: [
        { figureId: b, description: "Fließend", reason: "Gleiche Bewegungsrichtung" },
        { figureId: c, description: "", reason: "" },
      ],
      alternatives: [{ figureId: d, description: "Einfacher", reason: "" }],
    });

    const fa = (await service.get(a))!;
    expect(fa.relations.successors.map((r) => r.name).sort()).toEqual(["Ballerina", "Leg Hang"]);
    expect(fa.relations.successors.find((r) => r.figureId === b)).toMatchObject({
      description: "Fließend",
      reason: "Gleiche Bewegungsrichtung",
    });
    const fb = (await service.get(b))!;
    expect(fb.relations.predecessors.map((r) => r.name)).toEqual(["Jasmine-Test A"]);
    expect(fb.relations.successors).toHaveLength(0);
    const fd = (await service.get(d))!;
    expect(fd.relations.alternatives.map((r) => r.name)).toEqual(["Jasmine-Test A"]);

    await service.save({
      ...(await service.inputFor(c))!,
      discouraged: [{ figureId: d, description: "", reason: "Zu schwer danach" }],
      predecessors: [{ figureId: a, description: "geändert", reason: "" }],
    });
    const fc = (await service.get(c))!;
    expect(fc.relations.discouraged.map((r) => r.name)).toEqual(["Alt"]);
    expect((await service.get(a))!.relations.successors.find((r) => r.figureId === c)!.description).toBe("geändert");

    await service.save({ ...(await service.inputFor(a))!, successors: [], alternatives: [] });
    const cleaned = (await service.get(a))!;
    expect(cleaned.relations.successors).toHaveLength(0);
    expect((await service.get(d))!.relations.alternatives).toHaveLength(0);
    expect((await service.get(b))!.relations.predecessors).toHaveLength(0);
  });

  it("erlaubt keine widersprüchlichen oder doppelten Beziehungen", async () => {
    const { service, db } = createTestEnv();
    const a = await create(service, "A");
    const b = await create(service, "B");
    const rel = { figureId: b, description: "", reason: "" };
    await expect(
      service.save({ ...(await service.inputFor(a))!, successors: [rel], discouraged: [rel] }),
    ).rejects.toThrow("gleichzeitig");

    await service.save({ ...(await service.inputFor(a))!, discouraged: [rel] });
    await expect(
      service.save({ ...(await service.inputFor(b))!, predecessors: [{ figureId: a, description: "", reason: "" }] }),
    ).rejects.toThrow("nicht empfohlene Folgefigur");

    await expect(
      db.execute(
        "INSERT INTO figure_relations (id, from_figure_id, to_figure_id, relation_type, created_at, updated_at) VALUES ('x', ?, ?, 'discouraged_successor', 'n', 'n')",
        [a, b],
      ),
    ).rejects.toThrow();
    await expect(
      db.execute(
        "INSERT INTO figure_relations (id, from_figure_id, to_figure_id, relation_type, created_at, updated_at) VALUES ('y', ?, ?, 'recommended_successor', 'n', 'n')",
        [a, a],
      ),
    ).rejects.toThrow();
  });

  it("entfernt Beziehungen mit der gelöschten Figur", async () => {
    const { service } = createTestEnv();
    const a = await create(service, "A");
    const b = await create(service, "B", { predecessors: [{ figureId: a, description: "", reason: "" }] });
    await service.remove(b);
    expect((await service.get(a))!.relations.successors).toHaveLength(0);
  });
});

describe("Persistenz nach Neustart", () => {
  it("lädt Figuren, Beziehungen und Medien aus der Datenbankdatei wieder", async () => {
    const dir = tempDir();
    const mediaRoot = path.join(dir, "media");
    let id = "";
    let relPath = "";
    {
      const db = openDb(path.join(dir, "test.db"));
      const service = new FigureService(db, new FakeMediaStore(mediaRoot));
      const other = await create(service, "Nachfolger");
      id = await create(service, "Überlebt Neustart", {
        difficulty: 5,
        primaryCategoryId: "cat-acrobatics",
        tags: ["persistent"],
        isFavorite: true,
        successors: [{ figureId: other, description: "d", reason: "r" }],
      });
      const img = await service.importFigureImage(id, writeImage(dir, "i.png"));
      relPath = img.relPath;
      await service.save({ ...(await service.inputFor(id))!, illustration: { action: "set", media: img } });
      db.raw.close();
    }
    const db2 = openDb(path.join(dir, "test.db"));
    const media2 = new FakeMediaStore(mediaRoot);
    const service2 = new FigureService(db2, media2);
    const f = (await service2.get(id))!;
    expect(f).toMatchObject({ name: "Überlebt Neustart", difficulty: 5, isFavorite: true, tags: ["persistent"] });
    expect(f.relations.successors.map((r) => r.name)).toEqual(["Nachfolger"]);
    expect(f.illustration?.relPath).toBe(relPath);
    expect(media2.exists(relPath)).toBe(true);
    expect(await service2.list(filter({ query: "neustart" }))).toHaveLength(1);
    expect((await service2.categories.list()).length).toBe(10);
  });
});

describe("Suche, Filter und Sortierung", () => {
  async function seed(service: FigureService) {
    await create(service, "Fireman Spin", { difficulty: 1, primaryCategoryId: "cat-spins", additionalCategoryIds: ["cat-static"], tags: ["Basis"], aliases: ["Fireman"], description: "Klassischer Spin" });
    await create(service, "Ballerina", { difficulty: 3, primaryCategoryId: "cat-flexibility", tags: ["Eleganz"], isFavorite: true, description: "Elegante Körperform" });
    await create(service, "Bird of Paradise", { difficulty: 5, primaryCategoryId: "cat-inverts", tags: ["Basis", "Show"], aliases: ["BOP"] });
    await create(service, "Über-Kopf Übung", { difficulty: 2, primaryCategoryId: "cat-inverts", description: "Rückwärts" });
  }

  it("Volltextsuche: Präfix, mehrere Wörter, Alias, Beschreibung, Kategorie, Umlaute", async () => {
    const { service } = createTestEnv();
    await seed(service);
    const names = async (q: string) => (await service.list(filter({ query: q }))).map((f) => f.name);
    expect(await names("fire")).toEqual(["Fireman Spin"]);
    expect(await names("fireman spin")).toEqual(["Fireman Spin"]);
    expect(await names("fireman ballerina")).toEqual([]);
    expect(await names("BOP")).toEqual(["Bird of Paradise"]);
    expect(await names("elegante")).toEqual(["Ballerina"]);
    expect(await names("inverts")).toEqual(["Bird of Paradise", "Über-Kopf Übung"]);
    expect(await names("uber")).toEqual(["Über-Kopf Übung"]);
    expect(await names("rückwärts")).toEqual(["Über-Kopf Übung"]);
    expect(await names('"* OR name:')).toEqual([]);
    expect(await names("   ")).toHaveLength(4);
  });

  it("filtert nach Schwierigkeit, Kategorie, Tag und Favorit – auch kombiniert", async () => {
    const { service } = createTestEnv();
    await seed(service);
    const tags = await service.tags.list();
    const tagId = (n: string) => tags.find((t) => t.name === n)!.id;
    const names = async (f: Partial<FigureFilter>) => (await service.list(filter(f))).map((x) => x.name);

    expect(await names({ difficulties: [1, 5] })).toEqual(["Bird of Paradise", "Fireman Spin"]);
    expect(await names({ categoryIds: ["cat-inverts"] })).toEqual(["Bird of Paradise", "Über-Kopf Übung"]);
    expect(await names({ categoryIds: ["cat-static"] })).toEqual(["Fireman Spin"]);
    expect(await names({ tagIds: [tagId("Basis")] })).toEqual(["Bird of Paradise", "Fireman Spin"]);
    expect(await names({ favoritesOnly: true })).toEqual(["Ballerina"]);
    expect(await names({ categoryIds: ["cat-inverts"], difficulties: [5] })).toEqual(["Bird of Paradise"]);
    expect(await names({ tagIds: [tagId("Basis")], query: "bird" })).toEqual(["Bird of Paradise"]);
    expect(await names({ difficulties: [4] })).toEqual([]);
  });

  it("sortiert nach Name und Schwierigkeit in beide Richtungen", async () => {
    const { service } = createTestEnv();
    await seed(service);
    const names = async (f: Partial<FigureFilter>) => (await service.list(filter(f))).map((x) => x.name);
    expect(await names({ sort: "name", direction: "asc" })).toEqual(["Ballerina", "Bird of Paradise", "Fireman Spin", "Über-Kopf Übung"]);
    expect(await names({ sort: "name", direction: "desc" })).toEqual(["Über-Kopf Übung", "Fireman Spin", "Bird of Paradise", "Ballerina"]);
    expect(await names({ sort: "difficulty", direction: "asc" })).toEqual(["Fireman Spin", "Über-Kopf Übung", "Ballerina", "Bird of Paradise"]);
    expect(await names({ sort: "difficulty", direction: "desc" })).toEqual(["Bird of Paradise", "Ballerina", "Über-Kopf Übung", "Fireman Spin"]);
  });

  it("bleibt bei 2000 Figuren schnell", async () => {
    const { service, db } = createTestEnv();
    const now = new Date().toISOString();
    const stmts = [];
    for (let i = 0; i < 2000; i++) {
      const id = `bulk-${i}`;
      stmts.push({ sql: "INSERT INTO figures (id, name, description, difficulty, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", params: [id, `Figur ${i} Spin`, "Beschreibung", (i % 5) + 1, now, now] });
      stmts.push({ sql: "INSERT INTO figure_categories (figure_id, category_id, is_primary) VALUES (?, 'cat-flow', 1)", params: [id] });
      stmts.push({ sql: "INSERT INTO figures_fts (rowid, figure_id, name, aliases, description, tags, categories) SELECT rowid, id, name, '', description, '', 'Flow' FROM figures WHERE id = ?", params: [id] });
    }
    await db.batch(stmts);
    const t0 = performance.now();
    const found = await service.list(filter({ query: "figur 19", difficulties: [1, 2, 3], sort: "difficulty" }));
    const all = await service.list(filter());
    const elapsed = performance.now() - t0;
    expect(found.length).toBeGreaterThan(0);
    expect(all).toHaveLength(2000);
    expect(elapsed).toBeLessThan(1500);
  });
});

describe("Beispieldaten", () => {
  it("importiert die 200 Starter-Figuren als Entwurf, nur einmal", async () => {
    const { service } = createTestEnv();
    const first = await service.importStarter(starter);
    expect(first).toEqual({ created: 200, skipped: 0, enriched: 0, categoriesCreated: 0 });
    const second = await service.importStarter(starter);
    expect(second).toEqual({ created: 0, skipped: 200, enriched: 0, categoriesCreated: 0 });

    const all = await service.list(filter());
    expect(all).toHaveLength(200);
    expect(all.every((f) => f.contentStatus === "draft" && f.tags.includes("Starter"))).toBe(true);
    const ballerina = all.find((f) => f.name === "Ballerina")!;
    expect(ballerina.primaryCategory?.name).toBe("Flexibility");
    expect(ballerina.difficulty).toBe(3);
    expect((await service.list(filter({ query: "Aysha" }))).map((f) => f.name)).toEqual(["Ayesha"]);
  });

  it("ergänzt eine bereits importierte Auswahl nur um die neuen Figuren", async () => {
    const { service } = createTestEnv();
    await service.importStarter({ figures: starter.figures.slice(0, 50) });
    expect(await service.importStarter(starter)).toEqual({ created: 150, skipped: 50, enriched: 0, categoriesCreated: 0 });
    expect(await service.count()).toBe(200);
  });

  it("ergänzt bei vorhandenen Figuren nur leere Felder und überschreibt nichts", async () => {
    const { service } = createTestEnv();
    const base = { id: "x-1", name: "Testfigur", level: 2, categories: [] as string[] };
    await service.importStarter({ figures: [{ ...base, dos: ["Eigener Hinweis"] }] });
    const result = await service.importStarter({
      figures: [{ ...base, aliases: ["Alias"], dos: ["Neuer Hinweis"], donts: ["Fehler"], safety_notes: ["Vorsicht"], prerequisites: ["Kraft"] }],
    });
    expect(result).toMatchObject({ created: 0, skipped: 0, enriched: 1 });
    const figure = (await service.list(filter()))[0]!;
    const input = (await service.inputFor(figure.id))!;
    expect(input.dos).toEqual(["Eigener Hinweis"]);
    expect([input.aliases, input.donts, input.safety, input.skills]).toEqual([["Alias"], ["Fehler"], ["Vorsicht"], ["Kraft"]]);
    expect(await service.importStarter({ figures: [{ ...base, aliases: ["Alias"], donts: ["Fehler"] }] })).toMatchObject({ enriched: 0, skipped: 1 });
  });

  it("ersetzt alte Figuren-IDs als Voraussetzung durch Namen", async () => {
    const { service } = createTestEnv();
    const base = { id: "x-2", name: "Testfigur 2", level: 2, categories: [] as string[] };
    await service.importStarter({ figures: [{ ...base, prerequisites: ["fig-003"] }] });
    expect(await service.importStarter({ figures: [{ ...base, prerequisites: ["Fireman Spin"] }] })).toMatchObject({ enriched: 1 });
    const figure = (await service.list(filter()))[0]!;
    expect((await service.inputFor(figure.id))!.skills).toEqual(["Fireman Spin"]);
  });

  it("lehnt ungültige Starterdaten ab", async () => {
    const { service } = createTestEnv();
    await expect(service.importStarter({ figures: [{ id: "x" }] })).rejects.toThrow("ungültig");
    expect(await service.count()).toBe(0);
  });
});
