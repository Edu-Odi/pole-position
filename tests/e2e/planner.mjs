// End-to-End-Test des Course Planners (Linear, Visual Flow, Smart Suggestions, Neustart) gegen die echte App.
import path from "node:path";
import { createRunner, expect, TMP } from "./lib.mjs";

const r = createRunner({ dataDirName: "e2e-planner", port: 9334 });
const { step } = r;
let page;

const go = async (hash) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(300);
};
const cardNames = () => page.$$eval('[data-testid="plan-card"]', (els) => els.map((e) => e.querySelector("span.font-semibold")?.textContent));
const sectionCards = (label) =>
  page.$$eval(`[data-testid="plan-section"][aria-label="${label}"] [data-testid="plan-card"]`, (els) => els.map((e) => e.querySelector("span.font-semibold")?.textContent));
const trayCards = () => page.$$eval('[data-testid="plan-tray"] [data-testid="plan-card"]', (els) => els.map((e) => e.querySelector("span.font-semibold")?.textContent));
const total = () => page.getByTestId("total-duration").innerText();
const palette = () => page.getByRole("complementary", { name: "Figurenbibliothek" });
const addFromPalette = async (name, search = name) => {
  await palette().getByLabel("Figuren in der Bibliothek suchen").fill(search);
  await page.getByRole("button", { name: `${name} zum Kurs hinzufügen`, exact: true }).click();
};
const card = (name) => page.locator('[data-testid="plan-card"]', { has: page.locator(`span.font-semibold:text-is("${name}")`) });

async function mouseDrag(from, to, { dx = 0, dy = 0 } = {}) {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 12, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 25 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(500);
}

r.fresh();
page = await r.launch();

await step("Vorbereitung: Starter-Figuren importieren und Beziehungen hinterlegen", async () => {
  await go("#/settings");
  await page.getByRole("button", { name: "Starter-Figuren importieren" }).click();
  await page.getByText(/200 Figuren importiert/).waitFor();
  await page.evaluate(async () => {
    const inv = window.__TAURI_INTERNALS__.invoke;
    const id = async (name) => (await inv("db_query", { sql: "SELECT id FROM figures WHERE name = ?", params: [name] }))[0].id;
    const rel = async (a, b, type, reason, desc = "") =>
      inv("db_execute", {
        sql: "INSERT INTO figure_relations (id, from_figure_id, to_figure_id, relation_type, description, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'x', 'x')",
        params: [crypto.randomUUID(), await id(a), await id(b), type, desc, reason],
      });
    await rel("Fireman Spin", "Ballerina", "recommended_successor", "Gleiche Drehrichtung", "Fließender Übergang");
    await rel("Fireman Spin", "Inside Leg Hang", "discouraged_successor", "Zu früh im Kurs");
    await rel("Fireman Spin", "Pole Sit", "recommended_successor", "");
    await inv("db_execute", {
      sql: "INSERT INTO figure_prerequisites (id, figure_id, kind, required_figure_id, position) VALUES (?, ?, 'figure', ?, 0)",
      params: [crypto.randomUUID(), await id("Pole Sit"), await id("Basic Climb")],
    });
  });
});

await step("Course Planner: leere Liste, Kurs anlegen", async () => {
  await page.getByRole("link", { name: "Course Planner" }).click();
  await page.getByText("Noch kein Kurs geplant").waitFor();
  await page.getByRole("button", { name: "Ersten Kurs anlegen" }).click();
  await page.locator("#wf-name").fill("Anfängerkurs");
  await page.getByLabel("Kurslevel").click();
  await page.getByRole("option", { name: "Beginner / Intermediate", exact: true }).click();
  await page.locator("#wf-minutes").fill("60");
  await page.getByRole("button", { name: "Kurs anlegen" }).click();
  await page.getByTestId("workflow-title").waitFor();
  expect((await page.getByTestId("workflow-title").innerText()) === "Anfängerkurs", "Titel");
  await page.getByText("Beginner / Intermediate").first().waitFor();
});

await step("Linear: Figuren per Klick hinzufügen, Gesamtdauer wird berechnet", async () => {
  await addFromPalette("Fireman Spin");
  await addFromPalette("Pirouette");
  await addFromPalette("Body Wave");
  await page.waitForTimeout(400);
  expect((await cardNames()).join() === "Fireman Spin,Pirouette,Body Wave", `Karten: ${await cardNames()}`);
  expect((await total()) === "15 min", `Gesamtdauer: ${await total()}`);
});

await step("Linear: Dauer ändern aktualisiert die Gesamtdauer", async () => {
  const input = page.getByLabel("Dauer in Minuten für Fireman Spin");
  await input.fill("10");
  await input.blur();
  await page.waitForFunction(() => document.querySelector('[data-testid="total-duration"]')?.textContent === "20 min");
});

await step("Linear: Abschnitte anlegen, Karte per Drag & Drop in einen Abschnitt ziehen", async () => {
  for (const name of ["Warm-up", "Technik"]) {
    await page.getByLabel("Name des neuen Abschnitts").fill(name);
    await page.getByRole("button", { name: "Abschnitt", exact: true }).click();
    await page.getByRole("heading", { name, exact: true }).waitFor();
  }
  const bodyWave = card("Body Wave");
  const warm = page.locator('[data-testid="plan-section"][aria-label="Warm-up"] ul');
  await mouseDrag(page.getByLabel("Body Wave verschieben"), warm);
  expect((await sectionCards("Warm-up")).join() === "Body Wave", `Warm-up: ${await sectionCards("Warm-up")}`);
  expect((await sectionCards("Ohne Abschnitt")).join() === "Fireman Spin,Pirouette", `Ohne: ${await sectionCards("Ohne Abschnitt")}`);
  expect(!!bodyWave, "x");
});

await step("Linear: Reihenfolge per Drag & Drop ändern", async () => {
  await mouseDrag(page.getByLabel("Pirouette verschieben"), card("Fireman Spin"), { dy: -20 });
  expect((await sectionCards("Ohne Abschnitt")).join() === "Pirouette,Fireman Spin", `Reihenfolge: ${await sectionCards("Ohne Abschnitt")}`);
  await mouseDrag(page.getByLabel("Pirouette verschieben"), card("Fireman Spin"), { dy: 25 });
  expect((await sectionCards("Ohne Abschnitt")).join() === "Fireman Spin,Pirouette", `zurück: ${await sectionCards("Ohne Abschnitt")}`);
});

await step("Linear: Figur aus der Bibliothek in einen Abschnitt ziehen", async () => {
  await palette().getByLabel("Figuren in der Bibliothek suchen").fill("Ballerina");
  const row = palette().locator("li", { hasText: "Ballerina" }).first();
  await mouseDrag(row, page.locator('[data-testid="plan-section"][aria-label="Technik"] ul'));
  expect((await sectionCards("Technik")).join() === "Ballerina", `Technik: ${await sectionCards("Technik")}`);
  expect((await total()) === "25 min", `Gesamtdauer: ${await total()}`);
});

await step("Linear: Übergang bewerten (Empfohlen) und Details speichern", async () => {
  const chip = page.getByTestId("transition-chip").first();
  expect((await chip.getAttribute("data-rating")) === "unreviewed", "Standard ist ungeprüft");
  await chip.click();
  await page.getByRole("dialog").getByText("Übergang bewerten").waitFor();
  await page.getByRole("radio", { name: "Empfohlen", exact: true }).click();
  await page.locator("#conn-desc").fill("Aus dem Spin direkt in die Pirouette");
  await page.locator("#conn-pre").fill("Schultern aufgewärmt");
  await page.getByRole("button", { name: "Verbindung anlegen" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transition-chip"]')?.getAttribute("data-rating") === "recommended");
});

await step("Smart Suggestions: Stufen, Begründungen, nur Bibliotheksfiguren", async () => {
  await page.getByRole("button", { name: "Karte Fireman Spin auswählen" }).click();
  await page.getByRole("region", { name: "Vorschläge für Folgefiguren" }).waitFor();
  const panel = page.getByRole("region", { name: "Vorschläge für Folgefiguren" });
  const text = await panel.innerText();
  expect(text.includes("EMPFOHLEN (1)") || text.toUpperCase().includes("EMPFOHLEN (1)"), `Empfohlen-Gruppe fehlt:\n${text.slice(0, 600)}`);
  expect(text.includes("Gleiche Drehrichtung"), "Begründung der Trainerin fehlt");
  expect(text.toUpperCase().includes("NICHT EMPFOHLEN (1)") && text.includes("Zu früh im Kurs"), "Nicht empfohlen fehlt");
  expect(text.toUpperCase().includes("VORAUSSETZUNGEN ÜBERPRÜFEN (1)") && text.includes("Voraussetzung fehlt im bisherigen Ablauf: Basic Climb"), "Voraussetzungen fehlen");
  expect(text.toUpperCase().includes("MÖGLICHERWEISE PASSEND"), "Heuristik fehlt");
  expect(text.includes("Als Folgefigur hinterlegt"), "Reason");
  const tiers = await panel.locator("li[data-tier]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-tier"), e.querySelector("a")?.textContent]));
  const rec = tiers.filter((t) => t[0] === "recommended").map((t) => t[1]);
  expect(rec.join() === "Ballerina", `Empfohlen: ${rec}`);
  const lib = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("db_query", { sql: "SELECT name FROM figures", params: [] }));
  const names = new Set(lib.map((f) => f.name));
  expect(tiers.every((t) => names.has(t[1])), "Vorschlag nicht aus der Bibliothek");
});

await step("Smart Suggestions: Vorschlag übernehmen, ignorieren, als Favorit markieren", async () => {
  await page.getByRole("button", { name: "Chair Spin in den Kurs übernehmen" }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="plan-section"][aria-label="Ohne Abschnitt"] [data-testid="plan-card"]')].length === 3);
  expect((await sectionCards("Ohne Abschnitt")).join() === "Fireman Spin,Chair Spin,Pirouette", `Nach Übernahme: ${await sectionCards("Ohne Abschnitt")}`);
  const chips = await page.getByTestId("transition-chip").evaluateAll((els) => els.map((e) => e.getAttribute("data-rating")));
  expect(chips[0] === "unreviewed", `Übernommene Verbindung muss ungeprüft sein: ${chips}`);

  await page.getByRole("button", { name: "Front Hook Spin ignorieren" }).click();
  await page.getByRole("button", { name: /ausgeblendete Vorschläge wieder anzeigen/ }).waitFor();
  expect((await page.getByRole("region", { name: "Vorschläge für Folgefiguren" }).innerText()).includes("Front Hook Spin") === false, "Ignorierter Vorschlag noch sichtbar");

  await page.getByRole("button", { name: "Back Hook Spin als Favorit markieren" }).click();
  await page.getByRole("button", { name: "Back Hook Spin aus Favoriten entfernen" }).waitFor();
  await page.getByRole("button", { name: "Back Hook Spin aus Favoriten entfernen" }).click();
});

await step("Visual Flow: gleiche Daten, Verbindungsfarben nach Bewertung", async () => {
  await page.getByLabel("Visual Flow", { exact: true }).click();
  await page.getByTestId("flow-canvas").waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__node").length === 5);
  const names = await page.$$eval('[data-testid="flow-card"] p.font-semibold', (els) => els.map((e) => e.textContent).sort());
  expect(names.join() === "Ballerina,Body Wave,Chair Spin,Fireman Spin,Pirouette", `Flow-Karten: ${names}`);
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 2);
  const strokes = await (
    await page.waitForFunction(() => {
      const s = [...document.querySelectorAll(".react-flow__edge-path")].map((e) => getComputedStyle(e).stroke);
      return s.includes("rgb(34, 197, 94)") && s.includes("rgb(148, 163, 184)") ? s : null;
    })
  ).jsonValue();
  expect(strokes.includes("rgb(34, 197, 94)") && strokes.includes("rgb(148, 163, 184)"), `Farben: ${strokes}`);
  const order = await page.$$eval('[data-testid="flow-card"]', (els) => els.map((e) => e.textContent.match(/Ablauf #\d|Nebenzweig/)?.[0]));
  expect(order.filter((o) => o?.startsWith("Ablauf")).length === 5, `Ablaufnummern: ${order}`);
  await page.screenshot({ path: path.join(TMP, "planner-flow-1.png") });
});

await step("Visual Flow: Verbindung auswählen, bewerten (Nicht empfohlen), Farbe wechselt", async () => {
  const edges = await page.$$eval(".react-flow__edge", (els) => els.map((e) => [e.getAttribute("data-id"), getComputedStyle(e.querySelector(".react-flow__edge-path")).stroke]));
  const gray = edges.find((e) => e[1] === "rgb(148, 163, 184)");
  // Gerade Verbindungen haben keine Breite: deshalb am Pfad entlang einen Klickpunkt berechnen
  const pt = await page.evaluate((id) => {
    const p = document.querySelector(`.react-flow__edge[data-id="${id}"] .react-flow__edge-path`);
    const at = p.getPointAtLength(p.getTotalLength() * 0.3);
    const m = p.getScreenCTM();
    return { x: m.a * at.x + m.c * at.y + m.e, y: m.b * at.x + m.d * at.y + m.f };
  }, gray[0]);
  await page.mouse.click(pt.x, pt.y);
  await page.getByRole("region", { name: "Ausgewählte Verbindung" }).waitFor();
  await page.getByRole("radio", { name: "Nicht empfohlen" }).click();
  await page.locator("#conn-tech").fill("Nur mit Spotter");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForFunction((id) => {
    const el = document.querySelector(`.react-flow__edge[data-id="${id}"] .react-flow__edge-path`);
    return !!el && getComputedStyle(el).stroke === "rgb(239, 68, 68)";
  }, gray[0]);
});

await step("Visual Flow: Figur per Drag & Drop auf die Fläche, verbinden, Position speichern", async () => {
  await palette().getByLabel("Figuren in der Bibliothek suchen").fill("Pole Walk");
  const row = palette().locator("li", { hasText: "Pole Walk" }).first();
  const canvas = page.getByTestId("flow-canvas");
  const box = await canvas.boundingBox();
  // Fläche verkleinern, damit rechts und unten Platz für die neue Karte bleibt
  await page.locator(".react-flow__controls-zoomout").click();
  await page.locator(".react-flow__controls-zoomout").click();
  await page.waitForTimeout(500);
  // freie Stelle auf der Fläche suchen, damit die neue Karte keine andere (und keine Anschlusspunkte) verdeckt
  const spot = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="flow-canvas"]').getBoundingClientRect();
    const z = parseFloat(/scale\(([\d.]+)\)/.exec(document.querySelector(".react-flow__viewport").style.transform)?.[1] ?? "1");
    const w = 240 * z + 40, h = 120 * z + 40;
    const rects = [...document.querySelectorAll(".react-flow__node, .react-flow__panel, .react-flow__controls, .react-flow__minimap")].map((e) => e.getBoundingClientRect());
    for (let y = c.top + h / 2; y < c.bottom - h / 2; y += 20) {
      for (let x = c.left + w / 2; x < c.right - w / 2; x += 20) {
        const ok = rects.every((r) => x + w / 2 < r.left || x - w / 2 > r.right || y + h / 2 < r.top || y - h / 2 > r.bottom);
        if (ok) return { x: x - c.left, y: y - c.top };
      }
    }
    return null;
  });
  expect(spot, "Keine freie Stelle auf der Fläche");
  await row.dragTo(canvas, { targetPosition: spot });
  await page.waitForTimeout(1200);
  const nodeCount = await page.locator(".react-flow__node").count();
  expect(nodeCount === 6, `Knoten nach Drop: ${nodeCount}`);
  const newCard = page.locator('[data-testid="flow-card"]', { hasText: "Pole Walk" });
  expect((await newCard.innerText()).includes("Nebenzweig"), "Neue Karte ohne Verbindung gehört in den Nebenzweig");

  // Ballerina ist die letzte Karte des Hauptpfads: Verbindung Ballerina → Pole Walk hängt Pole Walk an
  const ballerina = page.locator('[data-testid="flow-card"]', { hasText: "Ballerina" });
  const handle = ballerina.locator('.react-flow__handle[data-handleid="right"]');
  await mouseDrag(handle, newCard.locator('.react-flow__handle[data-handleid="left"]'));
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge").length === 3);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="flow-card"]')].find((e) => e.textContent.includes("Pole Walk"))?.textContent.includes("Ablauf #6"));
  await page.getByRole("region", { name: "Ausgewählte Verbindung" }).waitFor();
});

await step("Visual Flow: Karte verschieben wird gespeichert", async () => {
  const c = page.locator('[data-testid="flow-card"]', { hasText: "Pole Walk" });
  const before = await c.boundingBox();
  await page.mouse.move(before.x + 60, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x + 60, before.y + 80, { steps: 5 });
  await page.mouse.move(before.x + 20, before.y + 170, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const rows = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("db_query", { sql: "SELECT pos_x, pos_y FROM workflow_nodes n JOIN figures f ON f.id = n.figure_id WHERE f.name = 'Pole Walk'", params: [] }));
  expect(rows.length === 1 && rows[0].pos_x !== null, `Position nicht gespeichert: ${JSON.stringify(rows)}`);
  r.state.polePos = rows[0];
});

await step("Vorschläge im Visual Flow: Übernehmen legt Folgekarte mit Position und ungeprüfter Verbindung an", async () => {
  await page.getByRole("button", { name: "Karte Pole Walk auswählen" }).count();
  await page.locator('[data-testid="flow-card"]', { hasText: "Fireman Spin" }).click();
  await page.getByRole("region", { name: "Vorschläge für Folgefiguren" }).waitFor();
  const before = await page.locator(".react-flow__node").count();
  await page.getByRole("button", { name: "Carousel Spin in den Kurs übernehmen" }).click();
  await page.waitForFunction((n) => document.querySelectorAll(".react-flow__node").length === n + 1, before);
  const rows = await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("db_query", {
      sql: "SELECT c.rating, n.pos_x, n.seq FROM workflow_connections c JOIN workflow_nodes n ON n.id = c.target_node_id JOIN figures f ON f.id = n.figure_id WHERE f.name = 'Carousel Spin'",
      params: [],
    }),
  );
  expect(rows.length === 1 && rows[0].rating === "unreviewed" && rows[0].pos_x !== null && rows[0].seq === null, `Übernahme im Flow: ${JSON.stringify(rows)}`);
});

await step("Zurück zum Linear Planner: nichts ging verloren; Nebenzweig im Fach; Hauptpfad-Anhang", async () => {
  await page.getByLabel("Linear Planner", { exact: true }).click();
  await page.getByTestId("linear-planner").waitFor();
  await page.waitForTimeout(500);
  expect((await sectionCards("Technik")).join() === "Ballerina,Pole Walk", `Technik: ${await sectionCards("Technik")}`);
  expect((await sectionCards("Warm-up")).join() === "Body Wave", "Warm-up");
  expect((await trayCards()).join() === "Carousel Spin", `Nebenzweig: ${await trayCards()}`);
  expect((await total()) === "35 min", `Gesamtdauer ohne Nebenzweig: ${await total()}`);
  const fsText = await card("Fireman Spin").innerText();
  expect(fsText.includes("Weitere Verbindungen") && fsText.includes("Carousel Spin"), "Verzweigung nicht sichtbar");
});

await step("Linear: Nebenkarte per Drag & Drop in den Ablauf einordnen", async () => {
  await page.getByTestId("plan-tray").scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('[data-testid="linear-planner"]').scrollTo(0, 99999));
  await page.waitForTimeout(300);
  await mouseDrag(page.getByLabel("Carousel Spin verschieben"), page.locator('[data-testid="plan-section"][aria-label="Technik"] ul'), { dy: 20 });
  expect((await sectionCards("Technik")).includes("Carousel Spin"), `Technik: ${await sectionCards("Technik")}`);
  expect((await trayCards()).length === 0, "Fach nicht leer");
  expect((await total()) === "40 min", `Gesamtdauer: ${await total()}`);
});

await step("Abschnitt löschen: Karten bleiben erhalten (Bestätigung nennt Auswirkungen)", async () => {
  await page.getByRole("button", { name: "Abschnitt Warm-up löschen" }).click();
  const dlg = page.getByRole("alertdialog");
  await dlg.getByText(/Karte\(n\) bleiben im Ablauf erhalten/).waitFor();
  await dlg.getByRole("button", { name: "Abschnitt löschen" }).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="plan-section"][aria-label="Warm-up"]'));
  expect((await cardNames()).length === 7 || (await cardNames()).length === 6, `Karten: ${await cardNames()}`);
  expect((await cardNames()).includes("Body Wave") && (await cardNames()).includes("Carousel Spin"), "Karten verloren");
});

await step("Karte entfernen: Bestätigung nennt Verbindungen; Figur bleibt in der Bibliothek", async () => {
  const before = (await cardNames()).length;
  await page.getByRole("button", { name: "Pirouette entfernen" }).click();
  const dlg = page.getByRole("alertdialog");
  await dlg.getByText(/Verbindung\(en\)/).waitFor();
  await dlg.getByRole("button", { name: "Karte entfernen" }).click();
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="plan-card"]').length === n - 1, before);
  const lib = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("db_query", { sql: "SELECT COUNT(*) AS n FROM figures WHERE name = 'Pirouette'", params: [] }));
  expect(lib[0].n === 1, "Figur wurde gelöscht");
});

await step("Figur in Kurs verwendet: Löschen in der Bibliothek ist blockiert", async () => {
  await go("#/figures");
  await page.getByLabel("Figuren durchsuchen").fill("Ballerina");
  await page.getByRole("link", { name: /Ballerina/ }).first().click();
  await page.getByRole("button", { name: "Löschen", exact: true }).click();
  const dlg = page.getByRole("alertdialog");
  await dlg.getByText(/wird in einem Kurs verwendet/).waitFor();
  expect(await dlg.getByRole("button", { name: "Endgültig löschen" }).isDisabled(), "Löschen-Button sollte deaktiviert sein");
  await dlg.getByRole("button", { name: "Abbrechen" }).click();
});

await step("Kursliste und Duplizieren", async () => {
  await page.getByRole("link", { name: "Course Planner" }).click();
  await page.getByText("Anfängerkurs").first().waitFor();
  await page.getByRole("button", { name: "Anfängerkurs duplizieren" }).click();
  await page.getByTestId("workflow-title").filter({ hasText: "Anfängerkurs (Kopie)" }).waitFor();
  const n = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("db_query", { sql: "SELECT (SELECT COUNT(*) FROM workflow_nodes) AS nodes, (SELECT COUNT(*) FROM workflows) AS wfs", params: [] }));
  expect(n[0].wfs === 2 && n[0].nodes % 2 === 0, `Kopie unvollständig: ${JSON.stringify(n)}`);
  await page.getByRole("button", { name: "Kurs löschen" }).click();
  await page.getByRole("button", { name: "Kurs löschen", exact: true }).last().click();
  await page.waitForURL(/#\/planner$/);
});

await step("Planner-Screenshots", async () => {
  await page.getByRole("link", { name: /Anfängerkurs/ }).first().click();
  await page.getByTestId("linear-planner").waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(TMP, "planner-linear.png") });
});

const snapshot = async () => {
  const wf = await page.evaluate(async () => {
    const q = (sql) => window.__TAURI_INTERNALS__.invoke("db_query", { sql, params: [] });
    return {
      nodes: await q("SELECT f.name AS name, n.seq, n.duration_min, n.pos_x, n.pos_y, s.name AS section FROM workflow_nodes n LEFT JOIN figures f ON f.id = n.figure_id LEFT JOIN workflow_sections s ON s.id = n.section_id ORDER BY n.seq IS NULL, n.seq"),
      conns: await q("SELECT c.rating, c.description, c.technical_notes, a.id AS s, b.id AS t FROM workflow_connections c JOIN workflow_nodes a ON a.id = c.source_node_id JOIN workflow_nodes b ON b.id = c.target_node_id ORDER BY c.rating, c.created_at"),
    };
  });
  return JSON.stringify({ nodes: wf.nodes, conns: wf.conns.map((c) => [c.rating, c.description, c.technical_notes]) });
};

const before = await snapshot();
await r.shutdown();
page = await r.launch();

await step("NEUSTART: Kurs mit Reihenfolge, Dauer, Bewertungen und Positionen ist unverändert", async () => {
  expect((await snapshot()) === before, "Datenbankstand nach Neustart verändert");
  await page.getByRole("link", { name: "Course Planner" }).click();
  await page.getByRole("link", { name: /Kurs Anfängerkurs öffnen/ }).click();
  await page.getByTestId("linear-planner").waitFor();
  await page.waitForTimeout(500);
  const names = await cardNames();
  expect(names.includes("Fireman Spin") && names.includes("Ballerina") && names.includes("Pole Walk") && !names.includes("Pirouette"), `Karten: ${names}`);
  const chips = await page.getByTestId("transition-chip").evaluateAll((els) => els.map((e) => e.getAttribute("data-rating")));
  expect(chips.length > 0, "Übergänge fehlen");
});

await step("NEUSTART: Visual Flow zeigt gespeicherte Positionen und Farben", async () => {
  await page.getByLabel("Visual Flow", { exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__node").length >= 5);
  const strokes = await page.$$eval(".react-flow__edge-path", (els) => els.map((e) => getComputedStyle(e).stroke));
  expect(strokes.includes("rgb(239, 68, 68)"), `Rot fehlt nach Neustart: ${strokes}`);
  const rows = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("db_query", { sql: "SELECT pos_x, pos_y FROM workflow_nodes n JOIN figures f ON f.id = n.figure_id WHERE f.name = 'Pole Walk'", params: [] }));
  expect(rows[0].pos_x === r.state.polePos.pos_x && rows[0].pos_y === r.state.polePos.pos_y, "Position von Pole Walk verändert");
  await page.screenshot({ path: path.join(TMP, "planner-flow-2.png") });
});

await r.shutdown();
console.log(r.state.failures === 0 ? "\nALLE PLANNER-E2E-SCHRITTE BESTANDEN" : `\n${r.state.failures} PLANNER-E2E-SCHRITT(E) FEHLGESCHLAGEN`);
process.exit(r.state.failures === 0 ? 0 : 1);
