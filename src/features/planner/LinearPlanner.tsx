import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, Clock, GripVertical, Pencil, Plus, StickyNote, Trash2, X } from "lucide-react";
import { CategoryChip } from "@/components/CategoryChip";
import { FigureImage } from "@/components/FigureImage";
import { DifficultyBadge } from "@/components/difficulty";
import { Field } from "@/components/editor-fields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { difficultyStyle } from "@/domain/difficulty";
import type { FigureSummary } from "@/domain/types";
import {
  CONNECTION_RATING_COLORS,
  CONNECTION_RATING_LABELS,
  branchInfo,
  buildLinearView,
  formatMinutes,
  type LinearGroup,
  type Workflow,
  type WorkflowConnection,
  type WorkflowNode,
  type WorkflowSection,
} from "@/domain/workflow";
import { cn } from "@/lib/utils";
import type { PlannerActions } from "./actions";
import { ConnectionForm, EMPTY_CONNECTION, RatingDot } from "./ConnectionForm";
import { FigurePalette, PaletteGhost } from "./FigurePalette";

const TRAY = "c:tray";
const containerKey = (g: LinearGroup) => `c:${g.section?.id ?? "none"}`;
const sectionOfKey = (key: string) => (key === "c:none" ? null : key.slice(2));

interface LinearProps {
  workflow: Workflow;
  actions: PlannerActions;
  selectedNodeId: string | null;
  onSelectNode: (id: string | null) => void;
  onRemoveNode: (node: WorkflowNode) => void;
  onDeleteSection: (section: WorkflowSection) => void;
  onDeleteConnection: (connection: WorkflowConnection) => void;
}

// ---- Karten ---------------------------------------------------------------------------------

function DurationInput({ node, actions }: { node: WorkflowNode; actions: PlannerActions }) {
  const [value, setValue] = useState(node.durationMin?.toString() ?? "");
  useEffect(() => setValue(node.durationMin?.toString() ?? ""), [node.durationMin]);
  const commit = () => {
    const t = value.trim();
    const n = t === "" ? null : Number(t);
    if (n !== null && !Number.isFinite(n)) return setValue(node.durationMin?.toString() ?? "");
    if (n !== node.durationMin) void actions.updateNode(node.id, { durationMin: n });
  };
  return (
    <label className="flex items-center gap-1 text-xs text-muted-foreground" onPointerDown={(e) => e.stopPropagation()}>
      <Clock className="size-3.5" />
      <input
        inputMode="numeric"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        aria-label={`Dauer in Minuten für ${node.figure?.name ?? node.label}`}
        className="h-7 w-12 rounded-md border border-input bg-transparent px-1.5 text-center text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      />
      min
    </label>
  );
}

function CardBody({
  node,
  selected,
  actions,
  handle,
  branches,
  onOpenConnection,
  onSelect,
  onRemove,
}: {
  node: WorkflowNode;
  selected: boolean;
  actions: PlannerActions;
  handle?: React.ReactNode;
  branches?: Array<{ connection: WorkflowConnection; targetName: string }>;
  onOpenConnection?: (c: WorkflowConnection) => void;
  onSelect?: () => void;
  onRemove?: () => void;
}) {
  const f = node.figure;
  const color = f ? difficultyStyle(f.difficulty).color : "#a78bfa";
  return (
    <div
      className={cn("rounded-xl border bg-card/80 transition-colors", selected ? "border-primary shadow-[0_0_0_1px_var(--primary)]" : "border-border hover:border-primary/40")}
      style={{ borderLeft: `4px solid ${color}` }}
      data-testid="plan-card"
      data-node-id={node.id}
    >
      <div className="flex items-center gap-3 p-2.5">
        {handle}
        <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={`Karte ${f?.name ?? node.label} auswählen`} aria-pressed={selected}>
          {f ? (
            <FigureImage path={f.thumbPath} type={f.figureType} level={f.difficulty} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
          ) : (
            <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-accent text-primary">
              <StickyNote className="size-5" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{f?.name ?? node.label}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
              {f && <DifficultyBadge level={f.difficulty} />}
              {f?.primaryCategory && <CategoryChip category={f.primaryCategory} />}
              {!f && <span className="text-xs text-muted-foreground">Freie Karte</span>}
            </span>
          </span>
        </button>
        <DurationInput node={node} actions={actions} />
        {onRemove && (
          <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} onPointerDown={(e) => e.stopPropagation()} aria-label={`${f?.name ?? node.label} entfernen`}>
            <X />
          </Button>
        )}
      </div>
      {node.notes && <p className="border-t border-border/60 px-3 py-1.5 text-xs text-muted-foreground">{node.notes}</p>}
      {branches && branches.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 px-3 py-1.5 text-xs text-muted-foreground">
          <span>Weitere Verbindungen:</span>
          {branches.map(({ connection, targetName }) => (
            <button
              key={connection.id}
              type="button"
              onClick={() => onOpenConnection?.(connection)}
              onPointerDown={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 hover:bg-accent"
              title={`${CONNECTION_RATING_LABELS[connection.rating]} – Übergang bearbeiten`}
            >
              <RatingDot rating={connection.rating} /> → {targetName}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SortableCard(props: Omit<React.ComponentProps<typeof CardBody>, "handle"> & { id: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.id });
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 };
  return (
    <li ref={setNodeRef} style={style} className="list-none">
      <CardBody
        {...props}
        handle={
          <button type="button" {...attributes} {...listeners} className="cursor-grab touch-none rounded-md p-1 text-muted-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={`${props.node.figure?.name ?? props.node.label} verschieben`}>
            <GripVertical className="size-4" />
          </button>
        }
      />
    </li>
  );
}

/** Übergang zwischen zwei aufeinanderfolgenden Karten; Klick bewertet ihn. */
function TransitionChip({ connection, onOpen }: { connection: WorkflowConnection | null; onOpen: () => void }) {
  const rating = connection?.rating ?? "unreviewed";
  const color = CONNECTION_RATING_COLORS[rating];
  return (
    <li className="flex items-center justify-center py-0.5" aria-label="Übergang">
      <button
        type="button"
        onClick={onOpen}
        data-testid="transition-chip"
        data-rating={rating}
        className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
        style={{ borderColor: `${color}77`, color }}
      >
        <ArrowDown className="size-3" />
        {CONNECTION_RATING_LABELS[rating]}
        {!connection && <span className="text-muted-foreground">· bewerten</span>}
      </button>
    </li>
  );
}

function Container({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <ul ref={setNodeRef} className={cn("min-h-16 space-y-0.5 rounded-xl p-1 transition-colors", isOver && "bg-primary/10", className)}>
      {children}
    </ul>
  );
}

// ---- Abschnitte -----------------------------------------------------------------------------

function SectionDialog({ section, onClose, actions }: { section: WorkflowSection | null; onClose: () => void; actions: PlannerActions }) {
  const [form, setForm] = useState({ name: "", description: "", notes: "", planned: "" });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (section) setForm({ name: section.name, description: section.description, notes: section.notes, planned: section.plannedDurationMin?.toString() ?? "" });
    setError(null);
  }, [section]);
  return (
    <Dialog open={!!section} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!section) return;
            const t = form.planned.trim();
            const planned = t === "" ? null : Number(t);
            if (planned !== null && !Number.isFinite(planned)) return setError("Bitte die Dauer in Minuten als Zahl angeben");
            if (!form.name.trim()) return setError("Bitte einen Namen eingeben");
            const ok = await actions.updateSection(section.id, { name: form.name, description: form.description, notes: form.notes, plannedDurationMin: planned });
            if (ok) onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle>Abschnitt bearbeiten</DialogTitle>
            <DialogDescription>Die tatsächliche Dauer ergibt sich aus den Karten im Abschnitt.</DialogDescription>
          </DialogHeader>
          <Field label="Name *" htmlFor="sec-name">
            <Input id="sec-name" value={form.name} autoFocus onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Geschätzte Dauer (Minuten)" htmlFor="sec-planned">
            <Input id="sec-planned" inputMode="numeric" value={form.planned} onChange={(e) => setForm({ ...form, planned: e.target.value })} className="w-32" />
          </Field>
          <Field label="Beschreibung" htmlFor="sec-desc">
            <Textarea id="sec-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Notizen" htmlFor="sec-notes">
            <Textarea id="sec-notes" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Abbrechen
            </Button>
            <Button type="submit">Speichern</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- Linear Planner -------------------------------------------------------------------------

export function LinearWorkspace({ workflow, actions, selectedNodeId, onSelectNode, onRemoveNode, onDeleteSection, onDeleteConnection }: LinearProps) {
  const view = useMemo(() => buildLinearView(workflow), [workflow]);
  const nodesById = useMemo(() => new Map(workflow.nodes.map((n) => [n.id, n])), [workflow]);

  const serverItems = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const g of view.groups) out[containerKey(g)] = g.nodes.map((n) => n.id);
    out[TRAY] = view.tray.map((n) => n.id);
    return out;
  }, [view]);

  const [items, setItems] = useState(serverItems);
  const [active, setActive] = useState<{ id: string; kind: "node" | "lib"; figure?: FigureSummary } | null>(null);
  useEffect(() => {
    if (!active) setItems(serverItems);
  }, [serverItems, active]);

  const [pair, setPair] = useState<{ sourceId: string; targetId: string } | null>(null);
  const [editingSection, setEditingSection] = useState<WorkflowSection | null>(null);
  const [newSection, setNewSection] = useState("");
  const [newNote, setNewNote] = useState("");

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of workflow.nodes) if (n.figureId) m.set(n.figureId, (m.get(n.figureId) ?? 0) + 1);
    return m;
  }, [workflow]);

  const findContainer = (id: string, source = items) => (id in source ? id : Object.keys(source).find((k) => source[k]!.includes(id)));

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    setActive(id.startsWith("lib:") ? { id, kind: "lib", figure: e.active.data.current?.figure as FigureSummary } : { id, kind: "node" });
  };

  const onDragOver = ({ active: a, over }: DragOverEvent) => {
    if (!over || String(a.id).startsWith("lib:")) return;
    const from = findContainer(String(a.id));
    const to = findContainer(String(over.id));
    if (!from || !to || from === to) return;
    setItems((prev) => {
      const overItems = prev[to]!;
      const overIndex = overItems.indexOf(String(over.id));
      const isBelow = !!a.rect.current.translated && a.rect.current.translated.top > over.rect.top + over.rect.height;
      const index = String(over.id) in prev || overIndex < 0 ? overItems.length : overIndex + (isBelow ? 1 : 0);
      return {
        ...prev,
        [from]: prev[from]!.filter((i) => i !== String(a.id)),
        [to]: [...overItems.slice(0, index), String(a.id), ...overItems.slice(index)],
      };
    });
  };

  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    const id = String(a.id);
    setActive(null);

    if (id.startsWith("lib:")) {
      if (!over) return;
      const target = findContainer(String(over.id), serverItems);
      if (!target) return;
      const index = String(over.id) in serverItems ? serverItems[target]!.length : serverItems[target]!.indexOf(String(over.id));
      const figureId = String(a.data.current?.figureId);
      void actions.addFigure(figureId, { placement: target === TRAY ? { type: "tray" } : { type: "index", sectionId: sectionOfKey(target), index } });
      return;
    }

    if (!over) {
      setItems(serverItems);
      return;
    }
    const from = findContainer(id);
    const to = findContainer(String(over.id));
    let next = items;
    if (from && to && from === to) {
      const oldIndex = items[from]!.indexOf(id);
      const newIndex = items[to]!.indexOf(String(over.id));
      if (newIndex >= 0 && oldIndex !== newIndex) next = { ...items, [from]: arrayMove(items[from]!, oldIndex, newIndex) };
    }
    setItems(next);
    if (JSON.stringify(next) === JSON.stringify(serverItems)) return;
    void actions.applyLinear(
      view.groups.map((g) => ({ sectionId: g.section?.id ?? null, nodeIds: next[containerKey(g)] ?? [] })),
      next[TRAY] ?? [],
    );
  };

  const sectionsSorted = [...workflow.sections].sort((a, b) => a.position - b.position);
  const moveSection = (id: string, delta: number) => {
    const ids = sectionsSorted.map((s) => s.id);
    const i = ids.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void actions.reorderSections(ids);
  };

  const pairConnection = pair ? (workflow.connections.find((c) => c.sourceNodeId === pair.sourceId && c.targetNodeId === pair.targetId) ?? null) : null;
  const nameOf = (id: string) => nodesById.get(id)?.figure?.name ?? nodesById.get(id)?.label ?? "?";
  const mainIndex = new Map(view.mainPath.map((n, i) => [n.id, i]));

  const renderCards = (nodeIds: string[], inMain: boolean) => {
    const out: React.ReactNode[] = [];
    nodeIds.forEach((nid, i) => {
      const node = nodesById.get(nid);
      if (!node) return;
      const nextNode = inMain ? view.mainPath[(mainIndex.get(nid) ?? -1) + 1] : undefined;
      const info = branchInfo(node, nextNode ?? null, workflow.connections);
      const branches = info.others.map((c) => ({ connection: c, targetName: nameOf(c.targetNodeId) }));
      out.push(
        <SortableCard
          key={nid}
          id={nid}
          node={node}
          selected={selectedNodeId === nid}
          actions={actions}
          branches={branches}
          onOpenConnection={(c) => setPair({ sourceId: c.sourceNodeId, targetId: c.targetNodeId })}
          onSelect={() => onSelectNode(nid)}
          onRemove={() => onRemoveNode(node)}
        />,
      );
      const following = nodeIds[i + 1];
      if (inMain && following) {
        out.push(<TransitionChip key={`t-${nid}`} connection={info.toNext && info.toNext.targetNodeId === following ? info.toNext : (workflow.connections.find((c) => c.sourceNodeId === nid && c.targetNodeId === following) ?? null)} onOpen={() => setPair({ sourceId: nid, targetId: following })} />);
      }
    });
    return out;
  };

  const planned = workflow.estimatedDurationMin;
  const total = view.totalDurationMin;
  const selectedNode = selectedNodeId ? nodesById.get(selectedNodeId) : undefined;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { setActive(null); setItems(serverItems); }}>
      <FigurePalette mode="linear" counts={counts} onAdd={(figureId) => void actions.addFigure(figureId, selectedNode && selectedNode.seq !== null ? { placement: { type: "after", nodeId: selectedNode.id } } : undefined)} />

      <div className="min-w-0 flex-1 overflow-y-auto" data-testid="linear-planner">
        <div className="mx-auto max-w-3xl space-y-5 p-5">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card/60 px-4 py-2.5">
            <Clock className="size-4 text-primary" />
            <span className="text-sm">
              Gesamtdauer: <strong data-testid="total-duration">{formatMinutes(total)}</strong>
              {planned !== null && (
                <span className="text-muted-foreground">
                  {" "}
                  · Ziel {formatMinutes(planned)} ({total === planned ? "passt genau" : total < planned ? `${formatMinutes(planned - total)} frei` : `${formatMinutes(total - planned)} zu viel`})
                </span>
              )}
            </span>
            <span className="ml-auto text-xs text-muted-foreground">{view.mainPath.length} Karten im Ablauf</span>
          </div>

          {view.groups.map((g) => {
            const key = containerKey(g);
            const ids = items[key] ?? [];
            const section = g.section;
            const sectionIdx = section ? sectionsSorted.findIndex((s) => s.id === section.id) : -1;
            const duration = ids.reduce((s, nid) => s + (nodesById.get(nid)?.durationMin ?? 0), 0);
            return (
              <section key={key} className="space-y-1.5" aria-label={section?.name ?? "Ohne Abschnitt"} data-testid="plan-section">
                <header className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold tracking-wide uppercase text-primary">{section?.name ?? "Ohne Abschnitt"}</h3>
                  <span className="text-xs text-muted-foreground">
                    {formatMinutes(duration)}
                    {section?.plannedDurationMin != null && ` / Ziel ${formatMinutes(section.plannedDurationMin)}`}
                  </span>
                  {section && (
                    <span className="ml-auto flex items-center">
                      <Button variant="ghost" size="icon-xs" aria-label={`Abschnitt ${section.name} nach oben`} disabled={sectionIdx <= 0} onClick={() => moveSection(section.id, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button variant="ghost" size="icon-xs" aria-label={`Abschnitt ${section.name} nach unten`} disabled={sectionIdx >= sectionsSorted.length - 1} onClick={() => moveSection(section.id, 1)}>
                        <ArrowDown />
                      </Button>
                      <Button variant="ghost" size="icon-xs" aria-label={`Abschnitt ${section.name} bearbeiten`} onClick={() => setEditingSection(section)}>
                        <Pencil />
                      </Button>
                      <Button variant="ghost" size="icon-xs" aria-label={`Abschnitt ${section.name} löschen`} onClick={() => onDeleteSection(section)}>
                        <Trash2 />
                      </Button>
                    </span>
                  )}
                </header>
                {section?.description && <p className="text-xs text-muted-foreground">{section.description}</p>}
                <SortableContext id={key} items={ids} strategy={verticalListSortingStrategy}>
                  <Container id={key} className="border border-dashed border-border/60">
                    {renderCards(ids, true)}
                    {ids.length === 0 && <li className="list-none px-3 py-4 text-center text-sm text-muted-foreground">Ziehe Figuren hierher.</li>}
                  </Container>
                </SortableContext>
              </section>
            );
          })}

          <div className="flex flex-wrap items-center gap-2">
            <form
              className="flex items-center gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newSection.trim()) return;
                const ok = await actions.addSection(newSection);
                if (ok !== undefined) setNewSection("");
              }}
            >
              <Input value={newSection} onChange={(e) => setNewSection(e.target.value)} placeholder="Neuer Abschnitt (z. B. Warm-up)" aria-label="Name des neuen Abschnitts" className="h-8 w-60" />
              <Button type="submit" variant="outline" size="sm">
                <Plus /> Abschnitt
              </Button>
            </form>
            <form
              className="flex items-center gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newNote.trim()) return;
                const ok = await actions.addNote(newNote);
                if (ok !== undefined) setNewNote("");
              }}
            >
              <Input value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="Freie Karte (z. B. Stretching)" aria-label="Text der neuen freien Karte" className="h-8 w-60" />
              <Button type="submit" variant="outline" size="sm">
                <StickyNote /> Karte
              </Button>
            </form>
          </div>

          <section className="space-y-1.5" aria-label="Nicht im Hauptpfad" data-testid="plan-tray">
            <header>
              <h3 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">Nicht im Hauptpfad ({(items[TRAY] ?? []).length})</h3>
              <p className="text-xs text-muted-foreground">Alternativen und Verzweigungen aus dem Visual Flow. Sie zählen nicht zur Gesamtdauer; ziehe eine Karte in den Ablauf, um sie einzuordnen.</p>
            </header>
            <SortableContext id={TRAY} items={items[TRAY] ?? []} strategy={verticalListSortingStrategy}>
              <Container id={TRAY} className="border border-dashed border-border/40">
                {renderCards(items[TRAY] ?? [], false)}
                {(items[TRAY] ?? []).length === 0 && <li className="list-none px-3 py-3 text-center text-xs text-muted-foreground">Keine Nebenkarten.</li>}
              </Container>
            </SortableContext>
          </section>
        </div>
      </div>

      <DragOverlay>
        {active?.kind === "lib" ? <PaletteGhost figure={active.figure} /> : active ? <CardBody node={nodesById.get(active.id)!} selected={false} actions={actions} /> : null}
      </DragOverlay>

      <Dialog open={!!pair} onOpenChange={(o) => !o && setPair(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Übergang bewerten</DialogTitle>
            <DialogDescription>Die Verbindung gilt im Linear Planner und im Visual Flow.</DialogDescription>
          </DialogHeader>
          {pair && (
            <ConnectionForm
              key={`${pair.sourceId}-${pair.targetId}`}
              sourceName={nameOf(pair.sourceId)}
              targetName={nameOf(pair.targetId)}
              initial={pairConnection ? { rating: pairConnection.rating, description: pairConnection.description, prerequisites: pairConnection.prerequisites, technicalNotes: pairConnection.technicalNotes, alternativeNotes: pairConnection.alternativeNotes } : EMPTY_CONNECTION}
              exists={!!pairConnection}
              onSave={async (input) => {
                await actions.setConnection(pair.sourceId, pair.targetId, input);
                setPair(null);
              }}
              onDelete={pairConnection ? () => { onDeleteConnection(pairConnection); setPair(null); } : undefined}
            />
          )}
        </DialogContent>
      </Dialog>

      <SectionDialog section={editingSection} onClose={() => setEditingSection(null)} actions={actions} />
    </DndContext>
  );
}
