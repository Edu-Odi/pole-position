# pole-position

Your Pole Dance Course Planner – lokale Figurenbibliothek (Modul 1). Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Voraussetzungen (Windows)

* Node.js ≥ 22, npm
* Rust (stable, MSVC) und die Visual Studio Build Tools mit „Desktopentwicklung mit C++“
* WebView2-Runtime (bei Windows 11 vorhanden)

## Befehle

```powershell
npm install
npm run tauri dev                      # Entwicklung (Fenster + Hot Reload)
npm test                               # Vitest (Datenschicht, Services)
cd src-tauri; cargo test --lib         # Rust-Tests
npx tauri build --debug --no-bundle    # Debug-EXE für die E2E-Tests
node tests/e2e/e2e.mjs                 # End-to-End-Tests Bibliothek gegen die EXE
node tests/e2e/planner.mjs             # End-to-End-Tests Course Planner gegen die EXE
node tests/e2e/transfer.mjs            # End-to-End-Tests Dashboard, Backup, Export/Import, Druckansicht
node tests/e2e/upgrade.mjs             # Update-Test mit einer Kopie der echten Datenbank
npx tauri build                        # Installer (NSIS) in src-tauri/target/release/bundle
```

Daten liegen unter `%APPDATA%\com.pole-position.app\` (Datenbank, Bilder, Backups).
