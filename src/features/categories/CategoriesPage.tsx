import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCategories, useInvalidateLibrary } from "@/app/queries";
import { useNotify, errorText } from "@/app/notify";
import { useServices } from "@/app/services";
import { CATEGORY_ICONS, CategoryIcon } from "@/components/CategoryChip";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Field } from "@/components/editor-fields";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CategoryInput } from "@/data/repositories/categoryRepository";
import type { CategoryWithCount } from "@/domain/types";
import { useLibraryUi } from "@/app/store";
import { cn } from "@/lib/utils";

const PALETTE = ["#a78bfa", "#c084fc", "#818cf8", "#f472b6", "#e879f9", "#fb7185", "#f9a8d4", "#8b5cf6", "#d946ef", "#ec4899", "#60a5fa", "#2dd4bf"];

const EMPTY: CategoryInput = { name: "", description: "", color: "#a78bfa", icon: null };

function CategoryDialog({
  open,
  category,
  onOpenChange,
}: {
  open: boolean;
  category: CategoryWithCount | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { service } = useServices();
  const invalidate = useInvalidateLibrary();
  const notify = useNotify();
  const [form, setForm] = useState<CategoryInput>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(category ? { name: category.name, description: category.description, color: category.color, icon: category.icon } : EMPTY);
      setError(null);
    }
  }, [open, category]);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      if (category) await service.updateCategory(category.id, form);
      else await service.createCategory(form);
      await invalidate();
      notify.success(category ? "Kategorie gespeichert" : "Kategorie angelegt");
      onOpenChange(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{category ? "Kategorie bearbeiten" : "Neue Kategorie"}</DialogTitle>
            <DialogDescription>Name, Farbe und optionales Icon für die Sammelkarten und Filter.</DialogDescription>
          </DialogHeader>
          <Field label="Name *" htmlFor="cat-name">
            <Input id="cat-name" value={form.name} maxLength={60} autoFocus onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Beschreibung" htmlFor="cat-desc">
            <Textarea id="cat-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Farbe">
            <div className="flex flex-wrap items-center gap-2">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Farbe ${c}`}
                  aria-pressed={form.color === c}
                  onClick={() => setForm({ ...form, color: c })}
                  className={cn("size-7 rounded-full border-2 transition-transform hover:scale-110", form.color === c ? "border-white" : "border-transparent")}
                  style={{ backgroundColor: c }}
                />
              ))}
              <input
                type="color"
                value={form.color}
                onChange={(e) => setForm({ ...form, color: e.target.value })}
                aria-label="Eigene Farbe"
                className="size-7 cursor-pointer rounded-full border border-border bg-transparent p-0"
              />
            </div>
          </Field>
          <Field label="Icon (optional)">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setForm({ ...form, icon: null })}
                aria-pressed={form.icon === null}
                className={cn("rounded-lg border px-2 py-1 text-xs", form.icon === null ? "border-primary bg-primary/15" : "border-border")}
              >
                Kein Icon
              </button>
              {Object.keys(CATEGORY_ICONS).map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-label={`Icon ${name}`}
                  aria-pressed={form.icon === name}
                  onClick={() => setForm({ ...form, icon: name })}
                  className={cn("grid size-8 place-items-center rounded-lg border", form.icon === name ? "border-primary bg-primary/15" : "border-border hover:bg-accent")}
                >
                  <CategoryIcon name={name} className="size-4" />
                </button>
              ))}
            </div>
          </Field>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Abbrechen
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Speichere…" : "Speichern"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function CategoriesPage() {
  const { data } = useCategories();
  const { service } = useServices();
  const invalidate = useInvalidateLibrary();
  const notify = useNotify();
  const setFilter = useLibraryUi((s) => s.setFilter);
  const [editing, setEditing] = useState<CategoryWithCount | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState<CategoryWithCount | null>(null);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            <span className="text-gradient">Categories</span>
          </h1>
          <p className="text-sm text-muted-foreground">Kategorien bearbeiten und erweitern. Eine Figur kann mehreren Kategorien angehören.</p>
        </div>
        <Button
          size="lg"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus /> Neue Kategorie
        </Button>
      </header>

      <div className="grid gap-3 md:grid-cols-2">
        {(data ?? []).map((c) => (
          <div key={c.id} className="flex items-start gap-3 rounded-2xl border border-border bg-card/70 p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ backgroundColor: `${c.color}26`, color: c.color }}>
              {c.icon ? <CategoryIcon name={c.icon} className="size-5" /> : <span className="size-3 rounded-full" style={{ backgroundColor: c.color }} />}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold" style={{ color: c.color }}>
                {c.name}
              </h2>
              <p className="text-sm text-muted-foreground">{c.description || "Keine Beschreibung"}</p>
              <Link
                to="/figures"
                onClick={() => setFilter({ categoryIds: [c.id], query: "", difficulties: [], tagIds: [], favoritesOnly: false })}
                className={cn(buttonVariants({ variant: "link", size: "xs" }), "mt-1 h-auto p-0")}
              >
                {c.figureCount} {c.figureCount === 1 ? "Figur" : "Figuren"} anzeigen
              </Link>
            </div>
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${c.name} bearbeiten`}
                onClick={() => {
                  setEditing(c);
                  setDialogOpen(true);
                }}
              >
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={`${c.name} löschen`} onClick={() => setDeleting(c)}>
                <Trash2 />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <CategoryDialog open={dialogOpen} category={editing} onOpenChange={setDialogOpen} />

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Kategorie „${deleting?.name ?? ""}“ löschen?`}
        confirmLabel="Kategorie löschen"
        destructive
        description={
          deleting && deleting.figureCount > 0
            ? `${deleting.figureCount} Figur(en) verlieren diese Kategorie. Die Figuren selbst bleiben erhalten.`
            : "Die Kategorie wird gelöscht. Es sind keine Figuren betroffen."
        }
        onConfirm={async () => {
          await service.deleteCategory(deleting!.id);
          await invalidate();
          notify.success("Kategorie gelöscht");
        }}
      />
    </div>
  );
}
