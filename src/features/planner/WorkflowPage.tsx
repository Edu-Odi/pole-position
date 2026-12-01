import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Clock, Copy, FileDown, GitBranch, ListOrdered, Pencil, Printer, Trash2 } from "lucide-react";
import { useInvalidatePlanner, useWorkflow } from "@/app/queries";
import { useNotify } from "@/app/notify";
import { useServices } from "@/app/services";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { buildLinearView, formatMinutes, type WorkflowConnection, type WorkflowNode, type WorkflowSection } from "@/domain/workflow";
import { cn } from "@/lib/utils";
import { usePlannerActions } from "./actions";
import { ExportCourseDialog } from "./ExportCourseDialog";
import { FlowWorkspace } from "./FlowPlanner";
import { LinearWorkspace } from "./LinearPlanner";
import { CourseLevelBadge } from "./PlannerListPage";
import { SidePanel } from "./SidePanel";
import { WorkflowMetaDialog } from "./WorkflowMetaDialog";

type Mode = "linear" | "flow";

export default function WorkflowPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get("mode") === "flow" ? "flow" : "linear";
  const { planner } = useServices();
  const { data: workflow, isLoading } = useWorkflow(id);
  const actions = usePlannerActions(id);
  const invalidate = useInvalidatePlanner();
  const notify = useNotify();
  const navigate = useNavigate();

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deletingWorkflow, setDeletingWorkflow] = useState(false);
  const [removingNode, setRemovingNode] = useState<WorkflowNode | null>(null);
  const [deletingSection, setDeletingSection] = useState<WorkflowSection | null>(null);
  const [deletingConnection, setDeletingConnection] = useState<WorkflowConnection | null>(null);

  // Auswahl verwerfen, wenn die Karte/Verbindung nicht mehr existiert
  useEffect(() => {
    if (!workflow) return;
    if (selectedNodeId && !workflow.nodes.some((n) => n.id === selectedNodeId)) setSelectedNodeId(null);
    if (selectedConnectionId && !workflow.connections.some((c) => c.id === selectedConnectionId)) setSelectedConnectionId(null);
  }, [workflow, selectedNodeId, selectedConnectionId]);

  const view = useMemo(() => (workflow ? buildLinearView(workflow) : null), [workflow]);

  if (isLoading) return <div className="p-8 text-muted-foreground">Lade Kurs …</div>;
  if (!workflow || !view) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <h1 className="text-xl font-semibold">Kurs nicht gefunden</h1>
        <p className="mt-2 text-muted-foreground">Er wurde möglicherweise gelöscht.</p>
        <Link to="/planner" className={cn(buttonVariants(), "mt-5")}>
          Zu den Kursen
        </Link>
      </div>
    );
  }

  const selectedConnection = workflow.connections.find((c) => c.id === selectedConnectionId) ?? null;
  const nameOf = (n: WorkflowNode) => n.figure?.name ?? n.label;
  const planned = workflow.estimatedDurationMin;

  return (
    <div className="flex h-full flex-col" data-testid="workflow-page">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3">
        <Link to="/planner" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          <ArrowLeft /> Kurse
        </Link>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-xl font-bold tracking-tight" data-testid="workflow-title">
              {workflow.name}
            </h1>
            <CourseLevelBadge level={workflow.courseLevel} />
          </div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="size-3" /> {formatMinutes(view.totalDurationMin)} im Ablauf
            {planned !== null && ` · Ziel ${formatMinutes(planned)}`} · alle Änderungen werden sofort gespeichert
          </p>
        </div>

        <ToggleGroup
          value={[mode]}
          onValueChange={(v) => {
            if (!v[0]) return;
            setSelectedConnectionId(null);
            setParams(v[0] === "flow" ? { mode: "flow" } : {}, { replace: true });
          }}
          variant="outline"
          className="ml-auto"
          aria-label="Planungsmodus"
        >
          <ToggleGroupItem value="linear" aria-label="Linear Planner" className="gap-1.5 px-3">
            <ListOrdered /> Linear Planner
          </ToggleGroupItem>
          <ToggleGroupItem value="flow" aria-label="Visual Flow" className="gap-1.5 px-3">
            <GitBranch /> Visual Flow
          </ToggleGroupItem>
        </ToggleGroup>

        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          <Pencil /> Details
        </Button>
        <Button variant="outline" size="sm" onClick={() => setExporting(true)}>
          <FileDown /> Exportieren
        </Button>
        <Link to={`/print/planner/${workflow.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Printer /> Drucken / PDF
        </Link>
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            try {
              const newId = await planner.duplicate(workflow.id);
              await invalidate();
              notify.success("Kurs dupliziert");
              navigate(`/planner/${newId}`);
            } catch (e) {
              notify.error(e, "Duplizieren fehlgeschlagen");
            }
          }}
        >
          <Copy /> Duplizieren
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setDeletingWorkflow(true)} aria-label="Kurs löschen">
          <Trash2 />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        {mode === "linear" ? (
          <LinearWorkspace
            workflow={workflow}
            actions={actions}
            selectedNodeId={selectedNodeId}
            onSelectNode={(nid) => {
              setSelectedConnectionId(null);
              setSelectedNodeId(nid);
            }}
            onRemoveNode={setRemovingNode}
            onDeleteSection={setDeletingSection}
            onDeleteConnection={setDeletingConnection}
          />
        ) : (
          <FlowWorkspace
            workflow={workflow}
            actions={actions}
            selectedNodeId={selectedNodeId}
            selectedConnectionId={selectedConnectionId}
            onSelectNode={setSelectedNodeId}
            onSelectConnection={setSelectedConnectionId}
          />
        )}
        <SidePanel
          workflow={workflow}
          mode={mode}
          selectedNodeId={selectedNodeId}
          selectedConnection={selectedConnection}
          actions={actions}
          onRemoveNode={setRemovingNode}
          onDeleteConnection={setDeletingConnection}
        />
      </div>

      <ExportCourseDialog workflow={workflow} open={exporting} onOpenChange={setExporting} />

      <WorkflowMetaDialog
        open={editing}
        onOpenChange={setEditing}
        workflow={workflow}
        onSubmit={async (input) => {
          await planner.update(workflow.id, input);
          await invalidate();
        }}
      />

      <ConfirmDialog
        open={deletingWorkflow}
        onOpenChange={setDeletingWorkflow}
        title={`Kurs „${workflow.name}“ löschen?`}
        confirmLabel="Kurs löschen"
        destructive
        description={`Der Kurs mit ${workflow.nodes.length} Karte(n), allen Abschnitten und Verbindungen wird dauerhaft gelöscht. Die Figuren in deiner Bibliothek bleiben erhalten.`}
        onConfirm={async () => {
          await planner.remove(workflow.id);
          await invalidate();
          notify.success("Kurs gelöscht");
          navigate("/planner", { replace: true });
        }}
      />

      <ConfirmDialog
        open={!!removingNode}
        onOpenChange={(o) => !o && setRemovingNode(null)}
        title={`Karte „${removingNode ? nameOf(removingNode) : ""}“ entfernen?`}
        confirmLabel="Karte entfernen"
        destructive
        description={(() => {
          const count = removingNode ? workflow.connections.filter((c) => c.sourceNodeId === removingNode.id || c.targetNodeId === removingNode.id).length : 0;
          return `Die Karte wird aus dem Kurs entfernt${count > 0 ? `, ebenso ${count} Verbindung(en) mit ihren Bewertungen und Notizen` : ""}. Die Figur bleibt in deiner Bibliothek.`;
        })()}
        onConfirm={async () => {
          await planner.removeNode(workflow.id, removingNode!.id);
          await invalidate();
        }}
      />

      <ConfirmDialog
        open={!!deletingSection}
        onOpenChange={(o) => !o && setDeletingSection(null)}
        title={`Abschnitt „${deletingSection?.name ?? ""}“ löschen?`}
        confirmLabel="Abschnitt löschen"
        destructive
        description={`Der Abschnitt wird gelöscht. Seine ${workflow.nodes.filter((n) => n.sectionId === deletingSection?.id).length} Karte(n) bleiben im Ablauf erhalten und stehen danach „Ohne Abschnitt“.`}
        onConfirm={async () => {
          await planner.deleteSection(workflow.id, deletingSection!.id);
          await invalidate();
        }}
      />

      <ConfirmDialog
        open={!!deletingConnection}
        onOpenChange={(o) => !o && setDeletingConnection(null)}
        title="Verbindung löschen?"
        confirmLabel="Verbindung löschen"
        destructive
        description={
          deletingConnection
            ? `Die Verbindung „${nameOf(workflow.nodes.find((n) => n.id === deletingConnection.sourceNodeId)!)} → ${nameOf(workflow.nodes.find((n) => n.id === deletingConnection.targetNodeId)!)}“ mit ihrer Bewertung und allen Notizen wird gelöscht. Die Karten bleiben erhalten.`
            : ""
        }
        onConfirm={async () => {
          await planner.removeConnection(workflow.id, deletingConnection!.id);
          await invalidate();
          setSelectedConnectionId(null);
        }}
      />
    </div>
  );
}
