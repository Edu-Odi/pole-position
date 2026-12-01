import type { CategoryRef, Difficulty, FigureType } from "./types";

export const COURSE_LEVELS = [
  "beginner",
  "beginner_intermediate",
  "intermediate",
  "intermediate_advanced",
  "advanced",
  "mixed",
] as const;
export type CourseLevel = (typeof COURSE_LEVELS)[number];

export const COURSE_LEVEL_LABELS: Record<CourseLevel, string> = {
  beginner: "Beginner",
  beginner_intermediate: "Beginner / Intermediate",
  intermediate: "Intermediate",
  intermediate_advanced: "Intermediate / Advanced",
  advanced: "Advanced",
  mixed: "Mixed Level",
};

/** Schwierigkeitsgrade (1–5), die zu einem Kurslevel passen. */
export const COURSE_LEVEL_RANGE: Record<CourseLevel, readonly [number, number]> = {
  beginner: [1, 2],
  beginner_intermediate: [1, 3],
  intermediate: [2, 3],
  intermediate_advanced: [2, 4],
  advanced: [3, 5],
  mixed: [1, 5],
};

export const CONNECTION_RATINGS = ["recommended", "possible", "not_recommended", "unreviewed"] as const;
export type ConnectionRating = (typeof CONNECTION_RATINGS)[number];

export const CONNECTION_RATING_LABELS: Record<ConnectionRating, string> = {
  recommended: "Empfohlen",
  possible: "Möglich",
  not_recommended: "Nicht empfohlen",
  unreviewed: "Ungeprüft",
};

export const CONNECTION_RATING_COLORS: Record<ConnectionRating, string> = {
  recommended: "#22c55e",
  possible: "#eab308",
  not_recommended: "#ef4444",
  unreviewed: "#94a3b8",
};

export const DEFAULT_NODE_DURATION_MIN = 5;

export interface WorkflowSection {
  id: string;
  name: string;
  description: string;
  notes: string;
  plannedDurationMin: number | null;
  position: number;
}

export interface NodeFigureInfo {
  id: string;
  name: string;
  difficulty: Difficulty;
  figureType: FigureType;
  thumbPath: string | null;
  primaryCategory: CategoryRef | null;
}

export interface WorkflowNode {
  id: string;
  kind: "figure" | "note";
  figureId: string | null;
  label: string;
  sectionId: string | null;
  /** Reihenfolge im Hauptpfad; `null` = nicht im Hauptpfad. */
  seq: number | null;
  durationMin: number | null;
  notes: string;
  posX: number | null;
  posY: number | null;
  figure: NodeFigureInfo | null;
}

export interface WorkflowConnection {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  rating: ConnectionRating;
  description: string;
  prerequisites: string;
  technicalNotes: string;
  alternativeNotes: string;
}

export interface WorkflowMeta {
  id: string;
  name: string;
  description: string;
  courseLevel: CourseLevel;
  estimatedDurationMin: number | null;
  goal: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowSummary extends WorkflowMeta {
  nodeCount: number;
  mainPathCount: number;
  totalDurationMin: number;
}

export interface Workflow extends WorkflowMeta {
  sections: WorkflowSection[];
  nodes: WorkflowNode[];
  connections: WorkflowConnection[];
}

export interface WorkflowMetaInput {
  name: string;
  description: string;
  courseLevel: CourseLevel;
  estimatedDurationMin: number | null;
  goal: string;
  notes: string;
}

export interface ConnectionInput {
  rating: ConnectionRating;
  description: string;
  prerequisites: string;
  technicalNotes: string;
  alternativeNotes: string;
}

export interface WorkflowFilter {
  query: string;
  level: CourseLevel | "all";
}

// ---- Abgeleitete Sicht: Linear Planner -----------------------------------------------------

export interface LinearGroup {
  section: WorkflowSection | null;
  nodes: WorkflowNode[];
  durationMin: number;
}

export interface LinearView {
  groups: LinearGroup[];
  /** Karten, die nicht im Hauptpfad liegen (z. B. Alternativen aus dem Visual Flow). */
  tray: WorkflowNode[];
  /** Hauptpfad in Anzeigereihenfolge. */
  mainPath: WorkflowNode[];
  totalDurationMin: number;
}

const nodeDuration = (n: WorkflowNode) => n.durationMin ?? 0;

/**
 * Der Hauptpfad wird nach Abschnitt (Position) und dann nach `seq` angezeigt. Karten ohne Abschnitt stehen
 * in einer ersten Gruppe ohne Abschnitt. Nichts wird ausgeblendet: Karten ohne `seq` landen im Fach `tray`.
 */
export function buildLinearView(wf: Pick<Workflow, "sections" | "nodes">): LinearView {
  const sections = [...wf.sections].sort((a, b) => a.position - b.position);
  const onPath = wf.nodes.filter((n) => n.seq !== null).sort((a, b) => a.seq! - b.seq! || a.id.localeCompare(b.id));
  const known = new Set(sections.map((s) => s.id));

  const groups: LinearGroup[] = [];
  const unsectioned = onPath.filter((n) => !n.sectionId || !known.has(n.sectionId));
  if (unsectioned.length > 0 || sections.length === 0) {
    groups.push({ section: null, nodes: unsectioned, durationMin: unsectioned.reduce((s, n) => s + nodeDuration(n), 0) });
  }
  for (const section of sections) {
    const nodes = onPath.filter((n) => n.sectionId === section.id);
    groups.push({ section, nodes, durationMin: nodes.reduce((s, n) => s + nodeDuration(n), 0) });
  }
  const mainPath = groups.flatMap((g) => g.nodes);
  const tray = wf.nodes
    .filter((n) => n.seq === null)
    .sort((a, b) => a.id.localeCompare(b.id));
  return { groups, tray, mainPath, totalDurationMin: mainPath.reduce((s, n) => s + nodeDuration(n), 0) };
}

export interface BranchInfo {
  /** Ausgehende Verbindungen, die nicht zur direkt folgenden Karte führen. */
  others: WorkflowConnection[];
  /** Verbindung zur direkt folgenden Karte (falls vorhanden). */
  toNext: WorkflowConnection | null;
}

export function branchInfo(node: WorkflowNode, next: WorkflowNode | null, connections: WorkflowConnection[]): BranchInfo {
  const out = connections.filter((c) => c.sourceNodeId === node.id);
  const toNext = next ? (out.find((c) => c.targetNodeId === next.id) ?? null) : null;
  return { others: out.filter((c) => c !== toNext), toNext };
}

/** Wenn `sourceId` die letzte Karte des Hauptpfads ist: Position und Abschnitt für eine daran anschließende neue Karte. */
export function appendSlotAfter(
  wf: Pick<Workflow, "sections" | "nodes">,
  sourceId: string,
): { seq: number; sectionId: string | null } | null {
  const source = wf.nodes.find((n) => n.id === sourceId);
  if (!source || source.seq === null) return null;
  const { mainPath } = buildLinearView(wf);
  const last = mainPath[mainPath.length - 1];
  if (!last || last.id !== source.id) return null;
  const maxSeq = Math.max(...wf.nodes.map((n) => n.seq ?? -1));
  return { seq: maxSeq + 1, sectionId: source.sectionId };
}

/** Hängt ein bestehender Knoten (noch nicht im Hauptpfad) an das Ende des Hauptpfads, wenn er von dessen letzter Karte aus verbunden wird. */
export function appendTarget(
  wf: Pick<Workflow, "sections" | "nodes">,
  sourceId: string,
  targetId: string,
): { seq: number; sectionId: string | null } | null {
  const target = wf.nodes.find((n) => n.id === targetId);
  if (!target || target.seq !== null) return null;
  return appendSlotAfter(wf, sourceId);
}

/** Startpositionen für Karten ohne gespeicherte Position (Hauptpfad untereinander, Nebenzweige daneben). */
export function autoLayout(wf: Pick<Workflow, "sections" | "nodes">): Map<string, { x: number; y: number }> {
  const view = buildLinearView(wf);
  const out = new Map<string, { x: number; y: number }>();
  view.mainPath.forEach((n, i) => {
    if (n.posX === null || n.posY === null) out.set(n.id, { x: 0, y: i * 190 });
  });
  view.tray.forEach((n, i) => {
    if (n.posX === null || n.posY === null) out.set(n.id, { x: 340 + (i % 2) * 300, y: Math.floor(i / 2) * 190 });
  });
  return out;
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
