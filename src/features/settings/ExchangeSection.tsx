import { useState } from "react";
import { FileDown, FileUp } from "lucide-react";
import { useInvalidateLibrary } from "@/app/queries";
import { useNotify } from "@/app/notify";
import { useServices } from "@/app/services";
import { SimpleSelect } from "@/components/SimpleSelect";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { ConflictStrategy, ExportFile, ImportPreview, ImportReport } from "@/services/exportService";
import { plural } from "@/lib/format";

const today = () => new Date().toISOString().slice(0, 10);

interface Staged {
  file: ExportFile;
  preview: ImportPreview;
  extractDir: string | null;
}

export function ExchangeSection() {
  const { exporter, platform } = useServices();
  const notify = useNotify();
  const invalidate = useInvalidateLibrary();
  const [withImages, setWithImages] = useState(true);
  const [busy, setBusy] = useState<null | "export" | "read" | "import">(null);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [strategy, setStrategy] = useState<ConflictStrategy>("skip");
  const [report, setReport] = useState<ImportReport | null>(null);

  const exportAll = async () => {
    setBusy("export");
    try {
      const result = await exporter.export({ figureIds: "all" });
      if (result.figureCount === 0) {
        notify.error(new Error("Es sind noch keine Figuren vorhanden."));
        return;
      }
      const zip = withImages && result.mediaPaths.length > 0;
      const path = await platform.pickSavePath({
        title: "Figuren exportieren",
        defaultName: `pole-position-figuren-${today()}.${zip ? "zip" : "json"}`,
        filterName: zip ? "Export mit Bildern (ZIP)" : "Export (JSON)",
        extensions: [zip ? "zip" : "json"],
      });
      if (!path) return;
      await platform.exportWrite(path, result.json, zip ? result.mediaPaths : []);
      notify.success(`${plural(result.figureCount, "Figur", "Figuren")} exportiert${zip ? ` (mit ${plural(result.mediaPaths.length, "Bild", "Bildern")})` : ""}`);
    } catch (e) {
      notify.error(e, "Export fehlgeschlagen");
    } finally {
      setBusy(null);
    }
  };

  const chooseFile = async () => {
    setBusy("read");
    try {
      const path = await platform.pickOpenPath({ title: "Exportdatei auswählen", filterName: "pole-position Export", extensions: ["json", "zip"] });
      if (!path) return;
      const content = await platform.exportRead(path);
      const file = exporter.parse(content.json);
      const preview = await exporter.preview(file);
      setStrategy("skip");
      setStaged({ file, preview, extractDir: content.extractDir });
    } catch (e) {
      notify.error(e, "Die Datei kann nicht importiert werden");
    } finally {
      setBusy(null);
    }
  };

  const close = async () => {
    setStaged(null);
    await platform.tmpClear().catch(() => undefined);
  };

  const runImport = async () => {
    if (!staged) return;
    setBusy("import");
    try {
      const r = await exporter.import(staged.file, { onConflict: strategy, mediaDir: staged.extractDir });
      await invalidate();
      setReport(r);
      await close();
    } catch (e) {
      notify.error(e, "Import fehlgeschlagen");
    } finally {
      setBusy(null);
    }
  };

  const p = staged?.preview;
  const nothing = !!p && p.figures.total === 0 && p.workflows.total === 0;

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card/70 p-5" aria-label="Export und Import">
      <div>
        <h2 className="font-semibold">Export und Import</h2>
        <p className="text-sm text-muted-foreground">
          Tausche Figuren und Kurse als Datei aus. Beim Import werden vorhandene Einträge nie überschrieben. Einzelne Kurse exportierst du im Course Planner.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={withImages} onCheckedChange={setWithImages} aria-label="Bilder mitnehmen" /> Bilder mitnehmen (ZIP)
        </label>
        <Button variant="outline" onClick={exportAll} disabled={busy !== null}>
          <FileDown /> {busy === "export" ? "Exportiere …" : "Alle Figuren exportieren"}
        </Button>
        <Button variant="outline" onClick={chooseFile} disabled={busy !== null}>
          <FileUp /> {busy === "read" ? "Lese Datei …" : "Datei importieren …"}
        </Button>
      </div>

      <Dialog open={!!staged} onOpenChange={(o) => !o && busy !== "import" && void close()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import prüfen</DialogTitle>
            <DialogDescription>Die Datei ist gültig. Es wurde noch nichts importiert.</DialogDescription>
          </DialogHeader>
          {p && (
            <div className="space-y-3 text-sm">
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  {plural(p.figures.total, "Figur", "Figuren")} ({p.figures.newCount} neu, {p.figures.existing} bereits vorhanden){p.hasImages && " – mit Bildern"}
                </li>
                <li>
                  {plural(p.workflows.total, "Kurs", "Kurse")} ({p.workflows.newCount} neu, {p.workflows.existing} bereits vorhanden)
                </li>
                {p.categoriesToCreate.length > 0 && <li>Neue Kategorien: {p.categoriesToCreate.join(", ")}</li>}
              </ul>
              {(p.figures.existing > 0 || p.workflows.existing > 0) && (
                <div className="space-y-1.5">
                  <p className="font-medium">Was soll mit bereits vorhandenen Einträgen geschehen?</p>
                  <SimpleSelect<ConflictStrategy>
                    value={strategy}
                    onChange={setStrategy}
                    ariaLabel="Umgang mit vorhandenen Einträgen"
                    className="w-full"
                    options={[
                      { value: "skip", label: "Vorhandene überspringen (empfohlen)" },
                      { value: "copy", label: "Als zusätzliche Kopie anlegen" },
                    ]}
                  />
                </div>
              )}
              {nothing && <p className="text-amber-200">Die Datei enthält keine Figuren oder Kurse.</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => void close()} disabled={busy === "import"}>
              Abbrechen
            </Button>
            <Button onClick={runImport} disabled={busy === "import" || nothing}>
              {busy === "import" ? "Importiere …" : "Importieren"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!report} onOpenChange={(o) => !o && setReport(null)}>
        <DialogContent className="sm:max-w-lg" data-testid="import-report">
          <DialogHeader>
            <DialogTitle>Import abgeschlossen</DialogTitle>
            <DialogDescription>Zusammenfassung</DialogDescription>
          </DialogHeader>
          {report && (
            <div className="space-y-3 text-sm">
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  Figuren: {report.figuresCreated} neu{report.figuresCopied > 0 && `, ${report.figuresCopied} als Kopie`}, {report.figuresSkipped} übersprungen
                </li>
                <li>Kurse: {report.workflowsCreated} neu, {report.workflowsSkipped} übersprungen</li>
                {report.categoriesCreated > 0 && <li>{report.categoriesCreated} neue Kategorien</li>}
                {report.imagesImported > 0 && <li>{report.imagesImported} Bilder übernommen</li>}
              </ul>
              {report.missingFigures.length > 0 && (
                <p className="rounded-md border border-amber-400/40 bg-amber-400/10 p-2.5 text-amber-100">
                  In Kursen fehlende Figuren (als freie Karte „… (Figur fehlt)“ übernommen): {report.missingFigures.join(", ")}
                </p>
              )}
              {report.warnings.length > 0 && (
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border p-2.5 text-muted-foreground">
                  <p className="font-medium text-foreground">Hinweise</p>
                  {report.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setReport(null)}>Schließen</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
