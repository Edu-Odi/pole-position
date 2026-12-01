import { useQuery } from "@tanstack/react-query";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useServices } from "@/app/services";

export function DeleteFigureDialog({
  figure,
  onOpenChange,
  onConfirm,
}: {
  figure: { id: string; name: string } | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (id: string) => Promise<void>;
}) {
  const { service } = useServices();
  const impact = useQuery({
    queryKey: ["figures", "delete-impact", figure?.id],
    queryFn: () => service.getDeleteImpact(figure!.id),
    enabled: !!figure,
    gcTime: 0,
  });
  const i = impact.data;

  return (
    <ConfirmDialog
      open={!!figure}
      onOpenChange={onOpenChange}
      title={`„${figure?.name ?? ""}“ löschen?`}
      confirmLabel="Endgültig löschen"
      destructive
      confirmDisabled={(i?.usedInWorkflows.length ?? 0) > 0}
      onConfirm={() => onConfirm(figure!.id)}
      description={
        <div className="space-y-2">
          {i && i.usedInWorkflows.length > 0 ? (
            <p className="rounded-md border border-amber-400/40 bg-amber-400/10 p-2.5 text-amber-100">
              Diese Figur wird in {i.usedInWorkflows.length === 1 ? "einem Kurs" : `${i.usedInWorkflows.length} Kursen`} verwendet:{" "}
              {i.usedInWorkflows.map((w) => `„${w.name}“`).join(", ")}. Entferne sie dort zuerst, dann kann sie gelöscht werden.
            </p>
          ) : (
            <p>Die Figur wird mit allen Angaben dauerhaft gelöscht. Das kann nicht rückgängig gemacht werden.</p>
          )}
          {i && (
            <ul className="list-disc space-y-1 pl-5 text-foreground/90">
              {i.hasMedia && <li>Zugehörige Bilder werden von der Festplatte entfernt.</li>}
              {i.relationCount > 0 && <li>{i.relationCount} Beziehung(en) zu anderen Figuren werden entfernt.</li>}
              {i.requiredBy.length > 0 && (
                <li>
                  Sie wird bei {i.requiredBy.length} Figur(en) als Voraussetzung genannt ({i.requiredBy.map((r) => r.name).join(", ")}).
                  Dieser Eintrag wird dort entfernt.
                </li>
              )}
            </ul>
          )}
        </div>
      }
    />
  );
}
