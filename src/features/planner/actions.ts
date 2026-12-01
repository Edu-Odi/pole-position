import { useInvalidatePlanner } from "@/app/queries";
import { useNotify } from "@/app/notify";
import { useServices } from "@/app/services";
import type { LinearGroupInput } from "@/data/repositories/workflowRepository";
import type { ConnectionInput } from "@/domain/workflow";
import type { AddNodeOptions } from "@/services/workflowService";

/**
 * Änderungen am Kurs: Jede Aktion wird sofort gespeichert. Fehler erscheinen als verständliche Meldung,
 * danach werden alle Ansichten (Linear, Visual Flow, Vorschläge, Listen) neu geladen.
 */
export function usePlannerActions(workflowId: string) {
  const { planner } = useServices();
  const invalidate = useInvalidatePlanner();
  const notify = useNotify();

  /** Führt eine Änderung aus; liefert das Ergebnis oder `undefined`, wenn ein Fehler gemeldet wurde. */
  async function run<T>(fn: () => Promise<T>, errorPrefix?: string): Promise<T | undefined> {
    try {
      const result = await fn();
      await invalidate();
      return result;
    } catch (e) {
      notify.error(e, errorPrefix);
      await invalidate();
      return undefined;
    }
  }

  /** Wie `run` für Änderungen ohne Ergebnis: `true`, wenn sie gespeichert wurden. */
  async function attempt(fn: () => Promise<unknown>, errorPrefix?: string): Promise<boolean> {
    const done = await run(async () => {
      await fn();
      return true;
    }, errorPrefix);
    return done === true;
  }

  return {
    run,
    addFigure: (figureId: string, opts?: AddNodeOptions) => run(() => planner.addFigure(workflowId, figureId, opts)),
    addNote: (label: string, opts?: AddNodeOptions) => run(() => planner.addNote(workflowId, label, opts)),
    updateNode: (nodeId: string, patch: { durationMin?: number | null; notes?: string; label?: string }) =>
      attempt(() => planner.updateNode(workflowId, nodeId, patch)),
    removeNode: (nodeId: string) => attempt(() => planner.removeNode(workflowId, nodeId)),
    applyLinear: (groups: LinearGroupInput[], tray: string[]) => attempt(() => planner.applyLinear(workflowId, groups, tray)),
    addSection: (name: string) => run(() => planner.addSection(workflowId, name)),
    updateSection: (id: string, patch: { name: string; description: string; notes: string; plannedDurationMin: number | null }) =>
      attempt(() => planner.updateSection(workflowId, id, patch)),
    deleteSection: (id: string) => attempt(() => planner.deleteSection(workflowId, id)),
    reorderSections: (ids: string[]) => attempt(() => planner.reorderSections(workflowId, ids)),
    savePositions: (positions: Array<{ id: string; x: number; y: number }>) => attempt(() => planner.savePositions(workflowId, positions)),
    connect: (source: string, target: string) => run(() => planner.connect(workflowId, source, target)),
    setConnection: (source: string, target: string, input: ConnectionInput) => attempt(() => planner.setConnection(workflowId, source, target, input)),
    updateConnection: (id: string, input: ConnectionInput) => attempt(() => planner.updateConnection(workflowId, id, input)),
    removeConnection: (id: string) => attempt(() => planner.removeConnection(workflowId, id)),
    reconnect: (id: string, source: string, target: string) => attempt(() => planner.reconnect(workflowId, id, source, target)),
    adopt: (contextNodeId: string, figureId: string, mode: "linear" | "flow") =>
      run(() => planner.adoptSuggestion(workflowId, contextNodeId, figureId, mode)),
    dismiss: (nodeId: string, figureId: string) => attempt(() => planner.dismissSuggestion(workflowId, nodeId, figureId)),
    restoreDismissed: (nodeId: string) => attempt(() => planner.restoreDismissed(workflowId, nodeId)),
    ensureLayout: () => run(() => planner.ensureLayout(workflowId)),
  };
}

export type PlannerActions = ReturnType<typeof usePlannerActions>;
