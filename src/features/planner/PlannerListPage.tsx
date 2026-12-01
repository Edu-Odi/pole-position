import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Clock, Copy, Plus, Search, Trash2, X } from "lucide-react";
import { useInvalidatePlanner, useWorkflowCount, useWorkflowList } from "@/app/queries";
import { useNotify } from "@/app/notify";
import { useServices } from "@/app/services";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SimpleSelect } from "@/components/SimpleSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COURSE_LEVEL_LABELS, formatMinutes, type CourseLevel, type WorkflowFilter, type WorkflowSummary } from "@/domain/workflow";
import { cn } from "@/lib/utils";
import { COURSE_LEVEL_OPTIONS, WorkflowMetaDialog } from "./WorkflowMetaDialog";

const LEVEL_TONE: Record<CourseLevel, string> = {
  beginner: "#22c55e",
  beginner_intermediate: "#84cc16",
  intermediate: "#eab308",
  intermediate_advanced: "#f97316",
  advanced: "#ef4444",
  mixed: "#a78bfa",
};

export function CourseLevelBadge({ level, className }: { level: CourseLevel; className?: string }) {
  const color = LEVEL_TONE[level];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium", className)} style={{ borderColor: `${color}66`, backgroundColor: `${color}1f`, color }}>
      {COURSE_LEVEL_LABELS[level]}
    </span>
  );
}

function WorkflowCard({ workflow, onDuplicate, onDelete }: { workflow: WorkflowSummary; onDuplicate: () => void; onDelete: () => void }) {
  const planned = workflow.estimatedDurationMin;
  return (
    <div className="group relative rounded-2xl border border-border bg-card/70 p-5 transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_14px_36px_-20px_#a855f7]">
      <Link to={`/planner/${workflow.id}`} className="absolute inset-0 rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/60" aria-label={`Kurs ${workflow.name} öffnen`} />
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg leading-tight font-semibold">{workflow.name}</h3>
        <CourseLevelBadge level={workflow.courseLevel} />
      </div>
      <p className="mt-1 line-clamp-2 min-h-10 text-sm text-muted-foreground">{workflow.goal || workflow.description || "Keine Beschreibung"}</p>
      <div className="mt-3 flex items-center gap-4 text-sm text-muted-foreground">
        <span>{workflow.mainPathCount} im Ablauf</span>
        {workflow.nodeCount > workflow.mainPathCount && <span>{workflow.nodeCount - workflow.mainPathCount} Nebenzweig</span>}
        <span className="ml-auto inline-flex items-center gap-1 text-foreground">
          <Clock className="size-3.5" /> {formatMinutes(workflow.totalDurationMin)}
          {planned !== null && <span className="text-muted-foreground"> / {formatMinutes(planned)}</span>}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Zuletzt geändert: {new Date(workflow.updatedAt).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}</p>
      <div className="relative z-10 mt-3 flex justify-end gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <Button variant="ghost" size="sm" onClick={onDuplicate} aria-label={`${workflow.name} duplizieren`}>
          <Copy /> Duplizieren
        </Button>
        <Button variant="ghost" size="sm" onClick={onDelete} aria-label={`${workflow.name} löschen`}>
          <Trash2 /> Löschen
        </Button>
      </div>
    </div>
  );
}

export default function PlannerListPage() {
  const { planner } = useServices();
  const invalidate = useInvalidatePlanner();
  const notify = useNotify();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<WorkflowFilter>({ query: "", level: "all" });
  const list = useWorkflowList(filter);
  const total = useWorkflowCount();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<WorkflowSummary | null>(null);

  const items = list.data ?? [];
  const active = filter.query.trim() !== "" || filter.level !== "all";

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            Course <span className="text-gradient">Planner</span>
          </h1>
          <p className="text-sm text-muted-foreground">Plane deine Kurse – als Ablaufliste oder als freie Flow-Fläche.</p>
        </div>
        <Button size="lg" className="bg-brand-gradient text-white hover:opacity-90" onClick={() => setCreating(true)}>
          <Plus /> Neuer Kurs
        </Button>
      </header>

      {(total.data ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-64 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} placeholder="Kurse suchen: Name, Beschreibung, Ziel …" aria-label="Kurse durchsuchen" className="h-9 pl-8" />
          </div>
          <SimpleSelect<CourseLevel | "all">
            value={filter.level}
            onChange={(level) => setFilter({ ...filter, level })}
            options={[{ value: "all", label: "Alle Level" }, ...COURSE_LEVEL_OPTIONS]}
            className="w-56"
            ariaLabel="Kurslevel filtern"
          />
          {active && (
            <Button variant="ghost" size="sm" onClick={() => setFilter({ query: "", level: "all" })}>
              <X /> Zurücksetzen
            </Button>
          )}
        </div>
      )}

      {total.isSuccess && (total.data ?? 0) === 0 ? (
        <div className="mx-auto mt-16 max-w-xl rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
          <h2 className="text-xl font-semibold">Noch kein Kurs geplant</h2>
          <p className="mt-2 text-sm text-muted-foreground">Lege deinen ersten Kurs an und ziehe Figuren aus deiner Bibliothek hinein. Alles wird sofort gespeichert.</p>
          <Button size="lg" className="mt-6" onClick={() => setCreating(true)}>
            <Plus /> Ersten Kurs anlegen
          </Button>
        </div>
      ) : (
        <>
          {list.isSuccess && items.length === 0 && <p className="mt-10 text-center text-muted-foreground">Kein Kurs passt zu deiner Suche.</p>}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.map((w) => (
              <WorkflowCard
                key={w.id}
                workflow={w}
                onDuplicate={async () => {
                  try {
                    const id = await planner.duplicate(w.id);
                    await invalidate();
                    notify.success("Kurs dupliziert");
                    navigate(`/planner/${id}`);
                  } catch (e) {
                    notify.error(e, "Duplizieren fehlgeschlagen");
                  }
                }}
                onDelete={() => setDeleting(w)}
              />
            ))}
          </div>
        </>
      )}

      <WorkflowMetaDialog
        open={creating}
        onOpenChange={setCreating}
        workflow={null}
        onSubmit={async (input) => {
          const id = await planner.create(input);
          await invalidate();
          navigate(`/planner/${id}`);
        }}
      />

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Kurs „${deleting?.name ?? ""}“ löschen?`}
        confirmLabel="Kurs löschen"
        destructive
        description={`Der Kurs mit ${deleting?.nodeCount ?? 0} Karte(n), allen Abschnitten und Verbindungen wird dauerhaft gelöscht. Die Figuren in deiner Bibliothek bleiben erhalten.`}
        onConfirm={async () => {
          await planner.remove(deleting!.id);
          await invalidate();
          notify.success("Kurs gelöscht");
        }}
      />
    </div>
  );
}
