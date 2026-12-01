import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { ArrowLeft, Clock, Layers, Printer, Target, TrendingUp } from "lucide-react";
import { keys, useWorkflow } from "@/app/queries";
import { useServices } from "@/app/services";
import { FigureImage } from "@/components/FigureImage";
import { difficultyStyle } from "@/domain/difficulty";
import type { Figure } from "@/domain/types";
import {
  COURSE_LEVEL_LABELS,
  CONNECTION_RATINGS,
  CONNECTION_RATING_COLORS,
  CONNECTION_RATING_LABELS,
  branchInfo,
  buildLinearView,
  formatMinutes,
  type Workflow,
  type WorkflowConnection,
  type WorkflowNode,
} from "@/domain/workflow";

type Variant = "trainer" | "participant";

const nameOf = (n: WorkflowNode | undefined) => n?.figure?.name ?? n?.label ?? "?";
const SECTION_COLORS = ["#7c3aed", "#c026d3", "#db2777", "#2563eb", "#0d9488", "#ea580c"];

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white/15 px-3 py-2 backdrop-blur-sm">
      <p className="flex items-center gap-1.5 text-[10px] tracking-wider text-white/80 uppercase">
        {icon} {label}
      </p>
      <p className="text-lg leading-tight font-bold">{value}</p>
    </div>
  );
}

function Timeline({ groups }: { groups: { name: string; minutes: number }[] }) {
  const shown = groups.filter((g) => g.minutes > 0);
  const total = shown.reduce((s, g) => s + g.minutes, 0);
  if (shown.length < 2 || total === 0) return null;
  return (
    <div className="mb-5 break-inside-avoid" aria-label="Zeitverlauf">
      <div className="flex h-7 overflow-hidden rounded-lg">
        {shown.map((g, i) => (
          <div
            key={`${g.name}-${i}`}
            className="flex items-center justify-center overflow-hidden px-1 text-[10px] font-semibold whitespace-nowrap text-white"
            style={{ flexGrow: Math.max(g.minutes, 1), flexBasis: 0, backgroundColor: SECTION_COLORS[i % SECTION_COLORS.length] }}
            title={`${g.name}: ${formatMinutes(g.minutes)}`}
          >
            {g.name} · {g.minutes} min
          </div>
        ))}
      </div>
    </div>
  );
}

function Legend() {
  return (
    <p className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-neutral-600">
      <span className="font-semibold">Übergänge:</span>
      {CONNECTION_RATINGS.map((r) => (
        <span key={r} className="inline-flex items-center gap-1">
          <span className="inline-block size-2.5 rounded-full" style={{ backgroundColor: CONNECTION_RATING_COLORS[r] }} />
          {CONNECTION_RATING_LABELS[r]}
        </span>
      ))}
    </p>
  );
}

function Transition({ connection }: { connection: WorkflowConnection | null }) {
  const rating = connection?.rating ?? "unreviewed";
  const color = CONNECTION_RATING_COLORS[rating];
  const details = connection
    ? [connection.description, connection.prerequisites && `Voraussetzungen: ${connection.prerequisites}`, connection.technicalNotes && `Technik: ${connection.technicalNotes}`, connection.alternativeNotes && `Alternativen: ${connection.alternativeNotes}`].filter(Boolean)
    : [];
  return (
    <div className="flex items-center gap-2 py-1.5 pl-6 text-xs break-inside-avoid">
      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold whitespace-nowrap" style={{ color, backgroundColor: `${color}22`, border: `1px solid ${color}` }}>
        ↓ {CONNECTION_RATING_LABELS[rating]}
      </span>
      {details.length > 0 && <span className="text-neutral-700">{details.join(" · ")}</span>}
    </div>
  );
}

function ListBox({ title, items, tone }: { title: string; items: string[]; tone: "do" | "dont" }) {
  const c = tone === "do" ? { bg: "#f0fdf4", border: "#22c55e", text: "#166534", mark: "✓" } : { bg: "#fef2f2", border: "#ef4444", text: "#991b1b", mark: "✗" };
  return (
    <div className="rounded-lg px-3 py-2" style={{ backgroundColor: c.bg, border: `1px solid ${c.border}55` }}>
      <p className="mb-0.5 text-[11px] font-bold tracking-wide uppercase" style={{ color: c.text }}>
        {title}
      </p>
      <ul className="space-y-0.5 text-xs text-neutral-800">
        {items.map((t) => (
          <li key={t} className="flex gap-1.5">
            <span className="font-bold" style={{ color: c.border }}>
              {c.mark}
            </span>
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FigureCard({ node, index, figure, variant }: { node: WorkflowNode; index: number; figure: Figure | null | undefined; variant: Variant }) {
  const f = node.figure;
  const color = f ? difficultyStyle(f.difficulty).color : "#7c3aed";
  const detailed = variant === "trainer";
  const hasDosDonts = detailed && figure && (figure.dos.length > 0 || figure.donts.length > 0);
  const hasSafety = detailed && figure && figure.safety.length > 0;

  return (
    <div className="break-inside-avoid overflow-hidden rounded-xl border border-neutral-200 bg-white" style={{ borderLeft: `5px solid ${color}` }} data-testid="print-card">
      <div className="flex gap-3 p-3">
        {f && (
          <div className={detailed ? "w-20 shrink-0" : "w-12 shrink-0"}>
            <div className="aspect-[4/5] overflow-hidden rounded-md bg-neutral-100">
              <FigureImage path={f.thumbPath} type={f.figureType} level={f.difficulty} alt={`Illustration ${f.name}`} className="h-full w-full object-cover" eager />
            </div>
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: color }}>
              {index}
            </span>
            <div className="min-w-0 flex-1">
              <p className="leading-tight font-bold">{nameOf(node)}</p>
              <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-neutral-600">
                {f ? (
                  <>
                    <span className="font-semibold" style={{ color }}>
                      Level {f.difficulty}
                    </span>
                    {f.primaryCategory && <span>{f.primaryCategory.name}</span>}
                    {detailed && figure?.contentStatus === "draft" && <span className="rounded bg-neutral-200 px-1.5 text-neutral-600">ungeprüft</span>}
                  </>
                ) : (
                  <span>Freie Karte</span>
                )}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums">
              <Clock className="size-3" /> {node.durationMin ?? 0} min
            </span>
          </div>
          {figure?.description && <p className="mt-1.5 text-xs text-neutral-700">{figure.description}</p>}
          {detailed && figure && figure.skills.length > 0 && (
            <p className="mt-1 text-[11px] text-neutral-600">
              <span className="font-semibold">Voraussetzungen:</span> {figure.skills.join(", ")}
            </p>
          )}
          {node.notes && <p className="mt-1 text-xs text-neutral-700 italic">{node.notes}</p>}
        </div>
      </div>
      {hasDosDonts && (
        <div className="grid grid-cols-2 gap-2 px-3 pb-3">
          {figure.dos.length > 0 ? <ListBox title="Do's" items={figure.dos} tone="do" /> : <div />}
          {figure.donts.length > 0 ? <ListBox title="Don'ts" items={figure.donts} tone="dont" /> : <div />}
        </div>
      )}
      {hasSafety && (
        <div className="mx-3 mb-3 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: "#fffbeb", border: "1px solid #f59e0b88" }}>
          <p className="mb-0.5 text-[11px] font-bold tracking-wide text-amber-800 uppercase">⚠ Sicherheit</p>
          <ul className="list-disc space-y-0.5 pl-4 text-neutral-800">
            {figure.safety.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Sheet({ workflow, figures, variant }: { workflow: Workflow; figures: Map<string, Figure>; variant: Variant }) {
  const view = useMemo(() => buildLinearView(workflow), [workflow]);
  const byId = new Map(workflow.nodes.map((n) => [n.id, n]));
  const mainIndex = new Map(view.mainPath.map((n, i) => [n.id, i]));
  const detailed = variant === "trainer";
  const drafts = detailed ? view.mainPath.filter((n) => n.figureId && figures.get(n.figureId)?.contentStatus === "draft").length : 0;
  const figureCount = view.mainPath.filter((n) => n.figure).length;
  let counter = 0;

  return (
    <article className="mx-auto max-w-[820px] bg-white p-10 text-black shadow-xl print:max-w-none print:p-0 print:shadow-none" data-testid="print-sheet" data-variant={variant}>
      <header className="mb-4 overflow-hidden rounded-2xl text-white" style={{ backgroundImage: "linear-gradient(135deg, #6d28d9, #c026d3 60%, #ec4899)" }}>
        <div className="p-5">
          <p className="text-[11px] tracking-[0.25em] text-white/80 uppercase">pole-position · {detailed ? "Kursplan für die Trainerin" : "Kursablauf"}</p>
          <h1 className="mt-1 text-3xl leading-tight font-extrabold">{workflow.name}</h1>
          {workflow.goal && (
            <p className="mt-2 flex items-start gap-1.5 text-sm text-white/95">
              <Target className="mt-0.5 size-4 shrink-0" />
              <span>
                <strong>Ziel:</strong> {workflow.goal}
              </span>
            </p>
          )}
          {workflow.description && <p className="mt-1 text-sm text-white/85">{workflow.description}</p>}
          <div className="mt-4 grid grid-cols-4 gap-2">
            <Stat icon={<TrendingUp className="size-3" />} label="Level" value={COURSE_LEVEL_LABELS[workflow.courseLevel]} />
            <Stat icon={<Clock className="size-3" />} label="Gesamtdauer" value={formatMinutes(view.totalDurationMin)} />
            <Stat icon={<Layers className="size-3" />} label="Karten" value={`${view.mainPath.length} (${figureCount} Figuren)`} />
            <Stat icon={<Target className="size-3" />} label="Zieldauer" value={workflow.estimatedDurationMin !== null ? formatMinutes(workflow.estimatedDurationMin) : "–"} />
          </div>
        </div>
      </header>

      <Timeline groups={view.groups.map((g) => ({ name: g.section?.name ?? "Ohne Abschnitt", minutes: g.durationMin }))} />
      {detailed && <Legend />}
      {drafts > 0 && (
        <p className="mb-4 rounded-lg border border-neutral-300 bg-neutral-50 px-3 py-1.5 text-[11px] text-neutral-700">
          {drafts} von {figureCount} Figuren sind als „ungeprüft“ markiert: Do's, Don'ts und Sicherheitshinweise sind Entwürfe und müssen von der Trainerin bestätigt werden.
        </p>
      )}

      {view.groups.map((g) => (
        <section key={g.section?.id ?? "none"} className="mb-5">
          {(g.section || view.groups.length > 1) && (
            <div className="mb-2 flex items-baseline justify-between border-b-2 border-violet-300 pb-0.5 break-after-avoid">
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
              <div key={n.id}>
                <FigureCard node={n} index={counter} figure={n.figureId ? figures.get(n.figureId) : null} variant={variant} />
                {detailed && next && <Transition connection={toNextInGroup ?? null} />}
                {!detailed && next && <div className="h-2" />}
                {detailed && info.others.length > 0 && (
                  <p className="py-0.5 pl-6 text-xs text-neutral-700">
                    Weitere Verbindungen:{" "}
                    {info.others.map((c, k) => (
                      <span key={c.id}>
                        {k > 0 && "; "}→ {nameOf(byId.get(c.targetNodeId))} (<span style={{ color: CONNECTION_RATING_COLORS[c.rating] }}>{CONNECTION_RATING_LABELS[c.rating]}</span>)
                        {c.description && ` – ${c.description}`}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            );
          })}
        </section>
      ))}

      {detailed && view.tray.length > 0 && (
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
        <section className="mb-5 break-inside-avoid rounded-lg bg-violet-50 p-3">
          <h2 className="mb-1 text-sm font-bold tracking-wide text-violet-800 uppercase">Notizen</h2>
          <p className="text-sm whitespace-pre-wrap">{workflow.notes}</p>
        </section>
      )}

      {!detailed && <p className="mb-3 text-xs text-neutral-700">Bei Schmerzen oder Schwindel sofort pausieren und die Trainerin ansprechen.</p>}

      <footer className="mt-6 border-t border-neutral-300 pt-2 text-[11px] text-neutral-500">
        Erstellt mit pole-position am {new Date().toLocaleDateString("de-DE", { dateStyle: "long" })}. Planungshilfe – die Bewertung und Freigabe von Figuren und Kombinationen liegt bei der Trainerin; es werden keine Sicherheitsgarantien gegeben.
      </footer>
    </article>
  );
}

const VARIANTS: { id: Variant; label: string }[] = [
  { id: "trainer", label: "Trainerin (ausführlich)" },
  { id: "participant", label: "Teilnehmer (kompakt)" },
];

/** Druckansicht eines Kurses. „Drucken / Als PDF speichern“ öffnet den Druckdialog (dort „Als PDF speichern“ wählen). */
export default function PrintPage() {
  const { id } = useParams();
  const { service } = useServices();
  const { data: workflow, isLoading } = useWorkflow(id);
  const [variant, setVariant] = useState<Variant>("trainer");

  const figureIds = useMemo(() => [...new Set((workflow?.nodes ?? []).map((n) => n.figureId).filter((x): x is string => !!x))], [workflow]);
  const figureQueries = useQueries({ queries: figureIds.map((fid) => ({ queryKey: keys.figure(fid), queryFn: () => service.get(fid) })) });
  const figuresLoading = figureQueries.some((q) => q.isLoading);
  const figures = useMemo(() => {
    const map = new Map<string, Figure>();
    figureQueries.forEach((q, i) => q.data && map.set(figureIds[i]!, q.data));
    return map;
  }, [figureQueries, figureIds]);

  return (
    <div className="min-h-full bg-neutral-300 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[820px] flex-wrap items-center gap-3 print:hidden">
        <Link to={`/planner/${id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-sm text-black shadow hover:bg-neutral-100">
          <ArrowLeft className="size-4" /> Zurück zum Kurs
        </Link>
        <div className="inline-flex rounded-lg bg-white p-0.5 shadow" role="group" aria-label="Ausgabe">
          {VARIANTS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={variant === v.id}
              onClick={() => setVariant(v.id)}
              className={`rounded-md px-3 py-1 text-sm ${variant === v.id ? "bg-violet-600 font-semibold text-white" : "text-neutral-700 hover:bg-neutral-100"}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-1.5 text-sm font-semibold text-white shadow hover:bg-violet-500"
        >
          <Printer className="size-4" /> Drucken / Als PDF speichern
        </button>
      </div>
      {(isLoading || figuresLoading) && <p className="text-center text-neutral-700">Lade Kurs …</p>}
      {!isLoading && !workflow && <p className="text-center text-neutral-700">Kurs nicht gefunden.</p>}
      {workflow && !figuresLoading && <Sheet workflow={workflow} figures={figures} variant={variant} />}
    </div>
  );
}
