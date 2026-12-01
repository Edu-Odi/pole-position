import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useNotify } from "@/app/notify";
import { useServices } from "@/app/services";
import type { Workflow } from "@/domain/workflow";
import { plural } from "@/lib/format";

/** Exportiert einen Kurs als Datei – auf Wunsch mit den verwendeten Figuren und deren Bildern. */
export function ExportCourseDialog({ workflow, open, onOpenChange }: { workflow: Workflow; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { exporter, platform } = useServices();
  const notify = useNotify();
  const [withFigures, setWithFigures] = useState(true);
  const [withImages, setWithImages] = useState(true);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const result = await exporter.export({ workflowIds: [workflow.id], includeUsedFigures: withFigures });
      const zip = withFigures && withImages && result.mediaPaths.length > 0;
      const safeName = workflow.name.replace(/[^\p{L}\p{N}\-_ ]+/gu, "").trim().replace(/\s+/g, "-") || "kurs";
      const path = await platform.pickSavePath({
        title: "Kurs exportieren",
        defaultName: `pole-position-kurs-${safeName}.${zip ? "zip" : "json"}`,
        filterName: zip ? "Export mit Bildern (ZIP)" : "Export (JSON)",
        extensions: [zip ? "zip" : "json"],
      });
      if (!path) return;
      await platform.exportWrite(path, result.json, zip ? result.mediaPaths : []);
      notify.success(`Kurs „${workflow.name}“ exportiert${withFigures ? ` (mit ${plural(result.figureCount, "Figur", "Figuren")})` : ""}`);
      onOpenChange(false);
    } catch (e) {
      notify.error(e, "Export fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Kurs exportieren</DialogTitle>
          <DialogDescription>Die Datei lässt sich in pole-position wieder importieren, auch auf einem anderen Rechner.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <label className="flex items-start gap-3">
            <Switch checked={withFigures} onCheckedChange={setWithFigures} aria-label="Verwendete Figuren mitnehmen" />
            <span>
              Verwendete Figuren mitnehmen
              <span className="block text-xs text-muted-foreground">Ohne sie müssen die Figuren auf dem Zielgerät schon vorhanden sein, sonst werden freie Karten daraus.</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <Switch checked={withImages && withFigures} disabled={!withFigures} onCheckedChange={setWithImages} aria-label="Bilder mitnehmen" />
            <span>Bilder der Figuren mitnehmen (ZIP-Datei)</span>
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Abbrechen
          </Button>
          <Button onClick={run} disabled={busy}>
            {busy ? "Exportiere …" : "Exportieren"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
