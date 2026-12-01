// End-to-End-Test gegen die echte Tauri-App (WebView2 über CDP).
// Voraussetzung: `npx tauri build --debug --no-bundle`. Start: `node tests/e2e/e2e.mjs`
import { spawn, execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = path.resolve(import.meta.dirname, "../..");
const EXE = process.env.E2E_EXE ?? path.join(ROOT, "src-tauri/target/debug/pole-position.exe");
const APPDATA = path.join(process.env.APPDATA, "com.pole-position.app");
const DATA = path.join(APPDATA, "e2e-data");
const TMP = path.join(ROOT, ".e2e-tmp");
const PORT = 9333;
fs.mkdirSync(TMP, { recursive: true });

const ps = (file, ...args) =>
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "tests/e2e", file), ...args], { stdio: "pipe" });
// Der Dialog-Helfer muss asynchron laufen, damit der Klick, der den Dialog öffnet, gleichzeitig gesendet wird.
const pick = (file) =>
  new Promise((resolve, reject) =>
    execFile(
      "powershell",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "tests/e2e/pick-file.ps1"), "-Path", file],
      (err, _out, stderr) => (err ? reject(new Error(String(stderr || err.message))) : resolve()),
    ),
  );

let child = null;
let browser = null;
let page = null;
let failures = 0;
let shot = 0;

async function launch() {
  child = spawn(EXE, [], {
    env: { ...process.env, POLE_POSITION_DATA_DIR: DATA, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i++) {
    try {
      browser = await chromium.connectOverCDP(`http://localhost:${PORT}`);
      const p = browser.contexts()[0]?.pages()[0];
      if (p) {
        page = p;
        break;
      }
    } catch {
      /* App startet noch */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!page) throw new Error("App-Fenster nicht erreichbar");
  page.on("pageerror", (e) => console.log("   [pageerror]", e.message));
  page.setDefaultTimeout(20000);
  await page.waitForSelector("nav");
  // Gespeicherte Oberflächeneinstellungen (Ansicht/Sortierung) aus früheren Läufen zurücksetzen
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector("nav");
}

async function shutdown() {
  try {
    await browser?.close();
  } catch {
    /* ignorieren */
  }
  if (child) {
    const exited = new Promise((r) => child.once("exit", r));
    execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    await exited;
  }
  child = browser = page = null;
  await new Promise((r) => setTimeout(r, 800));
}

async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    console.log(`✓ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    failures++;
    console.log(`✗ ${name}\n   ${String(e.message).split("\n").slice(0, 4).join("\n   ")}`);
    try {
      await page?.screenshot({ path: path.join(TMP, `fail-${++shot}.png`) });
    } catch {
      /* ignorieren */
    }
  }
}

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const go = async (hash) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(250);
};
const save = () => page.getByRole("button", { name: "Speichern", exact: true }).click();
const imgLoaded = (sel) =>
  page.waitForFunction((s) => {
    const el = document.querySelector(s);
    return !!el && el.complete && el.naturalWidth > 0;
  }, sel);

async function createFigure({ name, level, category, tags = [], dos = [], description = "" }) {
  await go("#/figures/new");
  await page.locator("#fig-name").fill(name);
  if (description) await page.locator("#fig-desc").fill(description);
  await page.getByRole("radio", { name: new RegExp(`Level ${level}`) }).click();
  if (category) {
    await page.getByLabel("Hauptkategorie").click();
    await page.getByRole("option", { name: category, exact: true }).click();
  }
  for (const t of tags) {
    await page.getByLabel("Tags", { exact: true }).fill(t);
    await page.getByLabel("Tags", { exact: true }).press("Enter");
  }
  if (dos.length) {
    await page.getByRole("tab", { name: "Technik" }).click();
    for (let i = 0; i < dos.length; i++) {
      await page.getByRole("button", { name: "Do hinzufügen" }).click();
      await page.getByLabel(`Do ${i + 1}`).fill(dos[i]);
    }
  }
  await save();
  await page.getByRole("heading", { name, exact: true }).waitFor();
}

const cardNames = async () => page.locator("h3").allInnerTexts();

fs.rmSync(DATA, { recursive: true, force: true });
const IMG1 = path.join(TMP, "e2e-bild-1.png");
const IMG2 = path.join(TMP, "e2e-bild-2.png");
ps("make-image.ps1", "-Out", IMG1, "-Label", "Eins");
ps("make-image.ps1", "-Out", IMG2, "-Label", "Zwei", "-W", "3000", "-H", "2000");

await launch();

await step("Start: leere Bibliothek, Datenordner und Datenbank angelegt", async () => {
  await go("#/figures");
  await page.getByText("Deine Figurenbibliothek ist noch leer").waitFor();
  expect(fs.existsSync(path.join(DATA, "pole-position.db")), "DB-Datei fehlt");
  expect(fs.existsSync(path.join(DATA, "media")), "media-Ordner fehlt");
});

await step("Figur anlegen (Name, Level, Hauptkategorie, Tags, Do's)", async () => {
  await createFigure({ name: "Fireman Spin", level: 2, category: "Spins", tags: ["Basis", "Spin"], dos: ["Hüfte stabil halten"], description: "Klassischer Spin" });
  await page.getByText("Hüfte stabil halten").waitFor();
  await page.getByText("#Basis").waitFor();
  await page.getByText("Level 2 · Hellgrün").waitFor();
});

await step("Validierung: leerer Name wird abgelehnt", async () => {
  await go("#/figures/new");
  await save();
  await page.getByText("Bitte einen Namen eingeben").first().waitFor();
  await page.getByRole("button", { name: "Abbrechen" }).click();
});

await step("Kartenansicht zeigt die Figur mit Kategorie, Beschreibung und Level", async () => {
  await go("#/figures");
  const card = page.locator("a", { hasText: "Fireman Spin" }).first();
  await card.waitFor();
  const text = await card.innerText();
  expect(text.includes("Spins") && text.includes("Klassischer Spin") && text.includes("Level 2"), `Karteninhalt: ${text}`);
});

await step("Bild hochladen (nativer Dialog), Vorschau, Speichern", async () => {
  await page.getByRole("link", { name: /Fireman Spin/ }).click();
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByRole("tab", { name: "Medien" }).click();
  await Promise.all([page.getByRole("button", { name: "Bild hochladen" }).first().click(), pick(IMG1)]);
  await page.getByRole("button", { name: "Bild ersetzen" }).first().waitFor();
  await imgLoaded('img[alt="Illustration"]');
  await save();
  await page.getByRole("heading", { name: "Fireman Spin", exact: true }).waitFor();
  await imgLoaded('img[alt="Illustration Fireman Spin"]');
  const files = fs.readdirSync(path.join(DATA, "media")).flatMap((d) => fs.readdirSync(path.join(DATA, "media", d)));
  expect(files.length === 2 && files.some((f) => f.includes("_thumb")), `Medien-Dateien: ${files}`);
});

await step("Karte zeigt die hochgeladene Illustration", async () => {
  await go("#/figures");
  await imgLoaded('img[alt="Illustration Fireman Spin"]');
});

await step("Bild ersetzen (großes Bild wird verkleinert), altes Bild wird gelöscht", async () => {
  await page.getByRole("link", { name: /Fireman Spin/ }).first().click();
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByRole("tab", { name: "Medien" }).click();
  const before = await page.getAttribute('img[alt="Illustration"]', "src");
  await Promise.all([page.getByRole("button", { name: "Bild ersetzen" }).first().click(), pick(IMG2)]);
  await page.waitForFunction(
    (b) => {
      const i = document.querySelector('img[alt="Illustration"]');
      return !!i && i.src !== b && i.complete && i.naturalWidth > 0;
    },
    before,
    { timeout: 120000 },
  );
  await save();
  await page.getByRole("heading", { name: "Fireman Spin", exact: true }).waitFor();
  const dims = await page.evaluate(() => {
    const i = document.querySelector('img[alt="Illustration Fireman Spin"]');
    return [i.naturalWidth, i.naturalHeight];
  });
  expect(dims[0] === 1600 && dims[1] === 1067, `Abmessungen: ${dims}`);
  const files = fs.readdirSync(path.join(DATA, "media")).flatMap((d) => fs.readdirSync(path.join(DATA, "media", d)));
  expect(files.length === 2, `Dateien nach Ersetzen: ${files}`);
});

await step("Bild entfernen löscht die Datei und zeigt den Platzhalter", async () => {
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByRole("tab", { name: "Medien" }).click();
  await page.getByRole("button", { name: "Entfernen" }).first().click();
  await save();
  await page.getByRole("heading", { name: "Fireman Spin", exact: true }).waitFor();
  await page.getByRole("img", { name: "Platzhalter-Illustration" }).waitFor();
  const dirs = fs.readdirSync(path.join(DATA, "media"));
  expect(dirs.length === 0, `Medienordner nicht leer: ${dirs}`);
});

await step("Bearbeiten: Name, Level, Kategorien ändern", async () => {
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.locator("#fig-name").fill("Fireman Spin Variante");
  await page.getByRole("radio", { name: /Level 4/ }).click();
  await page.getByRole("button", { name: "Static", exact: true }).click();
  await save();
  await page.getByRole("heading", { name: "Fireman Spin Variante", exact: true }).waitFor();
  await page.getByText("Level 4 · Orange").waitFor();
  const chips = await page.locator("main").innerText();
  expect(chips.includes("Static") && chips.includes("Spins"), "Kategorien fehlen");
});

await step("Abbrechen mit Änderungen fragt nach (Bestätigungsdialog)", async () => {
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.locator("#fig-name").fill("Nicht speichern");
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await page.getByRole("alertdialog").getByText("Änderungen verwerfen?").waitFor();
  await page.getByRole("button", { name: "Weiter bearbeiten" }).click();
  await page.waitForTimeout(300);
  expect((await page.locator("#fig-name").inputValue()) === "Nicht speichern", "Eingabe verloren");
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await page.getByRole("button", { name: "Verwerfen" }).click();
  await page.getByRole("heading", { name: "Fireman Spin Variante", exact: true }).waitFor();
});

await step("Weitere Figuren anlegen (Speichern & weitere Figur)", async () => {
  await go("#/figures/new");
  await page.locator("#fig-name").fill("Ballerina");
  await page.getByRole("radio", { name: /Level 3/ }).click();
  await page.getByRole("button", { name: "Speichern & weitere Figur" }).click();
  await page.getByText("„Ballerina“ gespeichert").waitFor();
  expect((await page.locator("#fig-name").inputValue()) === "", "Formular nicht zurückgesetzt");
  await page.locator("#fig-name").fill("Inside Leg Hang");
  await page.getByRole("radio", { name: /Level 5/ }).click();
  await save();
  await page.getByRole("heading", { name: "Inside Leg Hang", exact: true }).waitFor();
});

await step("Beziehungen: Folgefigur mit Begründung; sichtbar bei beiden Figuren", async () => {
  await go("#/figures");
  await page.getByRole("link", { name: /Fireman Spin Variante/ }).first().click();
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByRole("tab", { name: "Beziehungen" }).click();
  await page.getByRole("button", { name: "Folgefigur hinzufügen", exact: true }).click();
  await page.getByRole("option", { name: /Ballerina/ }).click();
  await page.getByLabel("Beschreibung für Ballerina").fill("Fließender Übergang");
  await page.getByLabel("Begründung für Ballerina").fill("Gleiche Drehrichtung");
  await page.getByRole("button", { name: "Alternative hinzufügen" }).click();
  await page.getByRole("option", { name: /Inside Leg Hang/ }).click();
  await save();
  await page.getByRole("heading", { name: "Fireman Spin Variante", exact: true }).waitFor();
  const detail = await page.locator("main").innerText();
  expect(detail.includes("Fließender Übergang") && detail.includes("Begründung: Gleiche Drehrichtung"), "Beziehung nicht sichtbar");
  await page.getByRole("link", { name: "Ballerina" }).first().click();
  await page.getByRole("heading", { name: "Ballerina", exact: true }).waitFor();
  const other = await page.locator("main").innerText();
  expect(other.includes("Empfohlene Vorgänger") && other.includes("Fireman Spin Variante"), "Gegenseite fehlt");
});

await step("Voraussetzungen: Figur, Griffart, Fähigkeit", async () => {
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByRole("tab", { name: "Voraussetzungen" }).click();
  await page.getByRole("button", { name: "Figur als Voraussetzung hinzufügen" }).click();
  await page.getByRole("option", { name: /Fireman Spin Variante/ }).click();
  await page.getByRole("button", { name: "Griffart hinzufügen" }).click();
  await page.getByLabel("z. B. Cup Grip 1").fill("Cup Grip");
  await page.getByRole("button", { name: "Fähigkeit hinzufügen" }).click();
  await page.getByLabel("z. B. Bauchmuskelkraft 1").fill("Core-Kraft");
  await save();
  await page.getByRole("heading", { name: "Ballerina", exact: true }).waitFor();
  const t = await page.locator("main").innerText();
  expect(t.includes("Cup Grip") && t.includes("Core-Kraft") && t.includes("Fireman Spin Variante"), "Voraussetzungen fehlen");
});

await step("Favorit markieren und nach Favoriten filtern", async () => {
  await go("#/figures");
  await page.getByRole("button", { name: "Ballerina als Favorit markieren" }).click();
  await page.getByRole("button", { name: "Ballerina aus Favoriten entfernen" }).waitFor();
  await page.getByRole("button", { name: "Nur Favoriten" }).click();
  await page.waitForTimeout(400);
  const names = await cardNames();
  expect(names.length === 1 && names[0] === "Ballerina", `Favoriten: ${names}`);
  await page.getByRole("button", { name: "Nur Favoriten" }).click();
});

await step("Volltextsuche (Präfix, Tag) und Filter zurücksetzen", async () => {
  await go("#/figures");
  await page.getByLabel("Figuren durchsuchen").fill("ball");
  await page.waitForTimeout(600);
  expect((await cardNames()).join() === "Ballerina", `Suche ball: ${await cardNames()}`);
  await page.getByLabel("Figuren durchsuchen").fill("basis");
  await page.waitForTimeout(600);
  expect((await cardNames()).join() === "Fireman Spin Variante", "Suche nach Tag");
  await page.getByRole("button", { name: "Filter zurücksetzen" }).click();
  await page.waitForTimeout(400);
  expect((await cardNames()).length === 3, "Nach Reset nicht 3 Karten");
});

await step("Filter nach Level und Kategorie", async () => {
  await page.getByRole("button", { name: /^Level/ }).click();
  await page.getByRole("checkbox").first().waitFor();
  await page.getByText("Level 5 · Rot").click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  expect((await cardNames()).join() === "Inside Leg Hang", `Level 5: ${await cardNames()}`);
  await page.getByRole("button", { name: "Filter zurücksetzen" }).click();
  await page.getByRole("button", { name: /^Kategorie/ }).click();
  await page.getByText("Spins", { exact: true }).last().click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  expect((await cardNames()).join() === "Fireman Spin Variante", `Kategorie Spins: ${await cardNames()}`);
  await page.getByRole("button", { name: "Filter zurücksetzen" }).click();
});

await step("Sortierung nach Name und Schwierigkeitsgrad", async () => {
  await page.waitForTimeout(400);
  expect((await cardNames()).join() === "Ballerina,Fireman Spin Variante,Inside Leg Hang", `Name: ${await cardNames()}`);
  await page.getByLabel("Sortierung").click();
  await page.getByRole("option", { name: "Schwierigkeitsgrad" }).click();
  await page.waitForTimeout(400);
  expect((await cardNames()).join() === "Ballerina,Fireman Spin Variante,Inside Leg Hang".split(",").sort((a, b) => ({ Ballerina: 3, "Fireman Spin Variante": 4, "Inside Leg Hang": 5 })[a] - ({ Ballerina: 3, "Fireman Spin Variante": 4, "Inside Leg Hang": 5 })[b]).join(), `Level: ${await cardNames()}`);
  await page.getByRole("button", { name: /Aufsteigend sortiert/ }).click();
  await page.waitForTimeout(400);
  expect((await cardNames())[0] === "Inside Leg Hang", "Absteigend");
  await page.getByLabel("Sortierung").click();
  await page.getByRole("option", { name: "Name" }).click();
});

await step("Listenansicht", async () => {
  await page.getByRole("button", { name: "Listenansicht" }).click();
  await page.locator("table").waitFor();
  expect((await page.locator("tbody tr").count()) === 3, "Zeilenzahl");
  await page.getByRole("button", { name: "Kartenansicht" }).click();
});

await step("Duplizieren legt eine Kopie ohne Favorit und Beziehungen an", async () => {
  await go("#/figures");
  await page.getByRole("link", { name: /^Ballerina/ }).first().click();
  await page.getByRole("button", { name: "Duplizieren" }).click();
  await page.locator("#fig-name").waitFor();
  expect((await page.locator("#fig-name").inputValue()) === "Ballerina (Kopie)", "Kopiename");
  await save();
  await page.getByRole("heading", { name: "Ballerina (Kopie)", exact: true }).waitFor();
  const t = await page.locator("main").innerText();
  expect(t.includes("Noch keine Beziehungen hinterlegt"), "Kopie hat Beziehungen übernommen");
  await page.getByRole("button", { name: "Ballerina (Kopie) als Favorit markieren" }).waitFor();
  expect(t.includes("Fireman Spin Variante"), "Voraussetzungen sollten mit kopiert werden");
});

await step("Löschen mit Bestätigung (Auswirkungen werden genannt)", async () => {
  await page.getByRole("button", { name: "Löschen", exact: true }).click();
  await page.getByRole("alertdialog").getByText("Ballerina (Kopie)").first().waitFor();
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await page.getByRole("heading", { name: "Ballerina (Kopie)", exact: true }).waitFor();
  await page.getByRole("button", { name: "Löschen", exact: true }).click();
  await page.getByRole("button", { name: "Endgültig löschen" }).click();
  await page.waitForURL(/#\/figures$/);
  await page.waitForTimeout(500);
  expect(!(await cardNames()).includes("Ballerina (Kopie)"), "Kopie noch da");
  expect((await cardNames()).length === 3, "Anzahl");
});

await step("Kategorien: anlegen, bearbeiten, Duplikat abgelehnt, löschen", async () => {
  await page.getByRole("link", { name: "Categories" }).click();
  await page.getByText("Flow", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: "Neue Kategorie" }).click();
  await page.locator("#cat-name").fill("Show Choreo");
  await page.getByRole("button", { name: "Icon heart" }).click();
  await page.getByRole("button", { name: "Farbe #ec4899" }).click();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.getByRole("heading", { name: "Show Choreo" }).waitFor();
  await page.getByRole("button", { name: "Neue Kategorie" }).click();
  await page.locator("#cat-name").fill("show choreo");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.getByText("existiert bereits").waitFor();
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await page.getByRole("button", { name: "Show Choreo bearbeiten" }).click();
  await page.locator("#cat-name").fill("Showtime");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.getByRole("heading", { name: "Showtime" }).waitFor();
  // Figur dieser Kategorie zuordnen
  await go("#/figures");
  await page.getByRole("link", { name: /Inside Leg Hang/ }).first().click();
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByRole("button", { name: "Showtime", exact: true }).click();
  await save();
  await page.getByRole("heading", { name: "Inside Leg Hang", exact: true }).waitFor();
  await page.getByText("Showtime").first().waitFor();
  await page.getByRole("link", { name: "Categories" }).click();
  await page.getByRole("button", { name: "Showtime löschen" }).click();
  await page.getByRole("alertdialog").getByText("1 Figur(en) verlieren diese Kategorie").waitFor();
  await page.getByRole("button", { name: "Kategorie löschen" }).click();
  await page.getByRole("heading", { name: "Showtime" }).waitFor({ state: "detached" });
});

await step("Einstellungen zeigen den Datenordner", async () => {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByText(DATA, { exact: false }).first().waitFor();
});

await step("Eigene Standard-Illustration wählen (nativer Dialog) und zurücksetzen", async () => {
  await Promise.all([page.getByRole("button", { name: "Eigenes Bild wählen" }).click(), pick(IMG1)]);
  await page.getByRole("button", { name: "Auf Platzhalter zurücksetzen" }).waitFor();
  await page.getByRole("link", { name: "My Figures" }).click();
  await imgLoaded('img[alt="Illustration Ballerina"]');
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Auf Platzhalter zurücksetzen" }).click();
  await page.getByRole("button", { name: "Zurücksetzen", exact: true }).click();
  await page.getByRole("button", { name: "Eigenes Bild wählen" }).waitFor();
  expect(!fs.existsSync(path.join(DATA, "media", "defaults")), "Standardbild nicht gelöscht");
});

await step("Medien aufräumen: verwaiste Datei wird gefunden und nach Bestätigung gelöscht", async () => {
  await page.getByRole("button", { name: "Medien prüfen und aufräumen" }).click();
  await page.getByText("nichts zu bereinigen").waitFor();
  const stray = path.join(DATA, "media", "figure-verwaist");
  fs.mkdirSync(stray, { recursive: true });
  fs.writeFileSync(path.join(stray, "alt.png"), "x");
  await page.getByRole("button", { name: "Medien prüfen und aufräumen" }).click();
  await page.getByRole("alertdialog").getByText("1 Datei(en)").waitFor();
  await page.getByRole("button", { name: "Dateien löschen" }).click();
  await page.getByText("1 Datei(en) entfernt").waitFor();
  expect(!fs.existsSync(stray), "Verwaiste Datei noch vorhanden");
});

await step("Starter-Figuren importieren (200, Entwurf)", async () => {
  await page.getByRole("button", { name: "Starter-Figuren importieren" }).click();
  await page.getByText(/200 Figuren importiert/).waitFor();
  await page.getByRole("link", { name: "My Figures" }).click();
  await page.getByText("203 Figuren").waitFor();
});

// Bild für den Neustart-Test
await step("Vor Neustart: Figur mit Bild speichern", async () => {
  await go("#/figures");
  await page.getByLabel("Figuren durchsuchen").fill("Inside Leg");
  await page.getByRole("link", { name: /Inside Leg Hang/ }).first().click();
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByRole("tab", { name: "Medien" }).click();
  await Promise.all([page.getByRole("button", { name: "Bild hochladen" }).first().click(), pick(IMG1)]);
  await page.getByRole("button", { name: "Bild ersetzen" }).first().waitFor();
  await save();
  await page.getByRole("heading", { name: "Inside Leg Hang", exact: true }).waitFor();
  await imgLoaded('img[alt="Illustration Inside Leg Hang"]');
});

await shutdown();
await launch();

await step("NEUSTART: Figuren, Beziehungen, Favorit, Kategorien und Bild sind wieder da", async () => {
  await go("#/figures");
  await page.getByText("203 Figuren").waitFor();
  await page.getByLabel("Figuren durchsuchen").fill("Inside Leg");
  await imgLoaded('img[alt="Illustration Inside Leg Hang"]');
  await page.getByLabel("Figuren durchsuchen").fill("");
  await page.getByRole("button", { name: "Ballerina aus Favoriten entfernen" }).waitFor();
  await page.getByRole("link", { name: /Fireman Spin Variante/ }).first().click();
  await page.getByRole("heading", { name: "Fireman Spin Variante", exact: true }).waitFor();
  const t = await page.locator("main").innerText();
  expect(t.includes("Hüfte stabil halten") && t.includes("Begründung: Gleiche Drehrichtung") && t.includes("Static") && t.includes("Level 4"), "Detaildaten");
  await page.getByRole("link", { name: "Categories" }).click();
  await page.getByText("Flow", { exact: true }).first().waitFor();
  const cats = await page.locator("main").innerText();
  expect(cats.includes("Combos") && !cats.includes("Showtime"), "Kategorien");
});

await step("NEUSTART: Suche funktioniert (Volltextindex persistent)", async () => {
  await go("#/figures");
  await page.getByLabel("Figuren durchsuchen").fill("aysha");
  await page.waitForTimeout(600);
  expect((await cardNames()).join() === "Ayesha", `Alias-Suche: ${await cardNames()}`);
});

await step("Scrollposition: Detailseite beginnt oben, Bibliothek behält ihre Position", async () => {
  await go("#/figures");
  await page.getByLabel("Figuren durchsuchen").fill("");
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector("main").scrollTo(0, 700));
  await page.waitForTimeout(300);
  await page.locator("h3").nth(8).click();
  await page.waitForSelector("h1");
  await page.waitForTimeout(300);
  expect((await page.evaluate(() => document.querySelector("main").scrollTop)) === 0, "Detailseite nicht oben");
  await page.goBack();
  await page.waitForTimeout(500);
  const top = await page.evaluate(() => document.querySelector("main").scrollTop);
  expect(Math.abs(top - 700) < 5, `Bibliothek-Position verloren: ${top}`);
});

await step("Screenshots der Hauptansichten", async () => {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
  await go("#/figures");
  await page.getByLabel("Figuren durchsuchen").fill("");
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector("main").scrollTo(0, 0));
  await page.screenshot({ path: path.join(TMP, "shot-1-sammlung.png") });
  await page.getByRole("button", { name: "Listenansicht" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(TMP, "shot-2-liste.png") });
  await page.getByRole("button", { name: "Kartenansicht" }).click();
  await page.getByRole("link", { name: /Fireman Spin Variante/ }).first().click();
  await page.getByRole("heading", { name: "Fireman Spin Variante", exact: true }).waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(TMP, "shot-3-detail.png"), fullPage: false });
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.locator("#fig-name").waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(TMP, "shot-4-editor.png") });
  await page.getByRole("tab", { name: "Beziehungen" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(TMP, "shot-5-beziehungen.png") });
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await page.getByRole("link", { name: "Categories" }).click();
  await page.getByText("Flow", { exact: true }).first().waitFor();
  await page.screenshot({ path: path.join(TMP, "shot-6-kategorien.png") });
  await page.getByRole("link", { name: "Settings" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(TMP, "shot-7-settings.png") });
});

await shutdown();
console.log(failures === 0 ? "\nALLE E2E-SCHRITTE BESTANDEN" : `\n${failures} E2E-SCHRITT(E) FEHLGESCHLAGEN`);
process.exit(failures === 0 ? 0 : 1);
