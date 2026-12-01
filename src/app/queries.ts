import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServices } from "./services";
import type { FigureFilter } from "@/domain/types";
import type { WorkflowFilter } from "@/domain/workflow";

export const keys = {
  figures: ["figures"] as const,
  workflows: ["workflows"] as const,
  workflowList: (f: WorkflowFilter) => ["workflows", "list", f] as const,
  workflow: (id: string) => ["workflows", "detail", id] as const,
  suggestions: (wf: string, node: string) => ["workflows", "suggestions", wf, node] as const,
  list: (f: FigureFilter) => ["figures", "list", f] as const,
  figure: (id: string) => ["figures", "detail", id] as const,
  refs: ["figures", "refs"] as const,
  count: ["figures", "count"] as const,
  categories: ["categories"] as const,
  tags: ["tags"] as const,
  defaultImage: ["settings", "default-illustration"] as const,
  lastBackup: ["settings", "last-backup"] as const,
  appInfo: ["app-info"] as const,
};

export function useFigureList(filter: FigureFilter) {
  const { service } = useServices();
  return useQuery({
    queryKey: keys.list(filter),
    queryFn: () => service.list(filter),
    placeholderData: (previous) => previous,
  });
}

export function useFigure(id: string | undefined) {
  const { service } = useServices();
  return useQuery({
    queryKey: keys.figure(id ?? ""),
    queryFn: () => service.get(id!),
    enabled: !!id,
  });
}

export function useFigureRefs() {
  const { service } = useServices();
  return useQuery({ queryKey: keys.refs, queryFn: () => service.listRefs() });
}

export function useFigureCount() {
  const { service } = useServices();
  return useQuery({ queryKey: keys.count, queryFn: () => service.count() });
}

export function useDifficultyDistribution() {
  const { service } = useServices();
  return useQuery({ queryKey: ["figures", "distribution"], queryFn: () => service.difficultyDistribution() });
}

export function useLastBackup() {
  const { service } = useServices();
  return useQuery({ queryKey: keys.lastBackup, queryFn: () => service.settings.get<{ at: string; figures: number; workflows: number }>("last_backup") });
}

export function useCategories() {
  const { service } = useServices();
  return useQuery({ queryKey: keys.categories, queryFn: () => service.categories.list() });
}

export function useTags() {
  const { service } = useServices();
  return useQuery({ queryKey: keys.tags, queryFn: () => service.tags.list() });
}

export function useDefaultIllustration() {
  const { service } = useServices();
  return useQuery({ queryKey: keys.defaultImage, queryFn: () => service.getDefaultIllustration() });
}

export function useAppInfo() {
  const { platform } = useServices();
  return useQuery({ queryKey: keys.appInfo, queryFn: () => platform.info(), staleTime: Infinity });
}

/** Nach jeder Änderung an Figuren, Kategorien oder Tags aufrufen. */
export function useInvalidateLibrary() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.figures }),
      qc.invalidateQueries({ queryKey: keys.categories }),
      qc.invalidateQueries({ queryKey: keys.tags }),
      qc.invalidateQueries({ queryKey: keys.defaultImage }),
      qc.invalidateQueries({ queryKey: keys.lastBackup }),
      qc.invalidateQueries({ queryKey: keys.workflows }),
    ]);
}

export function useWorkflowList(filter: WorkflowFilter) {
  const { planner } = useServices();
  return useQuery({ queryKey: keys.workflowList(filter), queryFn: () => planner.list(filter), placeholderData: (p) => p });
}

export function useWorkflowCount() {
  const { planner } = useServices();
  return useQuery({ queryKey: ["workflows", "count"], queryFn: () => planner.count() });
}

export function useWorkflow(id: string | undefined) {
  const { planner } = useServices();
  return useQuery({ queryKey: keys.workflow(id ?? ""), queryFn: () => planner.get(id!), enabled: !!id });
}

export function useSuggestions(workflowId: string, nodeId: string | null, version: string) {
  const { planner } = useServices();
  return useQuery({
    queryKey: [...keys.suggestions(workflowId, nodeId ?? ""), version],
    queryFn: () => planner.suggestions(workflowId, nodeId!),
    enabled: !!nodeId,
  });
}

/** Nach jeder Änderung an einem Kurs aufrufen (aktualisiert Listen, Karten, Verbindungen und Vorschläge). */
export function useInvalidatePlanner() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: keys.workflows });
}
