import { describe, expect, it } from "vitest";
import path from "node:path";
import { ValidationError } from "@/domain/schemas";
import { buildLinearView, branchInfo, type Workflow } from "@/domain/workflow";
import { FigureService } from "@/services/figureService";
import { WorkflowService } from "@/services/workflowService";
import { createTestEnv, FakeMediaStore, openDb, tempDir } from "./helpers";

async function fig(service: FigureService, name: string, patch: Parameters<FigureService["newInput"]>[0] = {}) {
  return service.save(service.newInput({ name, ...patch }));
}

const names = (wf: Workflow, ids: string[]) => ids.map((id) => wf.nodes.find((n) => n.id === id)?.figure?.name ?? wf.nodes.find((n) => n.id === id)?.label);
const mainNames = (wf: Workflow) => buildLinearView(wf).mainPath.map((n) => n.figure?.name ?? n.label);

describe("Kurse speichern", () => {
  it("legt Kurse an, bearbeitet, filtert, dupliziert und löscht sie", async () => {
    const { planner } = createTestEnv();
    const a = await planner.create({ name: "Anfängerkurs", courseLevel: "beginner", goal: "Spins lernen" });
    const b = await planner.create({ name: "Inversion Workshop", courseLevel: "advanced", estimatedDurationMin: 90 });

    const all = await planner.list({ query: "", level: "all" });
    expect(all.map((w) => w.name).sort()).toEqual(["Anfängerkurs", "Inversion Workshop"]);
    expect((await planner.list({ query: "", level: "advanced" })).map((w) => w.id)).toEqual([b]);
    expect((await planner.list({ query: "spins", level: "all" })).map((w) => w.id)).toEqual([a]);
    expect(await planner.list({ query: "100%", level: "all" })).toHaveLength(0);

    await planner.update(a, { name: "Anfänger Fortgeschritten", description: "d", courseLevel: "beginner_intermediate", estimatedDurationMin: 60, goal: "g", notes: "n" });
    expect(await planner.get(a)).toMatchObject({ name: "Anfänger Fortgeschritten", courseLevel: "beginner_intermediate", estimatedDurationMin: 60, notes: "n" });

    await expect(planner.create({ name: "  " })).rejects.toThrow("Bitte einen Namen eingeben");
    await expect(planner.update(a, { ...(await planner.get(a))!, estimatedDurationMin: -5 })).rejects.toThrow("negativ");

    await planner.remove(b);
    expect(await planner.get(b)).toBeNull();
    expect(await planner.count()).toBe(1);
  });
});

describe("Linear Planner: Karten, Abschnitte, Reihenfolge, Dauer", () => {
  it("fügt Figuren (auch mehrfach) und Notiz-Karten hinzu und berechnet die Gesamtdauer", async () => {
    const { planner, service } = createTestEnv();
    const spin = await fig(service, "Fireman Spin");
    const hang = await fig(service, "Inside Leg Hang");
    const wf = await planner.create({ name: "Kurs" });

    const n1 = await planner.addFigure(wf, spin, { durationMin: 10 });
    await planner.addFigure(wf, hang, { durationMin: 15 });
    await planner.addFigure(wf, spin);
    await planner.addNote(wf, "Stretching", { durationMin: 5 });

    const w = (await planner.get(wf))!;
    expect(mainNames(w)).toEqual(["Fireman Spin", "Inside Leg Hang", "Fireman Spin", "Stretching"]);
    expect(buildLinearView(w).totalDurationMin).toBe(10 + 15 + 5 + 5);
    expect((await planner.list({ query: "", level: "all" }))[0]).toMatchObject({ nodeCount: 4, totalDurationMin: 35 });

    await planner.updateNode(wf, n1, { durationMin: 20, notes: "Langsam" });
    const updated = (await planner.get(wf))!;
    expect(updated.nodes.find((n) => n.id === n1)).toMatchObject({ durationMin: 20, notes: "Langsam" });
    expect(buildLinearView(updated).totalDurationMin).toBe(45);

    await expect(planner.updateNode(wf, n1, { durationMin: -1 })).rejects.toThrow("negativ");
    await expect(planner.addNote(wf, " ")).rejects.toThrow(ValidationError);
    await expect(planner.addFigure(wf, "gibt-es-nicht")).rejects.toThrow("existiert nicht mehr");
  });

  it("erstellt Abschnitte und ordnet Karten per Drag-&-Drop-Logik um, ohne etwas zu verlieren", async () => {
    const { planner, service } = createTestEnv();
    const [a, b, c] = [await fig(service, "A"), await fig(service, "B"), await fig(service, "C")];
    const wf = await planner.create({ name: "Kurs" });
    const warm = await planner.addSection(wf, "Warm-up");
    const tech = await planner.addSection(wf, "Technik");
    const n = {
      a: await planner.addFigure(wf, a, { placement: { type: "end", sectionId: warm }, durationMin: 5 }),
      b: await planner.addFigure(wf, b, { placement: { type: "end", sectionId: tech }, durationMin: 10 }),
      c: await planner.addFigure(wf, c, { placement: { type: "end", sectionId: tech }, durationMin: 15 }),
    };

    let view = buildLinearView((await planner.get(wf))!);
    expect(view.groups.map((g) => [g.section?.name, g.nodes.length, g.durationMin])).toEqual([
      ["Warm-up", 1, 5],
      ["Technik", 2, 25],
    ]);

    await planner.applyLinear(
      wf,
      [
        { sectionId: null, nodeIds: [] },
        { sectionId: warm, nodeIds: [n.c, n.a] },
        { sectionId: tech, nodeIds: [n.b] },
      ],
      [],
    );
    const moved = (await planner.get(wf))!;
    view = buildLinearView(moved);
    expect(view.groups.map((g) => names(moved, g.nodes.map((x) => x.id)))).toEqual([["C", "A"], ["B"]]);
    expect(view.totalDurationMin).toBe(30);

    await expect(planner.applyLinear(wf, [{ sectionId: warm, nodeIds: [n.a] }], [])).rejects.toThrow("passt nicht");
    await expect(planner.applyLinear(wf, [{ sectionId: "x", nodeIds: [n.a, n.b, n.c] }], [])).rejects.toThrow("Abschnitt");

    await planner.reorderSections(wf, [tech, warm]);
    const reordered = (await planner.get(wf))!;
    expect(mainNames(reordered)).toEqual(["B", "C", "A"]);

    await planner.updateSection(wf, warm, { name: "Aufwärmen", description: "d", notes: "n", plannedDurationMin: 15 });
    expect((await planner.get(wf))!.sections.find((s) => s.id === warm)).toMatchObject({ name: "Aufwärmen", plannedDurationMin: 15 });
    await expect(planner.updateSection(wf, warm, { name: " ", description: "", notes: "", plannedDurationMin: null })).rejects.toThrow("Namen");

    await planner.deleteSection(wf, warm);
    const afterDelete = (await planner.get(wf))!;
    expect(afterDelete.nodes).toHaveLength(3);
    expect(afterDelete.nodes.every((x) => x.seq !== null)).toBe(true);
    expect(mainNames(afterDelete).sort()).toEqual(["A", "B", "C"]);
  });

  it("fügt an einer bestimmten Stelle ein (nach Karte, Index) und kennt ein Fach für Nebenkarten", async () => {
    const { planner, service } = createTestEnv();
    const [a, b, c] = [await fig(service, "A"), await fig(service, "B"), await fig(service, "C")];
    const wf = await planner.create({ name: "Kurs" });
    const na = await planner.addFigure(wf, a);
    await planner.addFigure(wf, b);
    await planner.addFigure(wf, c, { placement: { type: "after", nodeId: na } });
    expect(mainNames((await planner.get(wf))!)).toEqual(["A", "C", "B"]);
    await planner.addFigure(wf, c, { placement: { type: "index", sectionId: null, index: 0 } });
    expect(mainNames((await planner.get(wf))!)).toEqual(["C", "A", "C", "B"]);
    await planner.addFigure(wf, a, { placement: { type: "tray" } });
    const w = (await planner.get(wf))!;
    expect(buildLinearView(w).tray).toHaveLength(1);
    expect(mainNames(w)).toHaveLength(4);
    expect(buildLinearView(w).totalDurationMin).toBe(20);
  });
});

describe("Verbindungen", () => {
  async function setup() {
    const env = createTestEnv();
    const [a, b, c] = [await fig(env.service, "A"), await fig(env.service, "B"), await fig(env.service, "C")];
    const wf = await env.planner.create({ name: "Kurs" });
    const na = await env.planner.addFigure(wf, a);
    const nb = await env.planner.addFigure(wf, b);
    const nc = await env.planner.addFigure(wf, c);
    return { ...env, wf, na, nb, nc };
  }

  it("legt Verbindungen ungeprüft an, bewertet sie und löscht sie nur ausdrücklich", async () => {
    const { planner, wf, na, nb } = await setup();
    const id = await planner.connect(wf, na, nb);
    let w = (await planner.get(wf))!;
    expect(w.connections).toEqual([expect.objectContaining({ id, sourceNodeId: na, targetNodeId: nb, rating: "unreviewed" })]);

    await planner.updateConnection(wf, id, {
      rating: "recommended",
      description: "Fließend",
      prerequisites: "Aufgewärmte Schultern",
      technicalNotes: "Hüfte hoch",
      alternativeNotes: "Über Cup Grip",
    });
    w = (await planner.get(wf))!;
    expect(w.connections[0]).toMatchObject({ rating: "recommended", description: "Fließend", prerequisites: "Aufgewärmte Schultern", technicalNotes: "Hüfte hoch", alternativeNotes: "Über Cup Grip" });

    await expect(planner.connect(wf, na, nb)).rejects.toThrow("bereits");
    await expect(planner.connect(wf, na, na)).rejects.toThrow("sich selbst");
    await expect(planner.updateConnection(wf, id, { ...w.connections[0]!, rating: "super" as never })).rejects.toThrow();

    await planner.setConnection(wf, nb, na, { rating: "not_recommended", description: "", prerequisites: "", technicalNotes: "", alternativeNotes: "" });
    await planner.setConnection(wf, nb, na, { rating: "possible", description: "ok", prerequisites: "", technicalNotes: "", alternativeNotes: "" });
    w = (await planner.get(wf))!;
    expect(w.connections).toHaveLength(2);
    expect(w.connections.find((c) => c.sourceNodeId === nb)!.rating).toBe("possible");

    await planner.removeConnection(wf, id);
    expect((await planner.get(wf))!.connections).toHaveLength(1);
  });

  it("mehrere Folgefiguren und Verzweigungen sind möglich; Karte löschen entfernt nur ihre Verbindungen", async () => {
    const { planner, wf, na, nb, nc } = await setup();
    await planner.connect(wf, na, nb);
    await planner.connect(wf, na, nc);
    await planner.connect(wf, nb, nc);
    let w = (await planner.get(wf))!;
    expect(w.connections.filter((c) => c.sourceNodeId === na)).toHaveLength(2);
    const info = branchInfo(w.nodes.find((n) => n.id === na)!, w.nodes.find((n) => n.id === nb)!, w.connections);
    expect(info.toNext?.targetNodeId).toBe(nb);
    expect(info.others.map((c) => c.targetNodeId)).toEqual([nc]);

    await planner.removeNode(wf, nb);
    w = (await planner.get(wf))!;
    expect(w.nodes).toHaveLength(2);
    expect(w.connections.map((c) => [c.sourceNodeId, c.targetNodeId])).toEqual([[na, nc]]);
  });

  it("hängt eine Verbindung um und behält Bewertung und Texte", async () => {
    const { planner, wf, na, nb, nc } = await setup();
    const id = await planner.connect(wf, na, nb, { rating: "recommended", description: "x", prerequisites: "p", technicalNotes: "t", alternativeNotes: "a" });
    await planner.reconnect(wf, id, na, nc);
    const w = (await planner.get(wf))!;
    expect(w.connections).toHaveLength(1);
    expect(w.connections[0]).toMatchObject({ id, sourceNodeId: na, targetNodeId: nc, rating: "recommended", description: "x", prerequisites: "p" });
    await planner.connect(wf, na, nb);
    await expect(planner.reconnect(wf, id, na, nb)).rejects.toThrow("bereits");
    await expect(planner.reconnect(wf, id, na, na)).rejects.toThrow("sich selbst");
  });

  it("verbindet nicht über Kursgrenzen hinweg", async () => {
    const { planner, service, wf, na } = await setup();
    const other = await planner.create({ name: "Anderer Kurs" });
    const x = await planner.addFigure(other, await fig(service, "X"));
    await expect(planner.connect(wf, na, x)).rejects.toThrow("existiert nicht mehr");
  });
});

describe("Wechsel zwischen Linear Planner und Visual Flow", () => {
  async function setup() {
    const env = createTestEnv();
    const ids = [await fig(env.service, "A"), await fig(env.service, "B"), await fig(env.service, "C"), await fig(env.service, "D")];
    const wf = await env.planner.create({ name: "Kurs" });
    return { ...env, ids, wf };
  }

  it("Linear → Flow: Karten bekommen gespeicherte Startpositionen, nichts geht verloren", async () => {
    const { planner, ids, wf } = await setup();
    await planner.addFigure(wf, ids[0]!);
    await planner.addFigure(wf, ids[1]!);
    await planner.addFigure(wf, ids[2]!, { placement: { type: "tray" } });

    expect((await planner.get(wf))!.nodes.every((n) => n.posX === null)).toBe(true);
    const laid = await planner.ensureLayout(wf);
    expect(laid.nodes.every((n) => n.posX !== null && n.posY !== null)).toBe(true);
    const main = buildLinearView(laid).mainPath;
    expect(main[1]!.posY! > main[0]!.posY!).toBe(true);

    await planner.savePositions(wf, [{ id: main[0]!.id, x: 123.5, y: -40 }]);
    const again = await planner.ensureLayout(wf);
    expect(again.nodes.find((n) => n.id === main[0]!.id)).toMatchObject({ posX: 123.5, posY: -40 });
    expect(again.nodes).toHaveLength(3);
  });

  it("Flow → Linear: verbundene Karte am Ende des Hauptpfads wird angehängt, Verzweigungen bleiben im Fach", async () => {
    const { planner, ids, wf } = await setup();
    const a = await planner.addFigure(wf, ids[0]!);
    const sec = await planner.addSection(wf, "Technik");
    await planner.applyLinear(wf, [{ sectionId: null, nodeIds: [] }, { sectionId: sec, nodeIds: [a] }], []);

    const b = await planner.addFigure(wf, ids[1]!, { connectFrom: a, posX: 300, posY: 0 });
    let w = (await planner.get(wf))!;
    expect(w.nodes.find((n) => n.id === b)).toMatchObject({ seq: 1, sectionId: sec });
    expect(mainNames(w)).toEqual(["A", "B"]);

    const alt = await planner.addFigure(wf, ids[2]!, { connectFrom: a, posX: 300, posY: 170 });
    w = (await planner.get(wf))!;
    expect(w.nodes.find((n) => n.id === alt)!.seq).toBeNull();
    expect(buildLinearView(w).tray.map((n) => n.id)).toEqual([alt]);

    const loose = await planner.addFigure(wf, ids[3]!, { placement: { type: "tray" }, posX: 600, posY: 600 });
    w = (await planner.get(wf))!;
    expect(buildLinearView(w).tray.map((n) => n.id).sort()).toEqual([alt, loose].sort());

    // Verbindung vom Ende des Hauptpfads zu einer losen Karte hängt diese an
    await planner.connect(wf, b, loose);
    w = (await planner.get(wf))!;
    expect(mainNames(w)).toEqual(["A", "B", "D"]);
    expect(buildLinearView(w).tray.map((n) => n.id)).toEqual([alt]);
    expect(w.nodes).toHaveLength(4);
    expect(w.connections).toHaveLength(3);
  });

  it("Umsortieren im Linear Planner löscht keine Verbindungen und Positionen", async () => {
    const { planner, ids, wf } = await setup();
    const [a, b, c] = [await planner.addFigure(wf, ids[0]!), await planner.addFigure(wf, ids[1]!), await planner.addFigure(wf, ids[2]!)];
    await planner.connect(wf, a, b, { rating: "recommended", description: "x", prerequisites: "", technicalNotes: "", alternativeNotes: "" });
    await planner.connect(wf, b, c);
    await planner.ensureLayout(wf);
    const before = (await planner.get(wf))!;

    await planner.applyLinear(wf, [{ sectionId: null, nodeIds: [c, a, b] }], []);
    const after = (await planner.get(wf))!;
    expect(mainNames(after)).toEqual(["C", "A", "B"]);
    expect(after.connections).toEqual(before.connections);
    expect(after.nodes.map((n) => [n.id, n.posX, n.posY]).sort()).toEqual(before.nodes.map((n) => [n.id, n.posX, n.posY]).sort());

    // eine Karte in den Nebenzweig verschieben behält ihre Verbindungen
    await planner.applyLinear(wf, [{ sectionId: null, nodeIds: [c, b] }], [a]);
    const tray = (await planner.get(wf))!;
    expect(buildLinearView(tray).tray.map((n) => n.id)).toEqual([a]);
    expect(tray.connections).toHaveLength(2);
  });

  it("dupliziert einen Kurs vollständig (Abschnitte, Karten, Positionen, Verbindungen)", async () => {
    const { planner, ids, wf } = await setup();
    const sec = await planner.addSection(wf, "Technik");
    const a = await planner.addFigure(wf, ids[0]!, { placement: { type: "end", sectionId: sec }, durationMin: 7 });
    const b = await planner.addFigure(wf, ids[1]!, { connectFrom: a, posX: 10, posY: 20 });
    await planner.updateConnection(wf, (await planner.get(wf))!.connections[0]!.id, { rating: "possible", description: "d", prerequisites: "p", technicalNotes: "t", alternativeNotes: "a" });
    expect(b).toBeTruthy();

    const copyId = await planner.duplicate(wf);
    const copy = (await planner.get(copyId))!;
    const orig = (await planner.get(wf))!;
    expect(copy.name).toBe("Kurs (Kopie)");
    expect(copy.sections.map((s) => s.name)).toEqual(["Technik"]);
    expect(copy.nodes.map((n) => [n.figure?.name, n.seq, n.durationMin, n.posX, n.posY])).toEqual(orig.nodes.map((n) => [n.figure?.name, n.seq, n.durationMin, n.posX, n.posY]));
    expect(copy.connections[0]).toMatchObject({ rating: "possible", description: "d", prerequisites: "p", technicalNotes: "t", alternativeNotes: "a" });
    expect(copy.nodes.every((n) => !orig.nodes.some((o) => o.id === n.id))).toBe(true);
    expect(copy.connections[0]!.sourceNodeId).toBe(copy.nodes.find((n) => n.figure?.name === "A")!.id);
  });
});

describe("Figuren und Kurse", () => {
  it("löscht keine Figur, die ein Kurs verwendet – erst nach Entfernen aus dem Kurs", async () => {
    const { planner, service } = createTestEnv();
    const f = await fig(service, "Fireman Spin");
    const wf = await planner.create({ name: "Mein Kurs" });
    const node = await planner.addFigure(wf, f);

    expect((await service.getDeleteImpact(f)).usedInWorkflows).toEqual([{ id: wf, name: "Mein Kurs" }]);
    await expect(service.remove(f)).rejects.toThrow("Mein Kurs");
    expect(await service.get(f)).not.toBeNull();

    await planner.removeNode(wf, node);
    await service.remove(f);
    expect(await service.get(f)).toBeNull();
  });

  it("zeigt aktuelle Figurendaten in den Karten (Name, Level, Kategorie, Bild)", async () => {
    const { planner, service } = createTestEnv();
    const f = await fig(service, "Ballerina", { difficulty: 3, primaryCategoryId: "cat-flexibility" });
    const wf = await planner.create({ name: "K" });
    await planner.addFigure(wf, f);
    await service.save({ ...(await service.inputFor(f))!, name: "Ballerina neu", difficulty: 4 });
    const node = (await planner.get(wf))!.nodes[0]!;
    expect(node.figure).toMatchObject({ name: "Ballerina neu", difficulty: 4, primaryCategory: expect.objectContaining({ name: "Flexibility" }) });
  });
});

describe("Smart Suggestions im Kurs", () => {
  async function setup() {
    const env = createTestEnv();
    const { service, planner } = env;
    const ballerina = await fig(service, "Ballerina", { difficulty: 3, primaryCategoryId: "cat-flexibility" });
    const hang = await fig(service, "Inside Leg Hang", { difficulty: 3, primaryCategoryId: "cat-inverts" });
    const spin = await fig(service, "Fireman Spin", {
      difficulty: 2,
      primaryCategoryId: "cat-spins",
      successors: [
        { figureId: ballerina, description: "Fließend", reason: "Gleiche Drehrichtung" },
      ],
      discouraged: [{ figureId: hang, description: "", reason: "Zu früh" }],
    });
    const wf = await planner.create({ name: "Kurs", courseLevel: "intermediate" });
    const start = await planner.addFigure(wf, spin);
    return { ...env, ballerina, hang, spin, wf, start };
  }

  it("liefert nachvollziehbare Empfehlungen nur aus der Bibliothek und verändert nichts", async () => {
    const { planner, service, wf, start, ballerina, hang } = await setup();
    const libraryBefore = JSON.stringify(await service.list({ query: "", difficulties: [], categoryIds: [], tagIds: [], favoritesOnly: false, sort: "name", direction: "asc" }));
    const wfBefore = JSON.stringify(await planner.get(wf));

    const r = (await planner.suggestions(wf, start))!;
    const byId = new Map(r.items.map((i) => [i.figure.id, i]));
    expect(byId.get(ballerina)).toMatchObject({ tier: "recommended" });
    expect(byId.get(hang)).toMatchObject({ tier: "not_recommended" });
    expect(byId.get(ballerina)!.reasons.some((x) => x.text.includes("Gleiche Drehrichtung"))).toBe(true);

    expect(JSON.stringify(await service.list({ query: "", difficulties: [], categoryIds: [], tagIds: [], favoritesOnly: false, sort: "name", direction: "asc" }))).toBe(libraryBefore);
    expect(JSON.stringify(await planner.get(wf))).toBe(wfBefore);
  });

  it("übernimmt einen Vorschlag im Linear Planner hinter die Karte; Verbindung bleibt ungeprüft", async () => {
    const { planner, wf, start, ballerina } = await setup();
    const extra = await planner.addNote(wf, "Stretching");
    const id = await planner.adoptSuggestion(wf, start, ballerina, "linear");
    const w = (await planner.get(wf))!;
    expect(mainNames(w)).toEqual(["Fireman Spin", "Ballerina", "Stretching"]);
    expect(w.connections).toEqual([expect.objectContaining({ sourceNodeId: start, targetNodeId: id, rating: "unreviewed" })]);
    expect(extra).toBeTruthy();
    // Bereits übernommen: wird als „bereits verwendet“ gekennzeichnet
    const again = (await planner.suggestions(wf, start))!;
    expect(again.items.find((i) => i.figure.id === ballerina)!.reasons.some((x) => x.code === "already_used")).toBe(true);
  });

  it("übernimmt einen Vorschlag im Visual Flow als Folgekarte mit Position", async () => {
    const { planner, wf, start, ballerina } = await setup();
    await planner.ensureLayout(wf);
    const id = await planner.adoptSuggestion(wf, start, ballerina, "flow");
    const w = (await planner.get(wf))!;
    const node = w.nodes.find((n) => n.id === id)!;
    const ctx = w.nodes.find((n) => n.id === start)!;
    expect(node.posX).toBe(ctx.posX! + 320);
    expect(node.seq).toBe(1); // Start war Ende des Hauptpfads
    expect(w.connections[0]).toMatchObject({ sourceNodeId: start, targetNodeId: id, rating: "unreviewed" });
  });

  it("blendet ausgeblendete Vorschläge für diese Karte aus und kann sie wiederherstellen", async () => {
    const { planner, wf, start, ballerina } = await setup();
    await planner.dismissSuggestion(wf, start, ballerina);
    const r = (await planner.suggestions(wf, start))!;
    expect(r.items.some((i) => i.figure.id === ballerina)).toBe(false);
    expect(r.dismissedCount).toBe(1);
    await planner.restoreDismissed(wf, start);
    expect((await planner.suggestions(wf, start))!.items.some((i) => i.figure.id === ballerina)).toBe(true);
  });

  it("gibt für Notiz-Karten keine Vorschläge", async () => {
    const { planner, wf } = await setup();
    const note = await planner.addNote(wf, "Pause");
    expect(await planner.suggestions(wf, note)).toBeNull();
  });

  it("prüft Voraussetzungen anhand des bisherigen Ablaufs", async () => {
    const { planner, service, wf, start } = await setup();
    const climb = await fig(service, "Basic Climb", { difficulty: 2, primaryCategoryId: "cat-spins" });
    const sit = await fig(service, "Pole Sit", { difficulty: 2, primaryCategoryId: "cat-spins", prerequisiteFigureIds: [climb] });
    const spinInput = (await service.inputFor((await planner.get(wf))!.nodes[0]!.figureId!))!;
    await service.save({ ...spinInput, successors: [...spinInput.successors, { figureId: sit, description: "", reason: "" }] });

    let r = (await planner.suggestions(wf, start))!;
    expect(r.items.find((i) => i.figure.id === sit)!.tier).toBe("check_prerequisites");

    await planner.addFigure(wf, climb, { placement: { type: "index", sectionId: null, index: 0 } });
    r = (await planner.suggestions(wf, start))!;
    expect(r.items.find((i) => i.figure.id === sit)!.tier).toBe("recommended");
  });
});

describe("Persistenz nach Neustart", () => {
  it("lädt Kurse mit Abschnitten, Karten, Positionen und Verbindungen aus der Datei wieder", async () => {
    const dir = tempDir();
    let wfId = "";
    {
      const db = openDb(path.join(dir, "test.db"));
      const service = new FigureService(db, new FakeMediaStore(path.join(dir, "media")));
      const planner = new WorkflowService(db);
      const f1 = await fig(service, "Fireman Spin");
      const f2 = await fig(service, "Ballerina");
      wfId = await planner.create({ name: "Überlebt", courseLevel: "intermediate", goal: "Ziel", notes: "Notiz", estimatedDurationMin: 60 });
      const sec = await planner.addSection(wfId, "Technik");
      const a = await planner.addFigure(wfId, f1, { placement: { type: "end", sectionId: sec }, durationMin: 12 });
      const b = await planner.addFigure(wfId, f2, { connectFrom: a, posX: 321, posY: 654 });
      await planner.setConnection(wfId, a, b, { rating: "recommended", description: "gut", prerequisites: "", technicalNotes: "", alternativeNotes: "" });
      await planner.savePositions(wfId, [{ id: a, x: 11, y: 22 }]);
      db.raw.close();
    }
    const db2 = openDb(path.join(dir, "test.db"));
    const planner2 = new WorkflowService(db2);
    const wf = (await planner2.get(wfId))!;
    expect(wf).toMatchObject({ name: "Überlebt", courseLevel: "intermediate", goal: "Ziel", notes: "Notiz", estimatedDurationMin: 60 });
    expect(wf.sections.map((s) => s.name)).toEqual(["Technik"]);
    expect(mainNames(wf)).toEqual(["Fireman Spin", "Ballerina"]);
    expect(wf.nodes.find((n) => n.figure?.name === "Fireman Spin")).toMatchObject({ posX: 11, posY: 22, durationMin: 12 });
    expect(wf.nodes.find((n) => n.figure?.name === "Ballerina")).toMatchObject({ posX: 321, posY: 654 });
    expect(wf.connections[0]).toMatchObject({ rating: "recommended", description: "gut" });
    expect(buildLinearView(wf).totalDurationMin).toBe(17);
  });
});
