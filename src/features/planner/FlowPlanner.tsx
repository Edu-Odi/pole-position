import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type OnNodesChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Clock, StickyNote } from "lucide-react";
import { CategoryChip } from "@/components/CategoryChip";
import { FigureImage } from "@/components/FigureImage";
import { DifficultyBadge } from "@/components/difficulty";
import { difficultyStyle } from "@/domain/difficulty";
import {
  CONNECTION_RATINGS,
  CONNECTION_RATING_COLORS,
  CONNECTION_RATING_LABELS,
  autoLayout,
  buildLinearView,
  type Workflow,
  type WorkflowNode,
} from "@/domain/workflow";
import { cn } from "@/lib/utils";
import type { PlannerActions } from "./actions";
import { FLOW_DRAG_TYPE, FigurePalette } from "./FigurePalette";

type FlowNodeData = { node: WorkflowNode; order: number | null } & Record<string, unknown>;
type FlowNode = Node<FlowNodeData, "card">;

const handleClass = "!size-3 !border-2 !border-background !bg-primary opacity-0 transition-opacity group-hover/node:opacity-100";

function CardNode({ data, selected }: NodeProps<FlowNode>) {
  const { node, order } = data;
  const f = node.figure;
  const color = f ? difficultyStyle(f.difficulty).color : "#a78bfa";
  return (
    <div
      className={cn("group/node w-60 rounded-xl border bg-card shadow-lg transition-shadow", selected ? "border-primary shadow-[0_0_0_2px_var(--primary)]" : "border-border")}
      style={{ borderLeft: `4px solid ${color}` }}
      data-testid="flow-card"
      data-node-id={node.id}
    >
      <Handle id="top" type="source" position={Position.Top} className={handleClass} />
      <Handle id="left" type="source" position={Position.Left} className={handleClass} />
      <Handle id="right" type="source" position={Position.Right} className={handleClass} />
      <Handle id="bottom" type="source" position={Position.Bottom} className={handleClass} />
      <div className="flex items-center gap-2.5 p-2.5">
        {f ? (
          <FigureImage path={f.thumbPath} type={f.figureType} level={f.difficulty} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
        ) : (
          <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-accent text-primary">
            <StickyNote className="size-6" />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate text-sm font-semibold" title={f?.name ?? node.label}>
            {f?.name ?? node.label}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            {f && <DifficultyBadge level={f.difficulty} className="px-1.5 py-0 text-[11px]" />}
            {f?.primaryCategory && <CategoryChip category={f.primaryCategory} className="px-1.5 py-0 text-[11px]" />}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-border/60 px-2.5 py-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3" /> {node.durationMin ?? 0} min
        </span>
        <span>{order !== null ? `Ablauf #${order + 1}` : "Nebenzweig"}</span>
      </div>
    </div>
  );
}

const nodeTypes = { card: CardNode };

interface FlowProps {
  workflow: Workflow;
  actions: PlannerActions;
  selectedNodeId: string | null;
  selectedConnectionId: string | null;
  onSelectNode: (id: string | null) => void;
  onSelectConnection: (id: string | null) => void;
}

function sides(dx: number, dy: number): [string, string] {
  if (Math.abs(dy) >= Math.abs(dx)) return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];
  return dx >= 0 ? ["right", "left"] : ["left", "right"];
}

function FlowCanvas({ workflow, actions, selectedNodeId, selectedConnectionId, onSelectNode, onSelectConnection }: FlowProps) {
  const rf = useReactFlow();
  const attempted = useRef<string | null>(null);


  // Karten ohne Position bekommen einmalig eine gespeicherte Startposition
  useEffect(() => {
    const missing = workflow.nodes.some((n) => n.posX === null || n.posY === null);
    if (missing && attempted.current !== workflow.updatedAt + workflow.nodes.length) {
      attempted.current = workflow.updatedAt + workflow.nodes.length;
      void actions.ensureLayout();
    }
  }, [workflow, actions]);

  const order = useMemo(() => new Map(buildLinearView(workflow).mainPath.map((n, i) => [n.id, i])), [workflow]);
  const fallback = useMemo(() => autoLayout(workflow), [workflow]);

  const [nodes, setNodes] = useState<FlowNode[]>([]);
  useEffect(() => {
    setNodes(
      workflow.nodes.map((n) => ({
        id: n.id,
        type: "card",
        position: { x: n.posX ?? fallback.get(n.id)?.x ?? 0, y: n.posY ?? fallback.get(n.id)?.y ?? 0 },
        data: { node: n, order: order.get(n.id) ?? null },
        selected: n.id === selectedNodeId,
      })),
    );
  }, [workflow, order, fallback, selectedNodeId]);

  const edges = useMemo<Edge[]>(() => {
    const pos = new Map(nodes.map((n) => [n.id, n.position]));
    // Verbindungen, die Karten des Hauptpfads überspringen, laufen seitlich außen herum
    const skipsAhead = (c: { sourceNodeId: string; targetNodeId: string }) => {
      const a = order.get(c.sourceNodeId);
      const b = order.get(c.targetNodeId);
      return a !== undefined && b !== undefined && Math.abs(a - b) > 1;
    };
    return workflow.connections.flatMap((c) => {
      const s = pos.get(c.sourceNodeId);
      const t = pos.get(c.targetNodeId);
      if (!s || !t) return [];
      const [sourceHandle, targetHandle] = skipsAhead(c) ? ["right", "right"] : sides(t.x - s.x, t.y - s.y);
      const color = CONNECTION_RATING_COLORS[c.rating];
      const selected = c.id === selectedConnectionId;
      return [
        {
          id: c.id,
          source: c.sourceNodeId,
          target: c.targetNodeId,
          sourceHandle,
          targetHandle,
          selected,
          label: c.rating === "unreviewed" ? undefined : CONNECTION_RATING_LABELS[c.rating],
          labelStyle: { fill: color, fontSize: 11, fontWeight: 600 },
          labelBgStyle: { fill: "#0d0a14", fillOpacity: 0.85 },
          style: { stroke: color, strokeWidth: selected ? 4 : 2.5, strokeDasharray: c.rating === "unreviewed" ? "6 4" : undefined },
          markerEnd: { type: MarkerType.ArrowClosed, color, width: 18, height: 18 },
          interactionWidth: 24,
          data: { rating: c.rating },
          ariaLabel: `Verbindung ${CONNECTION_RATING_LABELS[c.rating]}`,
        } satisfies Edge,
      ];
    });
  }, [workflow.connections, nodes, selectedConnectionId, order]);

  const onNodesChange = useCallback<OnNodesChange<FlowNode>>((changes) => setNodes((ns) => changes.applyTo(ns)), []);

  const onConnect = useCallback(
    async (c: Connection) => {
      if (!c.source || !c.target) return;
      const id = await actions.connect(c.source, c.target);
      if (id) {
        onSelectNode(null);
        onSelectConnection(id);
      }
    },
    [actions, onSelectNode, onSelectConnection],
  );

  const onDrop = (e: React.DragEvent) => {
    const figureId = e.dataTransfer.getData(FLOW_DRAG_TYPE);
    if (!figureId) return;
    e.preventDefault();
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    void actions.addFigure(figureId, { placement: { type: "tray" }, posX: Math.round(p.x - 120), posY: Math.round(p.y - 40) });
  };

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of workflow.nodes) if (n.figureId) m.set(n.figureId, (m.get(n.figureId) ?? 0) + 1);
    return m;
  }, [workflow]);

  return (
    <>
      <FigurePalette mode="flow" counts={counts} onAdd={(figureId) => void actions.addFigure(figureId, { placement: { type: "tray" } })} />
      <div
        className="relative min-w-0 flex-1"
        data-testid="flow-canvas"
        onDragOver={(e) => e.dataTransfer.types.includes(FLOW_DRAG_TYPE) && e.preventDefault()}
        onDrop={onDrop}
      >
        {/* Erst mounten, wenn die Karten da sind: dann passt `fitView` beim ersten Anzeigen alle Karten ein */}
        {(nodes.length > 0 || workflow.nodes.length === 0) && (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
          onNodesChange={onNodesChange}
          onNodeClick={(_, n) => {
            onSelectConnection(null);
            onSelectNode(n.id);
          }}
          onEdgeClick={(_, e) => {
            onSelectNode(null);
            onSelectConnection(e.id);
          }}
          onPaneClick={() => {
            onSelectNode(null);
            onSelectConnection(null);
          }}
          onNodeDragStop={(_, __, dragged) =>
            void actions.savePositions(dragged.map((d) => ({ id: d.id, x: Math.round(d.position.x), y: Math.round(d.position.y) })))
          }
          onConnect={onConnect}
          onReconnect={(old, c) => {
            if (c.source && c.target) void actions.reconnect(old.id, c.source, c.target);
          }}
          connectionMode={ConnectionMode.Loose}
          connectionRadius={80}
          deleteKeyCode={null}
          minZoom={0.2}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={24} color="rgba(167,139,250,0.18)" />
          <Controls showInteractive={false} />
          <Panel position="bottom-center" className="rounded-lg border border-border bg-card/90 px-3 py-1.5 text-xs">
            <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1" aria-label="Legende der Verbindungen">
              {CONNECTION_RATINGS.map((r) => (
                <li key={r} className="flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded" style={{ backgroundColor: CONNECTION_RATING_COLORS[r] }} />
                  {CONNECTION_RATING_LABELS[r]}
                </li>
              ))}
            </ul>
          </Panel>
        </ReactFlow>
        )}
      </div>
    </>
  );
}

export function FlowWorkspace(props: FlowProps) {
  return (
    <ReactFlowProvider>
      <FlowCanvas {...props} />
    </ReactFlowProvider>
  );
}
