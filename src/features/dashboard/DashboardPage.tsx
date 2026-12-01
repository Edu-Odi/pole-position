import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarRange, Clock, Library, Plus, ShieldAlert, Star, Tags } from "lucide-react";
import {
  useCategories,
  useDifficultyDistribution,
  useFigureCount,
  useFigureList,
  useInvalidatePlanner,
  useLastBackup,
  useWorkflowList,
} from "@/app/queries";
import { useServices } from "@/app/services";
import { FigureImage } from "@/components/FigureImage";
import { DifficultyBadge } from "@/components/difficulty";
import { Button, buttonVariants } from "@/components/ui/button";
import { DIFFICULTIES } from "@/domain/difficulty";
import { EMPTY_FILTER, type FigureSummary } from "@/domain/types";
import { formatMinutes } from "@/domain/workflow";
import { CourseLevelBadge } from "@/features/planner/PlannerListPage";
import { WorkflowMetaDialog } from "@/features/planner/WorkflowMetaDialog";

const BACKUP_REMINDER_DAYS = 30;

function Stat({ icon: Icon, label, value, to }: { icon: typeof Library; label: string; value: number | undefined; to: string }) {
  return (
    <Link to={to} className="group rounded-2xl border border-border bg-card/70 p-5 transition-all outline-none hover:-translate-y-0.5 hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/60">
      <div className="flex items-center gap-3 text-muted-foreground">
        <span className="grid size-9 place-items-center rounded-xl bg-primary/15 text-primary">
          <Icon className="size-5" />
        </span>
        <span className="text-sm">{label}</span>
      </div>
      <p className="mt-3 text-4xl font-bold tracking-tight" data-testid={`stat-${label}`}>
        {value ?? "–"}
      </p>
    </Link>
  );
}

function FigureTile({ figure }: { figure: FigureSummary }) {
  return (
    <Link to={`/figures/${figure.id}`} className="group flex items-center gap-3 rounded-xl border border-border bg-card/60 p-2 transition-colors outline-none hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/60">
      <FigureImage path={figure.thumbPath} type={figure.figureType} level={figure.difficulty} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{figure.name}</span>
        <span className="mt-0.5 flex items-center gap-1.5">
          <DifficultyBadge level={figure.difficulty} className="px-1.5 py-0 text-[11px]" />
          {figure.primaryCategory && <span className="truncate text-xs text-muted-foreground">{figure.primaryCategory.name}</span>}
        </span>
      </span>
    </Link>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card/50 p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function DashboardPage() {
  const { planner } = useServices();
  const navigate = useNavigate();
  const invalidate = useInvalidatePlanner();
  const [creating, setCreating] = useState(false);

  const figureCount = useFigureCount();
  const categories = useCategories();
  const workflows = useWorkflowList({ query: "", level: "all" });
  const distribution = useDifficultyDistribution();
  const recentFigures = useFigureList({ ...EMPTY_FILTER, sort: "updated", direction: "desc" });
  const favorites = useFigureList({ ...EMPTY_FILTER, favoritesOnly: true });
  const lastBackup = useLastBackup();

  const total = figureCount.data ?? 0;
  const maxBar = Math.max(1, ...(distribution.data ?? [0]));
  const backupAgeDays = lastBackup.data ? (Date.now() - new Date(lastBackup.data.at).getTime()) / 86_400_000 : null;
  const showBackupHint =
    lastBackup.isSuccess && (total > 0 || (workflows.data?.length ?? 0) > 0) && (backupAgeDays === null || backupAgeDays > BACKUP_REMINDER_DAYS);

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            <span className="text-gradient">Dashboard</span>
          </h1>
          <p className="text-sm text-muted-foreground">Your Pole Dance Course Planner</p>
        </div>
        <div className="flex gap-2">
          <Button size="lg" className="bg-brand-gradient text-white hover:opacity-90" onClick={() => setCreating(true)}>
            <Plus /> Neuer Kurs
          </Button>
          <Link to="/figures/new" className={buttonVariants({ size: "lg", variant: "outline" })}>
            <Plus /> Neue Figur
          </Link>
        </div>
      </header>

      {showBackupHint && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-sm text-amber-100" data-testid="backup-hint">
          <ShieldAlert className="size-4 shrink-0" />
          <span className="flex-1">
            {backupAgeDays === null ? "Du hast noch kein Backup erstellt." : `Dein letztes Backup ist ${Math.floor(backupAgeDays)} Tage alt.`} Sichere deine Figuren, Kurse und Bilder regelmäßig.
          </span>
          <Link to="/settings" className={buttonVariants({ size: "sm", variant: "outline" })}>
            Zu den Backups
          </Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={Library} label="Figuren" value={figureCount.data} to="/figures" />
        <Stat icon={CalendarRange} label="Kurse" value={workflows.data?.length} to="/planner" />
        <Stat icon={Tags} label="Kategorien" value={categories.data?.length} to="/categories" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Section
          title="Zuletzt bearbeitete Kurse"
          action={
            <Link to="/planner" className="text-xs text-primary hover:underline">
              Alle Kurse
            </Link>
          }
        >
          {(workflows.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Noch kein Kurs geplant.</p>
          ) : (
            <ul className="space-y-2">
              {(workflows.data ?? []).slice(0, 5).map((w) => (
                <li key={w.id}>
                  <Link to={`/planner/${w.id}`} className="flex items-center gap-3 rounded-xl border border-border bg-card/60 px-3 py-2.5 transition-colors outline-none hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/60">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{w.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {w.mainPathCount} im Ablauf · {new Date(w.updatedAt).toLocaleDateString("de-DE", { dateStyle: "medium" })}
                      </span>
                    </span>
                    <CourseLevelBadge level={w.courseLevel} />
                    <span className="inline-flex items-center gap-1 text-sm">
                      <Clock className="size-3.5 text-muted-foreground" /> {formatMinutes(w.totalDurationMin)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Schwierigkeitsverteilung">
          {total === 0 ? (
            <p className="text-sm text-muted-foreground">Noch keine Figuren.</p>
          ) : (
            <ul className="space-y-2" aria-label="Figuren je Schwierigkeitsgrad">
              {DIFFICULTIES.map((d, i) => {
                const n = distribution.data?.[i] ?? 0;
                return (
                  <li key={d.level} className="flex items-center gap-3 text-sm" data-testid={`level-${d.level}`}>
                    <span className="w-16 text-muted-foreground">Level {d.level}</span>
                    <span className="h-3 flex-1 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full rounded-full transition-all" style={{ width: `${(n / maxBar) * 100}%`, backgroundColor: d.color }} />
                    </span>
                    <span className="w-8 text-right tabular-nums">{n}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section
          title="Zuletzt bearbeitete Figuren"
          action={
            <Link to="/figures" className="text-xs text-primary hover:underline">
              My Figures
            </Link>
          }
        >
          {(recentFigures.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Noch keine Figuren in der Bibliothek.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {(recentFigures.data ?? []).slice(0, 6).map((f) => (
                <FigureTile key={f.id} figure={f} />
              ))}
            </div>
          )}
        </Section>

        <Section title="Favoriten">
          {(favorites.data ?? []).length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Star className="size-4" /> Markiere Figuren mit dem Stern, um sie hier zu sehen.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {(favorites.data ?? []).slice(0, 8).map((f) => (
                <FigureTile key={f.id} figure={f} />
              ))}
            </div>
          )}
        </Section>
      </div>

      <WorkflowMetaDialog
        open={creating}
        onOpenChange={setCreating}
        workflow={null}
        onSubmit={async (input) => {
          const id = await planner.create(input);
          await invalidate();
          navigate(`/planner/${id}`);
        }}
      />
    </div>
  );
}
