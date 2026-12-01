import { useState } from "react";
import { DatabaseBackup, History, ShieldCheck } from "lucide-react";
import { useFigureCount, useInvalidateLibrary, useLastBackup, useWorkflowCount } from "@/app/queries";
import { useNotify } from "@/app/notify";
import { useServices } from "@/app/services";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import type { BackupManifest } from "@/platform/ports";
import { plural } from "@/lib/format";

const today = () => new Date().toISOString().slice(0, 10);
const when = (iso: string) => new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });

export function BackupSection() {
  const { service, platform } = useServices();
  const notify = useNotify();
  const invalidate = useInvalidateLibrary();
  const last = useLastBackup();
  const figures = useFigureCount();
  const workflows = useWorkflowCount();
  const [busy, setBusy] = useState<null | "create" | "inspect">(null);
  const [pending, setPending] = useState<{ path: string; manifest: BackupManifest } | null>(null);

  const create = async () => {
    setBusy("create");
    try {
      const path = await platform.pickSavePath({
        title: "Backup speichern",
        defaultName: `pole-position-backup-${today()}.zip`,
        filterName: "pole-position Backup",
        extensions: ["zip"],
      });
      if (!path) return;
      const manifest = await platform.backupCreate(path);
      await service.settings.set("last_backup", { at: manifest.createdAt, figures: manifest.figures, workflows: manifest.workflows, file: path });
      await invalidate();
      notify.success(`Backup erstellt: ${plural(manifest.figures, "Figur", "Figuren")}, ${plural(manifest.workflows, "Kurs", "Kurse")}, ${plural(manifest.files.length - 1, "Bilddatei", "Bilddateien")}`);
    } catch (e) {
      notify.error(e, "Backup fehlgeschlagen");
    } finally {
      setBusy(null);
    }
  };

  const choose = async () => {
    setBusy("inspect");
    try {
      const path = await platform.pickOpenPath({ title: "Backup auswählen", filterName: "pole-position Backup", extensions: ["zip"] });
      if (!path) return;
      const manifest = await platform.backupInspect(path);
      setPending({ path, manifest });
    } catch (e) {
      notify.error(e, "Das Backup kann nicht verwendet werden");
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    const m = await platform.backupRestore(pending!.path);
    notify.success(`Backup vom ${when(m.createdAt)} wiederhergestellt`);
    // Die Datenbank wurde ausgetauscht: alles neu laden
    setTimeout(() => window.location.reload(), 600);
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card/70 p-5" aria-label="Backup">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <DatabaseBackup className="size-4 text-primary" /> Backup und Wiederherstellung
        </h2>
        <p className="text-sm text-muted-foreground">
          Ein Backup enthält die komplette Datenbank (Figuren, Kategorien, Kurse) und alle Bilder in einer ZIP-Datei. Speichere sie an einem sicheren Ort, z. B. auf einem USB-Stick.
        </p>
      </div>
      <p className="flex items-center gap-2 text-sm" data-testid="last-backup">
        <ShieldCheck className="size-4 text-muted-foreground" />
        {last.data ? (
          <span>
            Letztes Backup: <strong>{when(last.data.at)}</strong> ({plural(last.data.figures, "Figur", "Figuren")}, {plural(last.data.workflows, "Kurs", "Kurse")})
          </span>
        ) : (
          <span className="text-amber-200">Du hast noch kein Backup erstellt.</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={create} disabled={busy !== null}>
          <DatabaseBackup /> {busy === "create" ? "Erstelle Backup …" : "Backup erstellen"}
        </Button>
        <Button variant="outline" onClick={choose} disabled={busy !== null}>
          <History /> {busy === "inspect" ? "Prüfe Backup …" : "Backup wiederherstellen …"}
        </Button>
      </div>

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title="Backup wiederherstellen?"
        confirmLabel="Jetzt wiederherstellen"
        destructive
        description={
          pending && (
            <div className="space-y-2">
              <p>Das Backup wurde geprüft und ist vollständig.</p>
              <ul className="list-disc space-y-1 pl-5 text-foreground/90">
                <li>Erstellt am {when(pending.manifest.createdAt)} (pole-position {pending.manifest.appVersion})</li>
                <li>
                  Enthält {plural(pending.manifest.figures, "Figur", "Figuren")}, {plural(pending.manifest.workflows, "Kurs", "Kurse")} und {plural(pending.manifest.files.length - 1, "Bilddatei", "Bilddateien")}
                </li>
                <li>
                  Aktuell vorhanden: {plural(figures.data ?? 0, "Figur", "Figuren")}, {plural(workflows.data ?? 0, "Kurs", "Kurse")}
                </li>
              </ul>
              <p>
                <strong>Alle aktuellen Daten werden durch den Stand des Backups ersetzt.</strong> Vorher legt pole-position automatisch ein Sicherheits-Backup des aktuellen Stands im Ordner „backups“ an.
              </p>
            </div>
          )
        }
        onConfirm={restore}
      />
    </section>
  );
}
