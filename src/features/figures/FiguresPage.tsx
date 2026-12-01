import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Download, Plus, SearchX } from "lucide-react";
import { useFigureCount, useFigureList } from "@/app/queries";
import { useLibraryUi } from "@/app/store";
import { useServices } from "@/app/services";
import { useInvalidateLibrary } from "@/app/queries";
import { useNotify } from "@/app/notify";
import { Button, buttonVariants } from "@/components/ui/button";
import { hasActiveFilters } from "@/domain/search";
import { cn } from "@/lib/utils";
import starter from "@/data/starter/figures.json";
import { useFigureActions } from "./actions";
import { FigureCard } from "./FigureCard";
import { FigureFilters } from "./FigureFilters";
import { FigureList } from "./FigureList";

function EmptyLibrary() {
  const { service } = useServices();
  const invalidate = useInvalidateLibrary();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);

  const importStarter = async () => {
    setBusy(true);
    try {
      const r = await service.importStarter(starter);
      await invalidate();
      notify.success(`${r.created} Starter-Figuren importiert (Status „Entwurf“)`);
    } catch (e) {
      notify.error(e, "Import fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mt-16 max-w-xl rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
      <h2 className="text-xl font-semibold">Deine Figurenbibliothek ist noch leer</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Lege deine erste Figur an oder starte mit den 200 mitgelieferten Beispiel-Figuren. Diese werden als „Entwurf“ und mit dem Tag „Starter“ gekennzeichnet –
        bitte prüfe die Inhalte, bevor du sie im Kurs verwendest.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link to="/figures/new" className={buttonVariants({ size: "lg" })}>
          <Plus /> Neue Figur
        </Link>
        <Button variant="outline" size="lg" onClick={importStarter} disabled={busy}>
          <Download /> {busy ? "Importiere…" : "Starter-Figuren importieren"}
        </Button>
      </div>
    </div>
  );
}

export default function FiguresPage() {
  const { filter, viewMode, resetFilter } = useLibraryUi();
  const figures = useFigureList(filter);
  const total = useFigureCount();
  const actions = useFigureActions();
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        document.getElementById("figure-search")?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        navigate("/figures/new");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const list = figures.data ?? [];
  const totalCount = total.data ?? 0;

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 p-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            My <span className="text-gradient">Figures</span>
          </h1>
          <p className="text-sm text-muted-foreground">Deine Figurenbibliothek als Sammelkarten</p>
        </div>
        <Link to="/figures/new" className={cn(buttonVariants({ size: "lg" }), "bg-brand-gradient text-white hover:opacity-90")}>
          <Plus /> Neue Figur
        </Link>
      </header>

      {total.isSuccess && totalCount === 0 ? (
        <EmptyLibrary />
      ) : (
        <>
          <FigureFilters total={totalCount} shown={list.length} />
          {figures.isError && <p className="text-destructive">Figuren konnten nicht geladen werden.</p>}
          {figures.isSuccess && list.length === 0 && hasActiveFilters(filter) && (
            <div className="mt-10 flex flex-col items-center gap-3 text-center text-muted-foreground">
              <SearchX className="size-10" />
              <p>Keine Figur passt zu deiner Suche.</p>
              <Button variant="outline" onClick={() => resetFilter()}>
                Filter zurücksetzen
              </Button>
            </div>
          )}
          {viewMode === "collection" ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-5">
              {list.map((f) => (
                <FigureCard key={f.id} figure={f} onToggleFavorite={(v) => actions.toggleFavorite(f.id, v)} />
              ))}
            </div>
          ) : (
            list.length > 0 && <FigureList figures={list} onToggleFavorite={actions.toggleFavorite} />
          )}
        </>
      )}
    </div>
  );
}
