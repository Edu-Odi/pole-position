// End-to-End-Test: Dashboard, Backup/Wiederherstellung, Export/Import, PDF-Druckansicht (echte App, native Dialoge).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRunner, expect, ROOT, TMP } from "./lib.mjs";

const r = createRunner({ dataDirName: "e2e-transfer", port: 9337 });
const { step, pickFile } = r;
let page;

const go = async (hash) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(300);
};
const q = (sql, params = []) => page.evaluate(({ sql, params }) => window.__TAURI_INTERNALS__.invoke("db_query", { sql, params }), { sql, params });
const count = async (table) => (await q(`SELECT COUNT(*) AS n FROM ${table}`))[0].n;
const toast = (text) => page.locator("[data-sonner-toast]", { hasText: text }).first();
const files = (...parts) => fs.readdirSync(path.join(r.DATA, ...parts));

const IMG = path.join(TMP, "transfer-bild.png");
execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "tests/e2e/make-image.ps1"), "-Out", IMG, "-Label", "Bild", "-W", "600", "-H", "800"]);
const BACKUP = path.join(TMP, "backup-1.zip");
const TAMPERED = path.join(TMP, "backup-kaputt.zip");
const EXPORT_ZIP = path.join(TMP, "export-figuren.zip");
const EXPORT_COURSE = path.join(TMP, "export-kurs.json");
const NOT_EXPORT = path.join(TMP, "keine-exportdatei.json");
for (const f of [BACKUP, TAMPERED, EXPORT_ZIP, EXPORT_COURSE, NOT_EXPORT, path.join(TMP, "backup-2.zip")]) fs.rmSync(f, { force: true });
fs.writeFileSync(NOT_EXPORT, JSON.stringify({ hello: "world" }));

r.fresh();
page = await r.launch();

await step("Dashboard (leer): Kennzahlen 0, Kategorien 10, keine Backup-Warnung", async () => {
  await page.getByRole("heading", { name: "Dashboard" }).waitFor();
  expect((await page.getByTestId("stat-Figuren").innerText()) === "0", "Figuren");
  expect((await page.getByTestId("stat-Kurse").innerText()) === "0", "Kurse");
  await page.waitForFunction(() => document.querySelector('[data-testid="stat-Kategorien"]')?.textContent === "10");
  expect((await page.getByTestId("backup-hint").count()) === 0, "Hinweis ohne Daten");
  await page.getByText("Noch kein Kurs geplant.").waitFor();
});

await step("Vorbereitung: Starter-Figuren, Bild, Favorit, Kurs mit Ablauf und Beziehung", async () => {
  await go("#/settings");
  await page.getByRole("button", { name: "Starter-Figuren importieren" }).click();
  await page.getByText(/200 Figuren importiert/).waitFor();
  await go("#/figures");
  await page.getByLabel("Figuren durchsuchen").fill("Ballerina");
  await page.getByRole("link", { name: /Ballerina/ }).first().click();
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByRole("tab", { name: "Medien" }).click();
  await Promise.all([page.getByRole("button", { name: "Bild hochladen" }).first().click(), pickFile(IMG)]);
  await page.getByRole("button", { name: "Bild ersetzen" }).first().waitFor();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.getByRole("heading", { name: "Ballerina", exact: true }).waitFor();
  await page.getByRole("button", { name: "Ballerina als Favorit markieren" }).click();
  await page.getByRole("button", { name: "Ballerina aus Favoriten entfernen" }).waitFor();

  await go("#/planner");
  await page.getByRole("button", { name: "Ersten Kurs anlegen" }).click();
  await page.locator("#wf-name").fill("Backup-Kurs");
  await page.locator("#wf-minutes").fill("45");
  await page.getByRole("button", { name: "Kurs anlegen" }).click();
  await page.getByTestId("workflow-title").waitFor();
  for (const n of ["Fireman Spin", "Ballerina", "Body Wave"]) {
    await page.getByRole("complementary", { name: "Figurenbibliothek" }).getByLabel("Figuren in der Bibliothek suchen").fill(n);
    await page.getByRole("button", { name: `${n} zum Kurs hinzufügen`, exact: true }).click();
    await page.waitForTimeout(300);
  }
  await page.getByLabel("Name des neuen Abschnitts").fill("Technik");
  await page.getByRole("button", { name: "Abschnitt", exact: true }).click();
  await page.getByRole("heading", { name: "Technik", exact: true }).waitFor();
  await page.getByTestId("transition-chip").first().click();
  await page.getByRole("radio", { name: "Empfohlen", exact: true }).click();
  await page.locator("#conn-desc").fill("Fließend");
  await page.getByRole("button", { name: "Verbindung anlegen" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="transition-chip"]')?.getAttribute("data-rating") === "recommended");
  expect((await count("workflow_nodes")) === 3 && (await count("workflow_connections")) === 1, "Kurs-Daten");
});

await step("Dashboard: Zahlen, Schwierigkeitsverteilung, letzte Kurse/Figuren, Favoriten, Backup-Hinweis", async () => {
  await go("#/dashboard");
  await page.waitForFunction(() => document.querySelector('[data-testid="stat-Figuren"]')?.textContent === "200");
  expect((await page.getByTestId("stat-Kurse").innerText()) === "1", "Kurse");
  expect((await page.getByTestId("level-1").innerText()).includes("44"), `Level 1: ${await page.getByTestId("level-1").innerText()}`);
  expect((await page.getByTestId("level-5").innerText()).includes("35"), "Level 5");
  await page.getByRole("link", { name: /Backup-Kurs/ }).first().waitFor();
  const main = await page.locator("main").innerText();
  expect(main.toLowerCase().includes("favoriten") && main.includes("Ballerina"), "Favorit fehlt");
  expect(main.toLowerCase().includes("zuletzt bearbeitete figuren") && main.includes("Ballerina"), "Letzte Figuren");
  await page.getByTestId("backup-hint").waitFor();
  await page.screenshot({ path: path.join(TMP, "transfer-dashboard.png") });
  await page.getByRole("link", { name: "Neue Figur" }).click();
  await page.locator("#fig-name").waitFor();
});

await step("Backup erstellen (nativer Speichern-Dialog): ZIP mit Manifest, Datenbank und Bildern", async () => {
  await go("#/settings");
  await Promise.all([page.getByRole("button", { name: "Backup erstellen" }).click(), pickFile(BACKUP, "Backup speichern")]);
  await page.getByText(/Backup erstellt: 200 Figuren, 1 Kurs, 2 Bilddateien/).first().waitFor();
  const bytes = fs.readFileSync(BACKUP);
  expect(bytes.subarray(0, 2).toString() === "PK" && bytes.includes("manifest.json") && bytes.includes("pole-position.db") && bytes.includes("media/figure-"), "ZIP-Inhalt");
  expect(fs.existsSync(`${BACKUP}.part`) === false, "Temporäre Datei übrig");
  await page.getByTestId("last-backup").getByText(/200 Figuren, 1 Kurs/).waitFor();
  await go("#/dashboard");
  await page.waitForFunction(() => document.querySelector('[data-testid="stat-Figuren"]')?.textContent === "200");
  expect((await page.getByTestId("backup-hint").count()) === 0, "Hinweis sollte verschwinden");
});

await step("Beschädigtes Backup wird abgelehnt, aktueller Stand bleibt unverändert", async () => {
  const bytes = Buffer.from(fs.readFileSync(BACKUP));
  const at = bytes.indexOf("media/figure-");
  // eine Byte-Stelle mitten in den Bilddaten verändern
  const dataStart = at + 100;
  bytes[dataStart + 40] ^= 0xff;
  fs.writeFileSync(TAMPERED, bytes);
  await go("#/settings");
  await Promise.all([page.getByRole("button", { name: "Backup wiederherstellen …" }).click(), pickFile(TAMPERED, "Backup auswählen")]);
  await toast("Das Backup kann nicht verwendet werden").waitFor();
  expect((await toast("Das Backup kann nicht verwendet werden").innerText()).includes("beschädigt"), "Meldung nennt die Beschädigung");
  expect((await page.getByRole("alertdialog").count()) === 0, "Es darf kein Bestätigungsdialog erscheinen");
  expect((await count("figures")) === 200, "Stand verändert");
});

await step("Änderungen nach dem Backup vornehmen (Figur löschen, Kurs umbenennen, Bild entfernen)", async () => {
  await q("DELETE FROM workflow_connections");
  await q("DELETE FROM workflow_nodes");
  await q("UPDATE workflows SET name = 'Geändert'");
  await q("DELETE FROM figure_media");
  await q("DELETE FROM favorites");
  await q("DELETE FROM figures WHERE name = 'Basic Climb'");
  expect((await count("figures")) === 199, "Figur gelöscht");
  // Die Änderungen gingen am App-Cache vorbei: neu laden, damit die Oberfläche den echten Stand zeigt
  await page.reload();
  await page.waitForSelector("nav");
});

await step("Backup wiederherstellen: Prüfung, Bestätigung, Sicherheits-Backup, Daten und Bilder sind zurück", async () => {
  await go("#/settings");
  await Promise.all([page.getByRole("button", { name: "Backup wiederherstellen …" }).click(), pickFile(BACKUP, "Backup auswählen")]);
  const dlg = page.getByRole("alertdialog");
  await dlg.getByText("Backup wiederherstellen?").waitFor();
  const text = await dlg.innerText();
  expect(text.includes("Enthält 200 Figuren, 1 Kurs und 2 Bilddateien") && text.includes("Aktuell vorhanden: 199 Figuren"), `Dialog: ${text}`);
  expect(text.includes("Sicherheits-Backup"), "Hinweis auf Sicherheits-Backup");
  await dlg.getByRole("button", { name: "Jetzt wiederherstellen" }).click();
  await page.waitForTimeout(2500);
  await page.waitForSelector("nav");
  expect((await count("figures")) === 200, "Figuren nach Restore");
  expect((await q("SELECT name FROM workflows"))[0].name === "Backup-Kurs", "Kursname");
  expect((await count("workflow_nodes")) === 3 && (await count("workflow_connections")) === 1, "Kurs-Inhalt");
  expect((await count("favorites")) === 1 && (await count("figure_media")) === 1, "Favorit/Bild");
  expect(files("backups").some((f) => f.startsWith("pre-restore-") && f.endsWith(".zip")), `Sicherheits-Backup fehlt: ${files("backups")}`);
  expect(!fs.existsSync(path.join(r.DATA, "tmp")) || files("tmp").length === 0, `tmp nicht aufgeräumt: ${fs.existsSync(path.join(r.DATA, "tmp")) && files("tmp")}`);
  await go("#/figures");
  await page.getByLabel("Figuren durchsuchen").fill("Ballerina");
  await page.waitForFunction(() => {
    const i = document.querySelector('img[alt="Illustration Ballerina"]');
    return !!i && i.complete && i.naturalWidth > 0;
  });
});

await step("Nach der Wiederherstellung funktioniert die App normal (Schreiben, Neustart-Zustand)", async () => {
  await go("#/figures/new");
  await page.locator("#fig-name").fill("Nach Restore");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.getByRole("heading", { name: "Nach Restore", exact: true }).waitFor();
  expect((await count("figures")) === 201, "Schreiben nach Restore");
  await q("DELETE FROM figures WHERE name = 'Nach Restore'");
});

await step("Figuren exportieren (ZIP mit Bildern) und wieder importieren: vorhandene werden übersprungen", async () => {
  await go("#/settings");
  await Promise.all([page.getByRole("button", { name: "Alle Figuren exportieren" }).click(), pickFile(EXPORT_ZIP, "Figuren exportieren")]);
  await page.getByText(/200 Figuren exportiert \(mit 1 Bild\)/).first().waitFor();
  const bytes = fs.readFileSync(EXPORT_ZIP);
  expect(bytes.subarray(0, 2).toString() === "PK" && bytes.includes("pole-position-export.json"), "Export-ZIP");

  await q("DELETE FROM figures WHERE name = 'Allegra'");
  expect((await count("figures")) === 199, "Allegra gelöscht");
  await Promise.all([page.getByRole("button", { name: "Datei importieren …" }).click(), pickFile(EXPORT_ZIP, "Exportdatei auswählen")]);
  const dlg = page.getByRole("dialog");
  await dlg.getByText("Import prüfen").waitFor();
  const text = await dlg.innerText();
  expect(text.includes("200 Figuren (1 neu, 199 bereits vorhanden)") && text.includes("mit Bildern"), `Vorschau: ${text}`);
  await dlg.getByRole("button", { name: "Importieren" }).click();
  const report = page.getByTestId("import-report");
  await report.getByText("Import abgeschlossen").waitFor();
  expect((await report.innerText()).includes("Figuren: 1 neu, 199 übersprungen"), `Bericht: ${await report.innerText()}`);
  await report.getByRole("button", { name: "Schließen" }).click();
  expect((await count("figures")) === 200, "Allegra wieder da");
  expect(!fs.existsSync(path.join(r.DATA, "tmp")) || files("tmp").length === 0, "tmp nach Import");
});

await step("Import: Kopie anlegen und ungültige Datei ablehnen", async () => {
  const idsBefore = (await q("SELECT id FROM figures")).map((f) => f.id);
  await Promise.all([page.getByRole("button", { name: "Datei importieren …" }).click(), pickFile(NOT_EXPORT, "Exportdatei auswählen")]);
  await toast("keine pole-position-Exportdatei").waitFor();
  expect((await count("figures")) === 200, "Ungültige Datei verändert Daten");

  await Promise.all([page.getByRole("button", { name: "Datei importieren …" }).click(), pickFile(EXPORT_ZIP, "Exportdatei auswählen")]);
  const dlg = page.getByRole("dialog");
  await dlg.getByText("Import prüfen").waitFor();
  await dlg.getByLabel("Umgang mit vorhandenen Einträgen").click();
  await page.getByRole("option", { name: "Als zusätzliche Kopie anlegen" }).click();
  await dlg.getByRole("button", { name: "Importieren" }).click();
  await page.getByTestId("import-report").getByText("Figuren: 0 neu, 200 als Kopie, 0 übersprungen").waitFor();
  await page.getByTestId("import-report").getByRole("button", { name: "Schließen" }).click();
  expect((await count("figures")) === 400, "Kopien");
  expect((await count("figure_media")) === 2, "Bilder der Kopien");
  // Aufräumen: nur die neu angelegten Kopien wieder entfernen
  await q(`DELETE FROM figures WHERE id NOT IN (${idsBefore.map(() => "?").join(",")})`, idsBefore);
  expect((await count("figures")) === 200, "Kopien entfernt");
});

await step("Kurs exportieren, löschen, wieder importieren", async () => {
  await go("#/planner");
  await page.getByRole("link", { name: /Kurs Backup-Kurs öffnen/ }).click();
  await page.getByTestId("workflow-title").waitFor();
  await page.getByRole("button", { name: "Exportieren" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByText("Kurs exportieren").first().waitFor();
  await dlg.getByLabel("Bilder mitnehmen").click(); // ohne Bilder: JSON
  await Promise.all([dlg.getByRole("button", { name: "Exportieren" }).click(), pickFile(EXPORT_COURSE, "Kurs exportieren")]);
  await page.getByText(/Kurs „Backup-Kurs“ exportiert \(mit 3 Figuren\)/).first().waitFor();
  const parsed = JSON.parse(fs.readFileSync(EXPORT_COURSE, "utf8"));
  expect(parsed.format === "pole-position-export" && parsed.workflows.length === 1 && parsed.figures.length === 3, `Export: ${parsed.figures?.length}`);
  expect(parsed.workflows[0].connections[0].rating === "recommended", "Bewertung im Export");

  await q("DELETE FROM workflows");
  expect((await count("workflow_nodes")) === 0, "Kurs gelöscht");
  await go("#/settings");
  await Promise.all([page.getByRole("button", { name: "Datei importieren …" }).click(), pickFile(EXPORT_COURSE, "Exportdatei auswählen")]);
  const d2 = page.getByRole("dialog");
  await d2.getByText("1 Kurs (1 neu, 0 bereits vorhanden)").waitFor();
  await d2.getByRole("button", { name: "Importieren" }).click();
  await page.getByTestId("import-report").getByText("Kurse: 1 neu, 0 übersprungen").waitFor();
  await page.getByTestId("import-report").getByRole("button", { name: "Schließen" }).click();
  const wf = await q("SELECT name, estimated_duration_min FROM workflows");
  expect(wf.length === 1 && wf[0].name === "Backup-Kurs" && wf[0].estimated_duration_min === 45, `Kurs: ${JSON.stringify(wf)}`);
  expect((await count("workflow_nodes")) === 3 && (await count("workflow_connections")) === 1, "Kursinhalt nach Import");
  expect((await q("SELECT rating, description FROM workflow_connections"))[0].description === "Fließend", "Bewertung nach Import");
});

await step("PDF-Druckansicht: Inhalt, Druck-Button, PDF-Erzeugung", async () => {
  await go("#/planner");
  await page.getByRole("link", { name: /Kurs Backup-Kurs öffnen/ }).click();
  await page.getByRole("link", { name: "Drucken / PDF" }).click();
  const sheet = page.getByTestId("print-sheet");
  await sheet.waitFor();
  await page.getByTestId("print-card").first().waitFor();
  const text = (await sheet.innerText()).toLowerCase();
  const has = (...parts) => parts.every((p) => text.includes(p.toLowerCase()));
  expect(has("Backup-Kurs", "Gesamtdauer", "Fireman Spin", "Ballerina", "Empfohlen", "Planungshilfe", "Technik"), `Druckansicht: ${text.slice(0, 300)}`);
  expect(has("Do's", "Don'ts", "Sicherheit", "Voraussetzungen", "ungeprüft"), "Do's, Don'ts, Sicherheit fehlen");
  expect((await page.locator('[data-testid="print-card"]').count()) === 3, "3 Karten");
  expect((await page.locator("aside, nav").count()) === 0, "Navigation gehört nicht in die Druckansicht");
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="print-card"] img')].every((i) => i.complete && i.naturalWidth > 0) || document.querySelectorAll('[data-testid="print-card"] img').length === 0);
  await page.screenshot({ path: path.join(TMP, "transfer-print.png"), fullPage: true });

  await page.getByRole("button", { name: "Teilnehmer (kompakt)" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="print-sheet"]')?.getAttribute("data-variant") === "participant");
  const compact = (await sheet.innerText()).toLowerCase();
  expect(compact.includes("fireman spin") && compact.includes("kursablauf") && !compact.includes("do's") && !compact.includes("⚠") && !compact.includes("ungeprüft") && !compact.includes("empfohlen"), `Teilnehmer-Ausgabe: ${compact.slice(0, 300)}`);
  await page.screenshot({ path: path.join(TMP, "transfer-print-compact.png"), fullPage: true });
  await page.getByRole("button", { name: "Trainerin (ausführlich)" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="print-sheet"]')?.getAttribute("data-variant") === "trainer");

  await page.evaluate(() => {
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls++;
    };
  });
  await page.getByRole("button", { name: "Drucken / Als PDF speichern" }).click();
  expect((await page.evaluate(() => window.__printCalls)) === 1, "Druckdialog wird nicht aufgerufen");

  const cdp = await page.context().newCDPSession(page);
  const pdf = await cdp.send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
  const buf = Buffer.from(pdf.data, "base64");
  fs.writeFileSync(path.join(TMP, "transfer-kurs.pdf"), buf);
  expect(buf.subarray(0, 4).toString() === "%PDF" && buf.length > 5000, `PDF: ${buf.length} Bytes`);
});

// Die Wiederherstellung ersetzt die Datenbank durch den Stand des Backups, der noch keinen Backup-Zeitpunkt enthält
await step("Neues Backup nach der Wiederherstellung setzt den Backup-Zeitpunkt", async () => {
  await go("#/settings");
  await Promise.all([page.getByRole("button", { name: "Backup erstellen" }).click(), pickFile(path.join(TMP, "backup-2.zip"), "Backup speichern")]);
  await page.getByTestId("last-backup").getByText(/200 Figuren, 1 Kurs/).waitFor();
});

const lastBackup = await q("SELECT value FROM app_settings WHERE key = 'last_backup'");
await r.shutdown();
page = await r.launch();
await step("NEUSTART: Backup-Zeitpunkt, Kurs und Dashboard sind unverändert", async () => {
  expect(lastBackup.length === 1, "Backup-Zeitpunkt gespeichert");
  await go("#/settings");
  await page.getByTestId("last-backup").getByText(/200 Figuren, 1 Kurs/).waitFor();
  await go("#/dashboard");
  await page.waitForFunction(() => document.querySelector('[data-testid="stat-Figuren"]')?.textContent === "200");
  expect((await page.getByTestId("stat-Kurse").innerText()) === "1", "Kurse");
});

await r.shutdown();
r.fresh();
console.log(r.state.failures === 0 ? "\nALLE TRANSFER-E2E-SCHRITTE BESTANDEN" : `\n${r.state.failures} TRANSFER-E2E-SCHRITT(E) FEHLGESCHLAGEN`);
process.exit(r.state.failures === 0 ? 0 : 1);
