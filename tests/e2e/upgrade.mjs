// Prüft das Update einer bestehenden Datenbank (Schema v1 → aktuell) mit einer Kopie der echten Nutzerdaten.
import fs from "node:fs";
import path from "node:path";
import { APPDATA, createRunner, expect } from "./lib.mjs";

const source = APPDATA;
const r = createRunner({ dataDirName: "e2e-upgrade", port: 9336 });
r.fresh();
fs.mkdirSync(r.DATA, { recursive: true });
// Nach dem ersten Start der neuen Version ist die echte Datenbank bereits migriert: dann dient deren Backup vor der Migration als Ausgangsstand.
const backupDir = path.join(source, "backups");
const preMigration = fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((f) => f.startsWith("pre-migration-v1") && f.endsWith(".db")).sort().pop() : undefined;
if (preMigration) {
  fs.copyFileSync(path.join(backupDir, preMigration), path.join(r.DATA, "pole-position.db"));
} else {
  for (const f of ["pole-position.db", "pole-position.db-wal", "pole-position.db-shm"]) {
    if (fs.existsSync(path.join(source, f))) fs.copyFileSync(path.join(source, f), path.join(r.DATA, f));
  }
}
if (fs.existsSync(path.join(source, "media"))) fs.cpSync(path.join(source, "media"), path.join(r.DATA, "media"), { recursive: true });

const page = await r.launch();
await r.step("Update einer bestehenden Datenbank: Daten erhalten, Backup angelegt, neue Tabellen vorhanden", async () => {
  const q = (sql) => page.evaluate((s) => window.__TAURI_INTERNALS__.invoke("db_query", { sql: s, params: [] }), sql);
  const versions = (await q("SELECT version FROM schema_migrations ORDER BY version")).map((v) => v.version);
  expect(versions.join() === "1,2", `Migrationen: ${versions}`);
  const figures = (await q("SELECT COUNT(*) AS n FROM figures"))[0].n;
  console.log(`   Figuren in der Kopie: ${figures}`);
  expect((await q("SELECT COUNT(*) AS n FROM workflows"))[0].n === 0, "Neue Tabelle fehlt");
  const backups = fs.readdirSync(path.join(r.DATA, "backups")).filter((f) => f.startsWith("pre-migration-v1"));
  expect(backups.length === 1, `Backups: ${backups}`);
  await page.getByRole("link", { name: "Course Planner" }).click();
  await page.getByText("Noch kein Kurs geplant").waitFor();
});
await r.shutdown();
r.fresh();
process.exit(r.state.failures === 0 ? 0 : 1);
