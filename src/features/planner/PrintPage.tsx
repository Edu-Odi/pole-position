import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import { useWorkflow } from "@/app/queries";
import { difficultyStyle } from "@/domain/difficulty";
import {
  COURSE_LEVEL_LABELS,
  CONNECTION_RATING_COLORS,
  CONNECTION_RATING_LABELS,
  branchInfo,
  buildLinearView,
  formatMinutes,
  type Workflow,
  type WorkflowConnection,
  type WorkflowNode,
} from "@/domain/workflow";

const nameOf = (n: WorkflowNode | undefined) => n?.figure?.name ?? n?.label ?? "?";

function Transition({ connection }: { connection: WorkflowConnection | null }) {
  const rating = connection?.rating ?? "unreviewed";
  const color = CONNECTION_RATING_COLORS[rating];
  const details = connection
    ? [connection.description, connection.prerequisites && `Voraussetzungen: ${connection.prerequisites}`, connection.technicalNotes && `Technik: ${connection.technicalNotes}`, connection.alternativeNotes && `Alternativen: ${connection.alternativeNotes}`].filter(Boolean)
    : [];
  return (
    <div className="ml-10 flex items-start gap-2 border-l-2 py-1 pl-3 text-xs break-inside-avoid" style={{ borderColor: color }}>
      <span className="font-semibold whitespace-nowrap" style={{ color }}>
        ↓ {CONNECTION_RATING_LABELS[rating]}
      </span>
      {details.length > 0 && <span className="text-neutral-700">{details.join(" · ")}</span>}
    </div>
  );
}

function CardRow({ node, index, children }: { node: WorkflowNode; index: number; children?: React.ReactNode }) {
  const f = node.figure;
  const color = f ? difficultyStyle(f.difficulty).color : "#7c3aed";
  return (
    <div className="break-inside-avoid">
      <div className="flex items-baseline gap-3 border-b border-neutral-200 py-1.5">
        <span className="w-7 text-right text-sm text-neutral-500 tabular-nums">{index}.</span>
        <span className="flex-1">
          <span className="font-semibold">{nameOf(node)}</span>
          {f && (
            <span className="ml-2 text-xs font-semibold" style={{ color }}>
              Level {f.difficulty}
            </span>
          )}
          {f?.primaryCategory && <span className="ml-2 text-xs text-neutral-500">{f.primaryCategory.name}</span>}
          {!f && <span className="ml-2 text-xs text-neutral-500">Freie Karte</span>}
          {node.notes && <span className="mt-0.5 block text-xs text-neutral-600">{node.notes}</span>}
        </span>
        <span className="text-sm whitespace-nowrap tabular-nums">{node.durationMin ?? 0} min</span>
      </div>
      {children}
    </div>
  );
}

function Sheet({ workflow }: { workflow: Workflow }) {
  const view = useMemo(() => buildLinearView(workflow), [workflow]);
  const byId = new Map(workflow.nodes.map((n) => [n.id, n]));
  const mainIndex = new Map(view.mainPath.map((n, i) => [n.id, i]));
  let counter = 0;

  return (
    <article className="mx-auto max-w-[820px] bg-white p-10 text-black shadow-xl print:max-w-none print:p-0 print:shadow-none" data-testid="print-sheet">
      <header className="mb-5 border-b-2 border-violet-600 pb-3">
        <p className="text-xs tracking-widest text-violet-700 uppercase">pole-position · Kursplan</p>
        <h1 className="text-3xl font-bold">{workflow.name}</h1>
        <p className="mt-1 text-sm text-neutral-700">
          {COURSE_LEVEL_LABELS[workflow.courseLevel]} · Gesamtdauer <strong>{formatMinutes(view.totalDurationMin)}</strong>
          {workflow.estimatedDurationMin !== null && ` (Ziel ${formatMinutes(workflow.estimatedDurationMin)})`} · {view.mainPath.length} Karten
        </p>
        {workflow.goal && (
          <p className="mt-2 text-sm">
            <strong>Ziel:</strong> {workflow.goal}
          </p>
        )}
        {workflow.description && <p className="mt-1 text-sm text-neutral-700">{workflow.description}</p>}
      </header>

      {view.groups.map((g) => (
        <section key={g.section?.id ?? "none"} className="mb-5">
          {(g.section || view.groups.length > 1) && (
            <div className="mb-1 flex items-baseline justify-between border-b border-violet-300 pb-0.5 break-after-avoid">
              <h2 className="text-sm font-bold tracking-wide text-violet-800 uppercase">{g.section?.name ?? "Ohne Abschnitt"}</h2>
              <span className="text-xs text-neutral-600">
                {formatMinutes(g.durationMin)}
                {g.section?.plannedDurationMin != null && ` · Ziel ${formatMinutes(g.section.plannedDurationMin)}`}
              </span>
            </div>
          )}
          {g.section?.description && <p className="mb-1 text-xs text-neutral-600">{g.section.description}</p>}
          {g.section?.notes && <p className="mb-1 text-xs text-neutral-600 italic">{g.section.notes}</p>}
          {g.nodes.length === 0 && <p className="py-2 text-xs text-neutral-500">Keine Karten.</p>}
          {g.nodes.map((n, i) => {
            counter++;
            const next = g.nodes[i + 1] ?? null;
            const info = branchInfo(n, view.mainPath[(mainIndex.get(n.id) ?? -1) + 1] ?? null, workflow.connections);
            const toNextInGroup = next && info.toNext?.targetNodeId === next.id ? info.toNext : next ? (workflow.connections.find((c) => c.sourceNodeId === n.id && c.targetNodeId === next.id) ?? null) : undefined;
            return (
              <CardRow key={n.id} node={n} index={counter}>
                {next && <Transition connection={toNextInGroup ?? null} />}
                {info.others.length > 0 && (
                  <p className="ml-10 py-0.5 text-xs text-neutral-700">
                    Weitere Verbindungen:{" "}
                    {info.others.map((c, k) => (
                      <span key={c.id}>
                        {k > 0 && "; "}→ {nameOf(byId.get(c.targetNodeId))} (<span style={{ color: CONNECTION_RATING_COLORS[c.rating] }}>{CONNECTION_RATING_LABELS[c.rating]}</span>)
                        {c.description && ` – ${c.description}`}
                      </span>
                    ))}
                  </p>
                )}
              </CardRow>
            );
          })}
        </section>
      ))}

      {view.tray.length > 0 && (
        <section className="mb-5 break-inside-avoid">
          <h2 className="mb-1 border-b border-neutral-300 pb-0.5 text-sm font-bold tracking-wide text-neutral-700 uppercase">Alternativen und Nebenzweige (nicht im Ablauf)</h2>
          {view.tray.map((n) => (
            <div key={n.id} className="border-b border-neutral-200 py-1 text-sm">
              <span className="font-semibold">{nameOf(n)}</span>
              {n.figure && <span className="ml-2 text-xs text-neutral-500">Level {n.figure.difficulty}</span>}
              <span className="ml-2 text-xs text-neutral-600">
                {workflow.connections
                  .filter((c) => c.targetNodeId === n.id || c.sourceNodeId === n.id)
                  .map((c) => (c.targetNodeId === n.id ? `von ${nameOf(byId.get(c.sourceNodeId))}` : `→ ${nameOf(byId.get(c.targetNodeId))}`) + ` (${CONNECTION_RATING_LABELS[c.rating]})`)
                  .join("; ")}
              </span>
            </div>
          ))}
        </section>
      )}

      {workflow.notes && (
        <section className="mb-5 break-inside-avoid">
          <h2 className="mb-1 text-sm font-bold tracking-wide text-neutral-700 uppercase">Notizen</h2>
          <p className="text-sm whitespace-pre-wrap">{workflow.notes}</p>
        </section>
      )}

      <footer className="mt-6 border-t border-neutral-300 pt-2 text-[11px] text-neutral-500">
        Erstellt mit pole-position am {new Date().toLocaleDateString("de-DE", { dateStyle: "long" })}. Planungshilfe – die Bewertung und Freigabe von Figuren und Kombinationen liegt bei der Trainerin; es werden keine Sicherheitsgarantien gegeben.
      </footer>
    </article>
  );
}

/** Druckansicht eines Kurses. „Drucken / Als PDF speichern“ öffnet den Druckdialog (dort „Als PDF speichern“ wählen). */
export default function PrintPage() {
  const { id } = useParams();
  const { data: workflow, isLoading } = useWorkflow(id);

  return (
    <div className="min-h-full bg-neutral-300 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[820px] items-center gap-3 print:hidden">
        <Link to={`/planner/${id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-sm text-black shadow hover:bg-neutral-100">
          <ArrowLeft className="size-4" /> Zurück zum Kurs
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-1.5 text-sm font-semibold text-white shadow hover:bg-violet-500"
        >
          <Printer className="size-4" /> Drucken / Als PDF speichern
        </button>
      </div>
      {isLoading && <p className="text-center text-neutral-700">Lade Kurs …</p>}
      {!isLoading && !workflow && <p className="text-center text-neutral-700">Kurs nicht gefunden.</p>}
      {workflow && <Sheet workflow={workflow} />}
    </div>
  );
}
