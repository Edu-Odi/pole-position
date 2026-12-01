import { useState } from "react";
import { Download, Eraser, FolderOpen, ImagePlus, RotateCcw } from "lucide-react";
import { useAppInfo, useDefaultIllustration, useFigureCount, useInvalidateLibrary } from "@/app/queries";
import { useNotify } from "@/app/notify";
import { useServices } from "@/app/services";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FigureImage } from "@/components/FigureImage";
import { Button } from "@/components/ui/button";
import starter from "@/data/starter/figures.json";
import { BackupSection } from "./BackupSection";
import { ExchangeSection } from "./ExchangeSection";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_1fr]">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-mono text-sm break-all">{value}</dd>
    </div>
  );
}

export default function SettingsPage() {
  const { service, platform, media } = useServices();
  const info = useAppInfo();
  const defaultImage = useDefaultIllustration();
  const count = useFigureCount();
  const invalidate = useInvalidateLibrary();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [orphans, setOrphans] = useState<string[] | null>(null);

  const checkMedia = async () => {
    setBusy(true);
    try {
      const found = await service.findOrphanedMedia();
      if (found.length === 0) notify.success("Alle Mediendateien werden verwendet – nichts zu bereinigen");
      else setOrphans(found);
    } catch (e) {
      notify.error(e, "Prüfung fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const chooseDefault = async () => {
    setBusy(true);
    try {
      const path = await media.pickImage();
      if (!path) return;
      await service.setDefaultIllustration(path);
      await invalidate();
      notify.success("Standard-Illustration gespeichert");
    } catch (e) {
      notify.error(e, "Bild konnte nicht übernommen werden");
    } finally {
      setBusy(false);
    }
  };

  const importStarter = async () => {
    setBusy(true);
    try {
      const r = await service.importStarter(starter);
      await invalidate();
      const parts = [];
      if (r.created > 0) parts.push(`${r.created} Figuren importiert (${r.skipped + r.enriched} bereits vorhanden)`);
      if (r.enriched > 0) parts.push(`bei ${r.enriched} vorhandenen Figuren wurden leere Felder ergänzt`);
      notify.success(parts.length > 0 ? parts.join(", ") : "Alle Starter-Figuren sind bereits vorhanden");
    } catch (e) {
      notify.error(e, "Import fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">
          <span className="text-gradient">Settings</span>
        </h1>
        <p className="text-sm text-muted-foreground">Alle Daten liegen lokal auf diesem Computer.</p>
      </header>

      <section className="space-y-4 rounded-2xl border border-border bg-card/70 p-5">
        <h2 className="font-semibold">Datenspeicher</h2>
        <dl className="space-y-2">
          <Row label="Datenordner" value={info.data?.dataDir ?? "…"} />
          <Row label="Datenbank" value={info.data?.dbPath ?? "…"} />
          <Row label="Bilder" value={info.data?.mediaDir ?? "…"} />
          <Row label="Backups (Migration)" value={info.data?.backupsDir ?? "…"} />
        </dl>
        <Button variant="outline" onClick={() => platform.openDataDir().catch((e) => notify.error(e, "Ordner konnte nicht geöffnet werden"))}>
          <FolderOpen /> Datenordner öffnen
        </Button>
        <Button variant="outline" onClick={checkMedia} disabled={busy} className="ml-2">
          <Eraser /> Medien prüfen und aufräumen
        </Button>
      </section>

      <BackupSection />
      <ExchangeSection />

      <section className="space-y-4 rounded-2xl border border-border bg-card/70 p-5">
        <div>
          <h2 className="font-semibold">Standard-Illustration</h2>
          <p className="text-sm text-muted-foreground">Wird bei Figuren ohne eigene Illustration angezeigt – statt des mitgelieferten Platzhalters.</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="aspect-[4/5] w-32 overflow-hidden rounded-xl border border-border">
            <FigureImage alt="Standard-Illustration" size="full" className="size-full object-cover" />
          </div>
          <div className="flex flex-col gap-2">
            <Button variant="outline" onClick={chooseDefault} disabled={busy}>
              <ImagePlus /> {defaultImage.data ? "Anderes Bild wählen" : "Eigenes Bild wählen"}
            </Button>
            {defaultImage.data && (
              <Button variant="ghost" onClick={() => setConfirmReset(true)} disabled={busy}>
                <RotateCcw /> Auf Platzhalter zurücksetzen
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-card/70 p-5">
        <div>
          <h2 className="font-semibold">Beispieldaten</h2>
          <p className="text-sm text-muted-foreground">
            {starter.figures.length} Starter-Figuren (Status „Entwurf“, Tag „Starter“). Bereits importierte Figuren werden nicht doppelt angelegt; bei ihnen werden nur leere Felder (Aliasse, Voraussetzungen, Do's, Don'ts, Sicherheit) ergänzt, nie überschrieben.
            Aktuell {count.data ?? 0} Figuren in der Bibliothek.
          </p>
        </div>
        <Button variant="outline" onClick={importStarter} disabled={busy}>
          <Download /> Starter-Figuren importieren
        </Button>
      </section>

      <ConfirmDialog
        open={orphans !== null}
        onOpenChange={(o) => !o && setOrphans(null)}
        title="Nicht verwendete Bilddateien entfernen?"
        description={`${orphans?.length ?? 0} Datei(en) im Medienordner gehören zu keiner Figur und keiner Einstellung (z. B. von abgebrochenen Bearbeitungen). Sie werden von der Festplatte gelöscht.`}
        confirmLabel="Dateien löschen"
        destructive
        onConfirm={async () => {
          const n = await service.removeOrphanedMedia();
          notify.success(`${n} Datei(en) entfernt`);
        }}
      />

      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Standard-Illustration zurücksetzen?"
        description="Das eigene Standardbild wird entfernt. Figuren ohne Illustration zeigen wieder den mitgelieferten Platzhalter."
        confirmLabel="Zurücksetzen"
        onConfirm={async () => {
          await service.clearDefaultIllustration();
          await invalidate();
          notify.success("Platzhalter zurückgesetzt");
        }}
      />
    </div>
  );
}
