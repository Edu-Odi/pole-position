# pole-position – Architektur (Modul 1: Figurenbibliothek, Modul 2: Course Planner)

Lokale Windows-Desktop-App: **Tauri 2** (Rust) + **React / TypeScript / Vite / Tailwind / shadcn-ui** + **SQLite**.
Kein Konto, keine Cloud, keine KI-Anbindung; alle Daten liegen lokal.

## Schichten

```
src/ui, src/components, src/features   UI (React) – keine Geschäftsregeln
src/services                           Anwendungsfälle (FigureService): Validierung, Medien-Aufräumen, Duplizieren, Import
src/domain                             Reine Typen/Regeln ohne Abhängigkeiten (Schemas, Suche, Schwierigkeitsfarben)
src/data                               Datenzugriff: Repositories + SQL-Migrationen, Port `SqlExecutor`
src/platform                           Ports `MediaStore`/`AppPlatform` + Tauri-Adapter (`invoke`)
src-tauri/src                          Rust: db.rs (SQLite), media.rs (Bilder, Pfad-Sandbox), lib.rs (Commands)
```

Abhängigkeitsrichtung: `features → services → data/domain`; `data` und `platform` kennen nur ihre Ports.
Dadurch laufen Services und Repositories in Tests ohne Tauri gegen eine echte SQLite-Datenbank (`better-sqlite3`).

## Tauri ↔ SQLite

* Rust besitzt die Datenbank: **eine** `rusqlite`-Verbindung hinter einem Mutex, `foreign_keys=ON`, WAL.
* Commands: `db_query`, `db_execute`, `db_batch` (atomare Transaktion), Medien: `pick_image`, `media_import`,
  `media_delete`, `media_list`, außerdem `app_info`, `open_data_dir`.
* Migrationen: `src/data/migrations/NNNN_*.sql`, in Rust per `include_str!` eingebettet, nur vorwärts, jede in einer
  Transaktion. Vor Migrationen einer bestehenden Datenbank wird ein Backup (`VACUUM INTO`) nach `backups/` geschrieben.
  Ist die Datenbank neuer als die App, startet die App nicht.
* Die TypeScript-Tests wenden dieselben SQL-Dateien an.

## Datenordner (`%APPDATA%\com.pole-position.app\`)

```
pole-position.db (+ -wal/-shm)
media\<scope>\<hash>.jpg|png        skalierte Bilder (max. 1600 px)
media\<scope>\<hash>_thumb.jpg|png  Vorschaubilder (max. 480 px)
backups\                            automatische Backups vor Migrationen, Sicherheits-Backups vor einer Wiederherstellung
```

`scope` ist `figure-<id>` oder `defaults`. Die Umgebungsvariable `POLE_POSITION_DATA_DIR` verlegt den Datenordner
(Tests/Entwicklung). Die Datenbank speichert **nur relative Pfade** (per `CHECK` gegen `..`, absolute Pfade und
Laufwerke abgesichert).

## Medien

* Import nur nach ausdrücklicher Benutzeraktion (Datei-Dialog). Rust prüft Inhalt (PNG/JPEG/WebP, max. 30 MB,
  max. 12 000 px), korrigiert die EXIF-Ausrichtung, verkleinert, kodiert neu (Metadaten entfallen) und benennt
  per Hash (Duplikate fallen zusammen). Schreiben über temporäre Datei + Umbenennen.
* Pfad-Sandbox: Rust löst relative Pfade nur innerhalb von `media/` auf; Scopes sind `^[A-Za-z0-9][A-Za-z0-9_-]*$`.
* Anzeige über das Asset-Protokoll, beschränkt auf `$APPDATA/media/**` (siehe `tauri.conf.json`).
* Dateien werden erst nach erfolgreichem Datenbank-Commit gelöscht und nur, wenn keine Figur und keine Einstellung
  sie mehr verwendet (Duplikate teilen Dateien). In den Einstellungen findet „Medien prüfen und aufräumen“ verwaiste Dateien.

## Datenmodell (Migration 0001)

`figures`, `figure_aliases`, `categories`, `figure_categories` (genau eine Hauptkategorie, Partial-Unique-Index),
`tags`, `figure_tags`, `figure_items` (Do's, Don'ts, Sicherheit, Fehler, Tipps), `figure_prerequisites`
(Figuren/Griffarten/Fähigkeiten), `figure_relations`, `figure_media`, `favorites`, `app_settings`,
`figures_fts` (FTS5, `unicode61` ohne Diakritika), `schema_migrations`.

Beziehungen werden **einmal** gespeichert: `recommended_successor` (Vorgänger ist die Umkehrung),
`discouraged_successor`, `alternative`/`combination` (symmetrisch, kanonisch `from < to`). Sie stammen ausschließlich
von der Trainerin; es gibt keine automatische Bewertung. Löschen einer Figur entfernt ihre Beziehungen und
Voraussetzungs-Verweise (Bestätigungsdialog nennt die Auswirkungen).

Der Volltextindex wird bei jedem Speichern, bei Kategorie-Änderungen und beim Löschen mitgeführt.

## Suche & Filter

FTS5-Präfixsuche über Name, Aliasse, Beschreibung, Tags und Kategorienamen (Eingabe wird in Terme zerlegt, keine
Query-Injektion); Filter für Level, Kategorien (ODER), Tags (ODER), Favoriten; Sortierung nach Name,
Schwierigkeitsgrad, Änderungsdatum. Ein Test mit 2 000 Figuren prüft die Antwortzeit.

## Course Planner (Modul 2) und Smart Suggestions

**Ein Datenmodell, zwei Ansichten** (Migration `0002_workflows.sql`): `workflows`, `workflow_sections`,
`workflow_nodes`, `workflow_connections`, `dismissed_suggestions`.

* Eine Karte (`workflow_nodes`) ist entweder eine Figur (`figure_id`, Verweis auf die Bibliothek, `ON DELETE RESTRICT`)
  oder eine freie Notiz-Karte (`Stretching`, `Pause`). Dieselbe Figur kann mehrfach vorkommen.
* `seq` = Reihenfolge im **Hauptpfad** (Linear Planner). `seq IS NULL` = Nebenzweig/Alternative (erscheint im Linear
  Planner im Fach „Nicht im Hauptpfad“). `pos_x/pos_y` = Position im Visual Flow. `section_id` = Abschnitt.
* Verbindungen (`workflow_connections`) tragen Bewertung (`recommended | possible | not_recommended | unreviewed`),
  Beschreibung, Voraussetzungen, technische Hinweise und Alternativen. Sie gelten in beiden Ansichten.
* Regeln zwischen den Modi (reine Funktionen in `src/domain/workflow.ts`, getestet): Der Linear Planner zeigt Karten nach
  Abschnitt und `seq`; Karten ohne `seq` stehen im Fach. Eine im Flow vom **Ende des Hauptpfads** aus verbundene Karte
  wird angehängt (gleicher Abschnitt), sonst bleibt sie Nebenzweig. Karten ohne Position erhalten beim ersten Öffnen des
  Flows gespeicherte Startpositionen. Umsortieren, Abschnitte löschen oder Karten in den Nebenzweig schieben löscht
  **nie** Karten oder Verbindungen; Verbindungen, die nicht zur nächsten Karte führen, erscheinen als „Weitere Verbindungen“.
* Die Gesamtdauer ist die Summe der Karten im Hauptpfad (Nebenzweige zählen nicht). Abschnitts- und Zielzeiten werden daneben gezeigt.
* Jede Änderung wird sofort in einer Transaktion gespeichert (`WorkflowRepository`, `WorkflowService`).
* Figuren, die ein Kurs verwendet, lassen sich nicht löschen (Dialog nennt die Kurse); Kurs-, Karten-, Abschnitts- und
  Verbindungs-Löschen haben Bestätigungsdialoge mit Auswirkungen.

**Smart Suggestions** (`src/domain/recommendation.ts`, regelbasiert, lokal, nur Lesen):

* Kandidaten sind ausschließlich Bibliotheksfiguren. Stufen: *Empfohlen*, *Möglicherweise passend*,
  *Voraussetzungen überprüfen*, *Nicht empfohlen* – jeweils mit Begründungsliste (positiv/negativ/neutral).
* *Empfohlen* entsteht **nur** durch eine von der Trainerin hinterlegte Beziehung (`recommended_successor`); reine
  Heuristik (Hauptkategorie, gemeinsame Kategorien/Tags, Figurentyp, Schwierigkeitsgrad, Kurslevel, bereits verwendet)
  ergibt höchstens *Möglicherweise passend* und nur bei mindestens einer inhaltlichen Gemeinsamkeit. Das Tag „Starter“ zählt nicht.
* Fehlende Voraussetzungs-Figuren im bisherigen Ablauf → *Voraussetzungen überprüfen*; `discouraged_successor` → *Nicht empfohlen*.
* „Übernehmen“ legt Karte + ungeprüfte Verbindung an (Linear: direkt dahinter; Flow: rechts daneben), „Ignorieren“
  merkt sich die Auswahl pro Karte, Favorit markiert die Figur. Die Bibliothek wird durch die Empfehlung nie verändert.

## Dashboard, Backup, Export/Import, PDF

* **Dashboard**: Kennzahlen, Schwierigkeitsverteilung, zuletzt bearbeitete Kurse/Figuren, Favoriten, Schnellzugriffe und
  ein Hinweis, wenn das letzte Backup fehlt oder älter als 30 Tage ist (Zeitpunkt in `app_settings.last_backup`).
* **Backup** (`backup.rs`: `backup_create`, `backup_inspect`, `backup_restore`): ZIP mit `manifest.json` (Prüfsummen),
  Datenbank (`VACUUM INTO`) und Bildern. Wiederherstellen prüft zuerst alles, fragt nach, legt ein
  `pre-restore-*.zip` in `backups/` an und tauscht erst dann aus; bei einem Fehler bleibt der alte Stand erhalten.
  Die wiederhergestellte Datenbank enthält den Backup-Zeitpunkt des Backups nicht – nach dem Wiederherstellen daher ein neues Backup anlegen.
* **Export/Import** (`transfer.rs`: `export_write`, `export_read`, `tmp_clear`; Logik in `exportService.ts`): Figuren
  oder einzelne Kurse als JSON (`pole-position-export`) oder ZIP mit Bildern. Beim Import werden vorhandene Einträge
  übersprungen oder als Kopie angelegt, nie überschrieben; nicht auffindbare Figuren erscheinen im Bericht.
* **PDF**: Druckansicht eines Kurses (`Drucken / PDF`), die den Windows-Druckdialog öffnet („Als PDF speichern“, A4).
  Zwei Ausgaben: *Trainerin (ausführlich)* mit Bild, Do's, Don'ts, Sicherheitshinweisen, Voraussetzungen, Übergangsbewertungen
  und Zeitstrahl der Abschnitte (Figuren mit Status „Entwurf“ sind als „ungeprüft“ markiert) sowie *Teilnehmer (kompakt)* ohne interne Bewertungen.
  Zum Testen nur dieses Teils: `$env:E2E_ONLY = "Vorbereitung|PDF-Druckansicht"; node tests/e2e/transfer.mjs`.

## Tests

* `npm test` – Vitest: Figuren, Kategorien, Beziehungen, Bilder, Suche/Filter, Persistenz, **Workflows** (Speichern,
  Reihenfolge, Abschnitte, Dauer, Verbindungen, Moduswechsel, Persistenz), **Empfehlungslogik** und **Export/Import**.
* `cargo test` (in `src-tauri`) – Migrationen (inkl. Backup vor Migration einer bestehenden Datenbank), Atomarität,
  Fremdschlüssel, Medienimport, Pfad-Sandbox, Backup/Wiederherstellung, Exportdateien.
* `node tests/e2e/e2e.mjs` (Bibliothek), `node tests/e2e/planner.mjs` (Course Planner: Drag & Drop, Visual Flow,
  Vorschläge, Neustart), `node tests/e2e/transfer.mjs` (Dashboard, Backup, Export/Import, Druckansicht) und
  `node tests/e2e/upgrade.mjs` (Update einer Kopie der echten Datenbank bzw. ihres Backups vor der Migration) –
  End-to-End gegen die echte App (WebView2 über CDP, nativer Datei-Dialog per UI-Automation).
  Voraussetzung: `npx tauri build --debug --no-bundle` (bettet das Frontend ein; ein reines `cargo build` genügt nicht). Die Tests nutzen eigene Datenordner unter
  `%APPDATA%\com.pole-position.app\e2e-*`.

## Bekannte Grenzen / Ausblick

* Starterdaten sind ungeprüft (`Entwurf`, Tag `Starter`); Beziehungen sind anfangs leer.
* Debug-Builds verarbeiten große Bilder deutlich langsamer als Release-Builds.
* Der Windows-Druckdialog lässt sich nicht automatisch testen (geprüft wird der Aufruf und die PDF-Erzeugung).
