import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, EyeOff, Info, Plus, Star, Trash2 } from "lucide-react";
import { useSuggestions } from "@/app/queries";
import { CategoryChip } from "@/components/CategoryChip";
import { DifficultyBadge } from "@/components/difficulty";
import { Field } from "@/components/editor-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SUGGESTION_TIER_LABELS, SUGGESTION_TIER_ORDER, type Suggestion, type SuggestionTier } from "@/domain/recommendation";
import type { Workflow, WorkflowConnection, WorkflowNode } from "@/domain/workflow";
import { useFigureActions } from "@/features/figures/actions";
import { cn } from "@/lib/utils";
import type { PlannerActions } from "./actions";
import { ConnectionForm } from "./ConnectionForm";

const TIER_STYLE: Record<SuggestionTier, { color: string; hint: string }> = {
  recommended: { color: "#22c55e", hint: "Von dir als Folgefigur hinterlegt" },
  maybe: { color: "#a78bfa", hint: "Vorschlag aus Kategorien, Tags und Level – nicht von dir bewertet" },
  check_prerequisites: { color: "#eab308", hint: "Benötigte Figuren fehlen im bisherigen Ablauf" },
  not_recommended: { color: "#ef4444", hint: "Von dir als nicht empfohlen hinterlegt" },
};

function ReasonIcon({ polarity }: { polarity: "positive" | "negative" | "neutral" }) {
  if (polarity === "positive") return <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />;
  if (polarity === "negative") return <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-rose-400" />;
  return <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />;
}

function SuggestionCard({
  item,
  onAdopt,
  onDismiss,
  onFavorite,
}: {
  item: Suggestion;
  onAdopt: () => void;
  onDismiss: () => void;
  onFavorite: () => void;
}) {
  const { figure } = item;
  const color = TIER_STYLE[item.tier].color;
  return (
    <li className="space-y-2 rounded-xl border border-border bg-card/70 p-3" style={{ borderLeft: `3px solid ${color}` }} data-tier={item.tier}>
      <div className="flex items-center gap-2">
        <Link to={`/figures/${figure.id}`} className="min-w-0 flex-1 truncate text-sm font-semibold hover:text-primary hover:underline" title="Figur in der Bibliothek öffnen">
          {figure.name}
        </Link>
        <DifficultyBadge level={figure.difficulty} />
      </div>
      {figure.primaryCategory && <CategoryChip category={figure.primaryCategory} />}
      <ul className="space-y-1">
        {item.reasons.map((r, i) => (
          <li key={`${r.code}-${i}`} className="flex gap-1.5 text-xs leading-4 text-muted-foreground">
            <ReasonIcon polarity={r.polarity} />
            <span>{r.text}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-1 pt-1">
        <Button size="xs" onClick={onAdopt} aria-label={`${figure.name} in den Kurs übernehmen`}>
          <Plus /> Übernehmen
        </Button>
        <Button size="xs" variant="ghost" onClick={onDismiss} aria-label={`${figure.name} ignorieren`}>
          <EyeOff /> Ignorieren
        </Button>
        <Button size="icon-xs" variant="ghost" className="ml-auto" onClick={onFavorite} aria-pressed={figure.isFavorite} aria-label={figure.isFavorite ? `${figure.name} aus Favoriten entfernen` : `${figure.name} als Favorit markieren`}>
          <Star className={cn(figure.isFavorite && "fill-amber-300 text-amber-300")} />
        </Button>
      </div>
    </li>
  );
}

function Suggestions({ workflow, node, mode, actions }: { workflow: Workflow; node: WorkflowNode; mode: "linear" | "flow"; actions: PlannerActions }) {
  const result = useSuggestions(workflow.id, node.id, workflow.updatedAt);
  const fav = useFigureActions();
  const data = result.data;
  if (!data) return result.isLoading ? <p className="text-sm text-muted-foreground">Berechne Vorschläge …</p> : null;

  const groups = SUGGESTION_TIER_ORDER.map((tier) => ({ tier, items: data.items.filter((i) => i.tier === tier) })).filter((g) => g.items.length > 0);

  return (
    <section className="space-y-3" aria-label="Vorschläge für Folgefiguren">
      <div>
        <h3 className="text-sm font-semibold">Vorschläge für Folgefiguren</h3>
        <p className="text-xs text-muted-foreground">Nur Figuren aus deiner Bibliothek. Die Bibliothek wird dadurch nicht verändert.</p>
      </div>
      {!data.hasRelationsForCurrent && (
        <p className="rounded-lg border border-amber-400/30 bg-amber-400/5 p-2.5 text-xs leading-4 text-amber-100">
          Für „{node.figure?.name}“ sind keine Folgefiguren hinterlegt. Die Vorschläge beruhen deshalb nur auf Kategorien, Tags und Level und gelten höchstens als „möglicherweise passend“.{" "}
          <Link to={`/figures/${node.figureId}/edit`} className="underline">
            Beziehungen pflegen
          </Link>
        </p>
      )}
      {groups.length === 0 && <p className="text-sm text-muted-foreground">Keine passenden Figuren gefunden.</p>}
      {groups.map(({ tier, items }) => (
        <div key={tier} className="space-y-2">
          <div>
            <h4 className="text-xs font-semibold tracking-wide uppercase" style={{ color: TIER_STYLE[tier].color }}>
              {SUGGESTION_TIER_LABELS[tier]} ({items.length})
            </h4>
            <p className="text-[11px] text-muted-foreground">{TIER_STYLE[tier].hint}</p>
          </div>
          <ul className="space-y-2">
            {items.map((item) => (
              <SuggestionCard
                key={item.figure.id}
                item={item}
                onAdopt={() => actions.adopt(node.id, item.figure.id, mode)}
                onDismiss={() => actions.dismiss(node.id, item.figure.id)}
                onFavorite={() => fav.toggleFavorite(item.figure.id, !item.figure.isFavorite)}
              />
            ))}
          </ul>
        </div>
      ))}
      {data.dismissedCount > 0 && (
        <Button variant="ghost" size="xs" onClick={() => actions.restoreDismissed(node.id)}>
          {data.dismissedCount} ausgeblendete Vorschläge wieder anzeigen
        </Button>
      )}
    </section>
  );
}

function NodeDetails({ node, actions, onRemove }: { node: WorkflowNode; actions: PlannerActions; onRemove: () => void }) {
  const [minutes, setMinutes] = useState(node.durationMin?.toString() ?? "");
  const [notes, setNotes] = useState(node.notes);
  const [label, setLabel] = useState(node.label);
  useEffect(() => setMinutes(node.durationMin?.toString() ?? ""), [node.durationMin, node.id]);
  useEffect(() => setNotes(node.notes), [node.notes, node.id]);
  useEffect(() => setLabel(node.label), [node.label, node.id]);

  const commitMinutes = () => {
    const t = minutes.trim();
    const value = t === "" ? null : Number(t);
    if (value !== null && !Number.isFinite(value)) return setMinutes(node.durationMin?.toString() ?? "");
    if (value !== node.durationMin) void actions.updateNode(node.id, { durationMin: value });
  };

  return (
    <section className="space-y-3" aria-label="Ausgewählte Karte">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{node.figure?.name ?? node.label}</h3>
          <p className="text-xs text-muted-foreground">{node.seq === null ? "Nicht im Hauptpfad (Nebenzweig)" : `Position ${node.seq + 1} im Ablauf`}</p>
        </div>
        {node.figure && <DifficultyBadge level={node.figure.difficulty} />}
      </div>
      {node.kind === "note" && (
        <Field label="Text" htmlFor="node-label">
          <Input id="node-label" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} onBlur={() => label.trim() && label !== node.label && actions.updateNode(node.id, { label })} />
        </Field>
      )}
      <Field label="Dauer (Minuten)" htmlFor="node-minutes">
        <Input
          id="node-minutes"
          inputMode="numeric"
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          onBlur={commitMinutes}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          className="w-28"
        />
      </Field>
      <Field label="Notizen zur Karte" htmlFor="node-notes">
        <Textarea id="node-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== node.notes && actions.updateNode(node.id, { notes })} />
      </Field>
      <Button variant="ghost" size="sm" onClick={onRemove}>
        <Trash2 /> Karte entfernen
      </Button>
    </section>
  );
}

/** Rechte Seitenleiste: Kartendetails, Vorschläge oder – im Visual Flow – die ausgewählte Verbindung. */
export function SidePanel({
  workflow,
  mode,
  selectedNodeId,
  selectedConnection,
  actions,
  onRemoveNode,
  onDeleteConnection,
}: {
  workflow: Workflow;
  mode: "linear" | "flow";
  selectedNodeId: string | null;
  selectedConnection: WorkflowConnection | null;
  actions: PlannerActions;
  onRemoveNode: (node: WorkflowNode) => void;
  onDeleteConnection: (connection: WorkflowConnection) => void;
}) {
  const node = selectedNodeId ? workflow.nodes.find((n) => n.id === selectedNodeId) : undefined;
  const nameOf = (id: string) => {
    const n = workflow.nodes.find((x) => x.id === id);
    return n?.figure?.name ?? n?.label ?? "?";
  };

  return (
    <aside className="w-72 shrink-0 space-y-5 overflow-y-auto border-l border-border bg-sidebar/50 p-4" aria-label="Details und Vorschläge">
      {selectedConnection ? (
        <section className="space-y-3" aria-label="Ausgewählte Verbindung">
          <h3 className="font-semibold">Verbindung</h3>
          <ConnectionForm
            key={selectedConnection.id}
            sourceName={nameOf(selectedConnection.sourceNodeId)}
            targetName={nameOf(selectedConnection.targetNodeId)}
            initial={{
              rating: selectedConnection.rating,
              description: selectedConnection.description,
              prerequisites: selectedConnection.prerequisites,
              technicalNotes: selectedConnection.technicalNotes,
              alternativeNotes: selectedConnection.alternativeNotes,
            }}
            exists
            onSave={(input) => actions.updateConnection(selectedConnection.id, input)}
            onDelete={() => onDeleteConnection(selectedConnection)}
          />
        </section>
      ) : node ? (
        <>
          <NodeDetails node={node} actions={actions} onRemove={() => onRemoveNode(node)} />
          {node.kind === "figure" && <Suggestions key={node.id} workflow={workflow} node={node} mode={mode} actions={actions} />}
        </>
      ) : (
        <div className="space-y-2 text-sm text-muted-foreground">
          <h3 className="font-semibold text-foreground">Details & Vorschläge</h3>
          <p>Wähle eine Karte aus, um Dauer und Notizen zu bearbeiten und passende Folgefiguren aus deiner Bibliothek vorgeschlagen zu bekommen.</p>
          {mode === "flow" && (
            <>
              <p>Verbinde Karten, indem du von einem Punkt am Kartenrand zu einer anderen Karte ziehst. Neue Verbindungen sind zunächst „ungeprüft“.</p>
              <p>Klicke auf eine Verbindung, um sie zu bewerten oder zu löschen. Das Ende einer Verbindung lässt sich auf eine andere Karte ziehen.</p>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
