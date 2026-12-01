import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ArrowLeft, Copy, ExternalLink, Pencil, ShieldAlert, Trash2 } from "lucide-react";
import { useFigure } from "@/app/queries";
import { CategoryChip } from "@/components/CategoryChip";
import { FigureImage } from "@/components/FigureImage";
import { DifficultyBadge, DifficultyPips } from "@/components/difficulty";
import { Button, buttonVariants } from "@/components/ui/button";
import { difficultyStyle } from "@/domain/difficulty";
import { CONTENT_STATUS_LABELS, FIGURE_TYPE_LABELS, type RelationEntry } from "@/domain/types";
import { cn } from "@/lib/utils";
import { useFigureActions } from "./actions";
import { DeleteFigureDialog } from "./DeleteFigureDialog";
import { FavoriteButton } from "./FigureCard";
import { useNotify } from "@/app/notify";

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-3 rounded-2xl border border-border bg-card/70 p-5", className)}>
      <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
      {children}
    </section>
  );
}

function BulletList({ items, tone }: { items: string[]; tone?: "do" | "dont" }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">–</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2">
          <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", tone === "do" ? "bg-emerald-400" : tone === "dont" ? "bg-rose-400" : "bg-primary")} />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

function Relations({ title, entries }: { title: string; entries: RelationEntry[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Keine hinterlegt</p>
      ) : (
        <ul className="space-y-2">
          {entries.map((e) => (
            <li key={e.figureId} className="rounded-lg border border-border bg-background/40 p-2.5">
              <div className="flex items-center gap-2">
                <Link to={`/figures/${e.figureId}`} className="font-medium hover:text-primary hover:underline">
                  {e.name}
                </Link>
                <DifficultyBadge level={e.difficulty} />
              </div>
              {e.description && <p className="mt-1 text-sm text-muted-foreground">{e.description}</p>}
              {e.reason && <p className="mt-0.5 text-sm text-muted-foreground italic">Begründung: {e.reason}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function FigureDetailPage() {
  const { id } = useParams();
  const { data: figure, isLoading } = useFigure(id);
  const actions = useFigureActions();
  const navigate = useNavigate();
  const notify = useNotify();
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <div className="p-8 text-muted-foreground">Lade Figur…</div>;
  if (!figure) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <h1 className="text-xl font-semibold">Figur nicht gefunden</h1>
        <p className="mt-2 text-muted-foreground">Sie wurde möglicherweise gelöscht.</p>
        <Link to="/figures" className={cn(buttonVariants(), "mt-5")}>
          Zur Bibliothek
        </Link>
      </div>
    );
  }

  const { color, name: levelName } = difficultyStyle(figure.difficulty);
  const rel = figure.relations;
  const hasRelations = rel.predecessors.length + rel.successors.length + rel.discouraged.length + rel.alternatives.length > 0;
  const openVideo = async () => {
    try {
      await openUrl(figure.videoUrl);
    } catch (e) {
      notify.error(e, "Link konnte nicht geöffnet werden");
    }
  };

  return (
    <div className="mx-auto max-w-[1300px] space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/figures" className={buttonVariants({ variant: "ghost" })}>
          <ArrowLeft /> My Figures
        </Link>
        <div className="flex items-center gap-2">
          <Link to={`/figures/${figure.id}/edit`} className={buttonVariants()}>
            <Pencil /> Bearbeiten
          </Link>
          <Button variant="outline" onClick={() => actions.duplicate(figure.id)}>
            <Copy /> Duplizieren
          </Button>
          <Button variant="destructive" onClick={() => setDeleting(true)}>
            <Trash2 /> Löschen
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <aside className="space-y-4">
          <div
            className="rounded-2xl bg-gradient-to-br from-violet-500/60 via-fuchsia-500/20 to-pink-500/50 p-px"
            style={{ boxShadow: `0 20px 50px -25px ${color}` }}
          >
            <div className="overflow-hidden rounded-[15px] bg-card">
              <div className="relative aspect-[4/5] bg-black/40">
                <FigureImage
                  path={figure.illustration?.relPath}
                  size="full"
                  type={figure.figureType}
                  level={figure.difficulty}
                  alt={`Illustration ${figure.name}`}
                  className="size-full object-contain"
                />
                <div className="absolute inset-x-0 bottom-0 h-1.5" style={{ backgroundColor: color }} />
                <FavoriteButton
                  active={figure.isFavorite}
                  name={figure.name}
                  onToggle={() => actions.toggleFavorite(figure.id, !figure.isFavorite)}
                  className="absolute top-3 right-3"
                />
              </div>
              <div className="flex items-center justify-between p-4">
                <DifficultyPips level={figure.difficulty} />
                <span className="text-sm font-semibold" style={{ color }}>
                  Level {figure.difficulty} · {levelName}
                </span>
              </div>
            </div>
          </div>
          {figure.photo && (
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">Eigenes Foto</h2>
              <FigureImage path={figure.photo.relPath} size="full" alt={`Foto ${figure.name}`} className="w-full rounded-xl border border-border" useDefault={false} />
            </div>
          )}
        </aside>

        <div className="space-y-5">
          <header className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold tracking-tight">{figure.name}</h1>
              {figure.contentStatus === "draft" && (
                <span className="rounded-full bg-amber-400/15 px-2.5 py-0.5 text-xs font-medium text-amber-200 uppercase">{CONTENT_STATUS_LABELS.draft}</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {figure.categories.map((c) => (
                <CategoryChip key={c.id} category={c} className={c.isPrimary ? "ring-1 ring-current" : ""} />
              ))}
              <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">{FIGURE_TYPE_LABELS[figure.figureType]}</span>
              {figure.tags.map((t) => (
                <span key={t} className="rounded-full bg-accent px-2 py-0.5 text-xs">
                  #{t}
                </span>
              ))}
            </div>
            {figure.aliases.length > 0 && <p className="text-sm text-muted-foreground">Auch bekannt als: {figure.aliases.join(", ")}</p>}
            <p className="text-[15px] leading-relaxed">{figure.description || <span className="text-muted-foreground">Keine Beschreibung hinterlegt.</span>}</p>
          </header>

          <Section title="Ausführung">
            {figure.execution ? <p className="text-sm leading-relaxed whitespace-pre-wrap">{figure.execution}</p> : <p className="text-sm text-muted-foreground">Noch keine Ausführung beschrieben.</p>}
            <div className="grid gap-4 pt-1 md:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-emerald-300">Do's</h3>
                <BulletList items={figure.dos} tone="do" />
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-rose-300">Don'ts</h3>
                <BulletList items={figure.donts} tone="dont" />
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Typische Fehler</h3>
                <BulletList items={figure.mistakes} />
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Tipps zur Ausführung</h3>
                <BulletList items={figure.tips} />
              </div>
            </div>
            <div className="space-y-2 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3">
              <h3 className="flex items-center gap-2 text-sm font-medium text-amber-200">
                <ShieldAlert className="size-4" /> Sicherheitshinweise
              </h3>
              <BulletList items={figure.safety} />
              <p className="text-xs text-muted-foreground">Eigene Notizen der Trainerin – pole-position ist ein Planungstool und gibt keine Sicherheitsgarantie.</p>
            </div>
          </Section>

          <Section title="Voraussetzungen">
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Benötigte Figuren</h3>
                {figure.prerequisiteFigures.length === 0 ? (
                  <p className="text-sm text-muted-foreground">–</p>
                ) : (
                  <ul className="space-y-1.5">
                    {figure.prerequisiteFigures.map((p) => (
                      <li key={p.id} className="flex items-center gap-2 text-sm">
                        <Link to={`/figures/${p.id}`} className="hover:text-primary hover:underline">
                          {p.name}
                        </Link>
                        <DifficultyBadge level={p.difficulty} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Benötigte Griffarten</h3>
                <BulletList items={figure.grips} />
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Körperliche Fähigkeiten</h3>
                <BulletList items={figure.skills} />
              </div>
            </div>
            {figure.requiredBy.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Voraussetzung für:{" "}
                {figure.requiredBy.map((r, i) => (
                  <span key={r.id}>
                    {i > 0 && ", "}
                    <Link to={`/figures/${r.id}`} className="text-foreground hover:text-primary hover:underline">
                      {r.name}
                    </Link>
                  </span>
                ))}
              </p>
            )}
          </Section>

          <Section title="Figurenbeziehungen">
            {!hasRelations && <p className="text-sm text-muted-foreground">Noch keine Beziehungen hinterlegt. Du kannst sie im Editor pflegen.</p>}
            <div className="grid gap-5 lg:grid-cols-2">
              <Relations title="Empfohlene Vorgänger" entries={rel.predecessors} />
              <Relations title="Empfohlene Folgefiguren" entries={rel.successors} />
              <Relations title="Nicht empfohlene Folgefiguren" entries={rel.discouraged} />
              <Relations title="Alternative Übergänge" entries={rel.alternatives} />
            </div>
          </Section>

          <Section title="Medien">
            {figure.videoUrl ? (
              <Button variant="outline" onClick={openVideo} className="max-w-full">
                <ExternalLink /> <span className="truncate">Video öffnen: {figure.videoUrl}</span>
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">Kein Video-Link hinterlegt.</p>
            )}
          </Section>
        </div>
      </div>

      <DeleteFigureDialog
        figure={deleting ? { id: figure.id, name: figure.name } : null}
        onOpenChange={setDeleting}
        onConfirm={async (fid) => {
          await actions.remove(fid);
          navigate("/figures", { replace: true });
        }}
      />
    </div>
  );
}
