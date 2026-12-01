import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker, useNavigate, useParams } from "react-router-dom";
import { ImagePlus, Save, Trash2 } from "lucide-react";
import { useCategories, useFigure, useFigureRefs, useInvalidateLibrary, useTags } from "@/app/queries";
import { useNotify } from "@/app/notify";
import { useServices } from "@/app/services";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FigureImage } from "@/components/FigureImage";
import { SimpleSelect } from "@/components/SimpleSelect";
import { DifficultyPicker } from "@/components/difficulty";
import { Field, FigureChips, FigurePicker, RelationEditor, StringListEditor, TagInput } from "@/components/editor-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { FigureRepository } from "@/data/repositories/figureRepository";
import { ValidationError } from "@/domain/schemas";
import {
  CONTENT_STATUS_LABELS,
  CONTENT_STATUSES,
  FIGURE_TYPE_LABELS,
  FIGURE_TYPES,
  type ContentStatus,
  type Figure,
  type FigureInput,
  type FigureType,
  type ImportedMedia,
  type MediaRef,
} from "@/domain/types";
import { cn } from "@/lib/utils";

type TabId = "general" | "technique" | "prerequisites" | "relations" | "media";

const FIELD_TABS: Record<string, TabId> = {
  name: "general",
  description: "general",
  difficulty: "general",
  aliases: "general",
  tags: "general",
  execution: "technique",
  dos: "technique",
  donts: "technique",
  safety: "technique",
  mistakes: "technique",
  tips: "technique",
  prerequisiteFigureIds: "prerequisites",
  grips: "prerequisites",
  skills: "prerequisites",
  predecessors: "relations",
  successors: "relations",
  discouraged: "relations",
  alternatives: "relations",
  videoUrl: "media",
  illustration: "media",
  photo: "media",
};

function MediaPicker({
  title,
  description,
  current,
  onPick,
  onRemove,
  busy,
  working,
  showDefault,
}: {
  title: string;
  description: string;
  current: Pick<MediaRef, "relPath"> | null;
  onPick: () => void;
  onRemove: () => void;
  busy: boolean;
  working: boolean;
  showDefault?: boolean;
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card/70 p-4">
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="aspect-[4/3] max-w-sm overflow-hidden rounded-xl border border-border bg-black/40">
        {current ? (
          <FigureImage path={current.relPath} size="full" alt={title} className="size-full object-contain" useDefault={false} />
        ) : showDefault ? (
          <FigureImage alt="Standard-Platzhalter" size="full" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-sm text-muted-foreground">Kein Bild</div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onPick} disabled={busy}>
          <ImagePlus /> {working ? "Wird verarbeitet…" : current ? "Bild ersetzen" : "Bild hochladen"}
        </Button>
        {current && (
          <Button type="button" variant="ghost" onClick={onRemove} disabled={busy}>
            <Trash2 /> Entfernen
          </Button>
        )}
      </div>
      {!current && showDefault && <p className="text-xs text-muted-foreground">Es wird der Standard-Platzhalter angezeigt.</p>}
    </div>
  );
}

function EditorForm({ initial, original }: { initial: FigureInput; original: Figure | null }) {
  const { service, media } = useServices();
  const invalidate = useInvalidateLibrary();
  const notify = useNotify();
  const navigate = useNavigate();
  const categories = useCategories();
  const tags = useTags();
  const refs = useFigureRefs();

  const [form, setForm] = useState<FigureInput>(initial);
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial));
  const [tab, setTab] = useState<TabId>("general");
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [mediaBusy, setMediaBusy] = useState<"illustration" | "photo" | null>(null);
  const imported = useRef<ImportedMedia[]>([]);
  const mounted = useRef(true);
  const nameRef = useRef<HTMLInputElement>(null);

  const isNew = !original;
  const dirty = useMemo(() => JSON.stringify(form) !== baseline, [form, baseline]);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirtyRef.current && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  useEffect(() => {
    mounted.current = true;
    nameRef.current?.focus();
    return () => {
      mounted.current = false;
      void service.cleanupImports(imported.current);
    };
  }, [service]);

  const set = useCallback((patch: Partial<FigureInput>) => {
    setForm((f) => ({ ...f, ...patch }));
    setError(null);
  }, []);

  const currentMedia = (kind: "illustration" | "photo"): Pick<MediaRef, "relPath"> | null => {
    const change = form[kind];
    if (change.action === "set") return change.media;
    if (change.action === "remove") return null;
    return original?.[kind] ?? null;
  };

  const pickImage = async (kind: "illustration" | "photo") => {
    setMediaBusy(kind);
    try {
      const path = await media.pickImage();
      if (!path) return;
      const imp = await service.importFigureImage(form.id, path);
      if (!mounted.current) {
        await service.cleanupImports([imp]);
        return;
      }
      imported.current.push(imp);
      set({ [kind]: { action: "set", media: imp } } as Partial<FigureInput>);
    } catch (e) {
      notify.error(e, "Bild konnte nicht übernommen werden");
    } finally {
      setMediaBusy(null);
    }
  };

  const removeImage = (kind: "illustration" | "photo") =>
    set({ [kind]: original?.[kind] ? { action: "remove" } : { action: "keep" } } as Partial<FigureInput>);

  const save = useCallback(
    async (andNew = false) => {
      if (saving || mediaBusy) return;
      setSaving(true);
      setError(null);
      try {
        const id = await service.save(form);
        await service.cleanupImports(imported.current);
        await invalidate();
        if (andNew) {
          const fresh = service.newInput({ difficulty: form.difficulty, primaryCategoryId: form.primaryCategoryId, figureType: form.figureType });
          imported.current = [];
          setForm(fresh);
          setBaseline(JSON.stringify(fresh));
          setTab("general");
          notify.success(`„${form.name.trim()}“ gespeichert – nächste Figur`);
          setTimeout(() => nameRef.current?.focus(), 0);
        } else {
          setBaseline(JSON.stringify(form));
          dirtyRef.current = false;
          notify.success(isNew ? "Figur angelegt" : "Änderungen gespeichert");
          navigate(`/figures/${id}`);
        }
      } catch (e) {
        const field = e instanceof ValidationError ? e.field : undefined;
        setError({ message: e instanceof Error ? e.message : "Speichern fehlgeschlagen", field });
        if (field && FIELD_TABS[field]) setTab(FIELD_TABS[field]!);
        if (field === "name") nameRef.current?.focus();
      } finally {
        setSaving(false);
      }
    },
    [form, saving, mediaBusy, service, invalidate, notify, navigate, isNew],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  const categoryOptions = (categories.data ?? []).map((c) => ({ value: c.id, label: c.name }));
  const figureOptions = useMemo(() => (refs.data ?? []).filter((r) => r.id !== form.id), [refs.data, form.id]);
  const allOptions = refs.data ?? [];

  return (
    <div className="mx-auto max-w-4xl pb-28">
      <div className="space-y-5 p-6">
        <header>
          <h1 className="text-2xl font-bold tracking-tight">{isNew ? "Neue Figur" : `„${original.name}“ bearbeiten`}</h1>
          <p className="text-sm text-muted-foreground">Nur der Name ist Pflicht – alles andere kannst du später ergänzen. Speichern mit Strg+S.</p>
        </header>

        <Tabs value={tab} onValueChange={(v) => setTab(v as TabId)}>
          <TabsList>
            <TabsTrigger value="general">Allgemein</TabsTrigger>
            <TabsTrigger value="technique">Technik</TabsTrigger>
            <TabsTrigger value="prerequisites">Voraussetzungen</TabsTrigger>
            <TabsTrigger value="relations">Beziehungen</TabsTrigger>
            <TabsTrigger value="media">Medien</TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="mt-5 space-y-5">
            <Field label="Name *" htmlFor="fig-name" error={error?.field === "name" ? error.message : null}>
              <Input
                id="fig-name"
                ref={nameRef}
                value={form.name}
                maxLength={120}
                onChange={(e) => set({ name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void save();
                  }
                }}
                placeholder="z. B. Fireman Spin"
                aria-invalid={error?.field === "name"}
                className="h-10 text-base"
              />
            </Field>
            <Field label="Kurzbeschreibung" htmlFor="fig-desc" hint="Wird auf der Sammelkarte angezeigt.">
              <Textarea id="fig-desc" value={form.description} rows={3} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field label="Schwierigkeitsgrad">
              <DifficultyPicker value={form.difficulty} onChange={(difficulty) => set({ difficulty })} />
            </Field>
            <div className="grid gap-5 md:grid-cols-3">
              <Field label="Hauptkategorie">
                <SimpleSelect
                  value={form.primaryCategoryId ?? "__none"}
                  onChange={(v) => set({ primaryCategoryId: v === "__none" ? null : v })}
                  options={[{ value: "__none", label: "Keine" }, ...categoryOptions]}
                  className="w-full"
                  ariaLabel="Hauptkategorie"
                />
              </Field>
              <Field label="Typ">
                <SimpleSelect<FigureType>
                  value={form.figureType}
                  onChange={(figureType) => set({ figureType })}
                  options={FIGURE_TYPES.map((t) => ({ value: t, label: FIGURE_TYPE_LABELS[t] }))}
                  className="w-full"
                  ariaLabel="Typ"
                />
              </Field>
              <Field label="Inhaltsstatus" hint="„Entwurf“ markiert ungeprüfte Inhalte.">
                <SimpleSelect<ContentStatus>
                  value={form.contentStatus}
                  onChange={(contentStatus) => set({ contentStatus })}
                  options={CONTENT_STATUSES.map((s) => ({ value: s, label: CONTENT_STATUS_LABELS[s] }))}
                  className="w-full"
                  ariaLabel="Inhaltsstatus"
                />
              </Field>
            </div>
            <Field label="Weitere Kategorien" hint="Eine Figur kann mehreren Kategorien angehören.">
              <div className="flex flex-wrap gap-2">
                {(categories.data ?? [])
                  .filter((c) => c.id !== form.primaryCategoryId)
                  .map((c) => {
                    const on = form.additionalCategoryIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          set({ additionalCategoryIds: on ? form.additionalCategoryIds.filter((x) => x !== c.id) : [...form.additionalCategoryIds, c.id] })
                        }
                        className={cn("rounded-full border px-3 py-1 text-sm transition-colors", on ? "font-medium" : "opacity-60 hover:opacity-100")}
                        style={{ borderColor: `${c.color}88`, backgroundColor: on ? `${c.color}33` : "transparent", color: c.color }}
                      >
                        {c.name}
                      </button>
                    );
                  })}
              </div>
            </Field>
            <Field label="Tags">
              <TagInput tags={form.tags} onChange={(t) => set({ tags: t })} suggestions={(tags.data ?? []).map((t) => t.name)} />
            </Field>
            <Field label="Andere Namen (Aliasse)" hint="Werden bei der Suche berücksichtigt.">
              <StringListEditor items={form.aliases} onChange={(aliases) => set({ aliases })} placeholder="Alias" addLabel="Alias hinzufügen" />
            </Field>
            <label className="flex items-center gap-3">
              <Switch checked={form.isFavorite} onCheckedChange={(v) => set({ isFavorite: v })} aria-label="Favorit" />
              <span className="text-sm">Als Favorit markieren</span>
            </label>
          </TabsContent>

          <TabsContent value="technique" className="mt-5 space-y-5">
            <Field label="Ausführung">
              <Textarea value={form.execution} rows={7} onChange={(e) => set({ execution: e.target.value })} placeholder="Schritt für Schritt beschreiben …" />
            </Field>
            <div className="grid gap-5 md:grid-cols-2">
              <Field label="Do's">
                <StringListEditor items={form.dos} onChange={(dos) => set({ dos })} placeholder="Do" addLabel="Do hinzufügen" />
              </Field>
              <Field label="Don'ts">
                <StringListEditor items={form.donts} onChange={(donts) => set({ donts })} placeholder="Don't" addLabel="Don't hinzufügen" />
              </Field>
            </div>
            <Field label="Sicherheitshinweise" hint="Eigene Hinweise der Trainerin – kein Sicherheitsversprechen der App.">
              <StringListEditor items={form.safety} onChange={(safety) => set({ safety })} placeholder="Sicherheitshinweis" addLabel="Hinweis hinzufügen" multiline />
            </Field>
            <div className="grid gap-5 md:grid-cols-2">
              <Field label="Typische Fehler">
                <StringListEditor items={form.mistakes} onChange={(mistakes) => set({ mistakes })} placeholder="Fehler" addLabel="Fehler hinzufügen" />
              </Field>
              <Field label="Tipps zur Ausführung">
                <StringListEditor items={form.tips} onChange={(tips) => set({ tips })} placeholder="Tipp" addLabel="Tipp hinzufügen" />
              </Field>
            </div>
          </TabsContent>

          <TabsContent value="prerequisites" className="mt-5 space-y-5">
            <Field label="Benötigte Figuren" hint="Figuren, die vorher beherrscht werden sollten.">
              <div className="space-y-3">
                <FigureChips
                  ids={form.prerequisiteFigureIds}
                  options={allOptions}
                  onRemove={(id) => set({ prerequisiteFigureIds: form.prerequisiteFigureIds.filter((x) => x !== id) })}
                />
                <FigurePicker
                  options={figureOptions}
                  excludeIds={form.prerequisiteFigureIds}
                  onPick={(id) => set({ prerequisiteFigureIds: [...form.prerequisiteFigureIds, id] })}
                  label="Figur als Voraussetzung hinzufügen"
                />
              </div>
            </Field>
            <Field label="Benötigte Griffarten">
              <StringListEditor items={form.grips} onChange={(grips) => set({ grips })} placeholder="z. B. Cup Grip" addLabel="Griffart hinzufügen" />
            </Field>
            <Field label="Benötigte körperliche Fähigkeiten">
              <StringListEditor items={form.skills} onChange={(skills) => set({ skills })} placeholder="z. B. Bauchmuskelkraft" addLabel="Fähigkeit hinzufügen" />
            </Field>
          </TabsContent>

          <TabsContent value="relations" className="mt-5 space-y-6">
            <p className="text-sm text-muted-foreground">
              Beziehungen werden einmal gespeichert und erscheinen automatisch bei beiden Figuren. Sie stammen allein von dir – die App bewertet nichts automatisch.
            </p>
            {error?.field && ["predecessors", "successors", "discouraged", "alternatives"].includes(error.field) && (
              <p className="text-sm text-destructive">{error.message}</p>
            )}
            <Field label="Empfohlene Vorgänger">
              <RelationEditor
                entries={form.predecessors}
                onChange={(predecessors) => set({ predecessors })}
                options={figureOptions}
                excludeIds={[form.id]}
                addLabel="Vorgänger hinzufügen"
              />
            </Field>
            <Field label="Empfohlene Folgefiguren">
              <RelationEditor
                entries={form.successors}
                onChange={(successors) => set({ successors })}
                options={figureOptions}
                excludeIds={[form.id]}
                addLabel="Folgefigur hinzufügen"
              />
            </Field>
            <Field label="Nicht empfohlene Folgefiguren">
              <RelationEditor
                entries={form.discouraged}
                onChange={(discouraged) => set({ discouraged })}
                options={figureOptions}
                excludeIds={[form.id]}
                addLabel="Nicht empfohlene Folgefigur hinzufügen"
              />
            </Field>
            <Field label="Alternative Übergänge">
              <RelationEditor
                entries={form.alternatives}
                onChange={(alternatives) => set({ alternatives })}
                options={figureOptions}
                excludeIds={[form.id]}
                addLabel="Alternative hinzufügen"
              />
            </Field>
          </TabsContent>

          <TabsContent value="media" className="mt-5 space-y-5">
            <div className="grid gap-5 md:grid-cols-2">
              <MediaPicker
                title="Illustration"
                description="Erscheint auf der Sammelkarte. Ohne Bild wird der Standard-Platzhalter gezeigt."
                current={currentMedia("illustration")}
                onPick={() => pickImage("illustration")}
                onRemove={() => removeImage("illustration")}
                busy={mediaBusy !== null}
                working={mediaBusy === "illustration"}
                showDefault
              />
              <MediaPicker
                title="Eigenes Foto"
                description="Optionales Foto, zum Beispiel aus deinem Training."
                current={currentMedia("photo")}
                onPick={() => pickImage("photo")}
                onRemove={() => removeImage("photo")}
                busy={mediaBusy !== null}
                working={mediaBusy === "photo"}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Bilder werden verkleinert in deinem lokalen App-Datenordner gespeichert. Die Originaldatei bleibt unverändert.
            </p>
            <Field label="Video-URL" htmlFor="fig-video" hint="Link zu YouTube, Vimeo o. ä. – es wird nichts heruntergeladen." error={error?.field === "videoUrl" ? error.message : null}>
              <Input
                id="fig-video"
                value={form.videoUrl}
                onChange={(e) => set({ videoUrl: e.target.value })}
                placeholder="https://…"
                inputMode="url"
                aria-invalid={error?.field === "videoUrl"}
              />
            </Field>
          </TabsContent>
        </Tabs>
      </div>

      <div className="fixed right-0 bottom-0 left-[var(--sidebar-w,15rem)] z-30 border-t border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-6 py-3">
          <div className="min-w-0 flex-1 text-sm">
            {error ? (
              <span className="text-destructive">{error.message}</span>
            ) : dirty ? (
              <span className="text-amber-200">Ungespeicherte Änderungen</span>
            ) : (
              <span className="text-muted-foreground">Keine Änderungen</span>
            )}
          </div>
          <Button variant="ghost" onClick={() => navigate(original ? `/figures/${original.id}` : "/figures")} disabled={saving}>
            Abbrechen
          </Button>
          {isNew && (
            <Button variant="outline" onClick={() => save(true)} disabled={saving}>
              Speichern & weitere Figur
            </Button>
          )}
          <Button onClick={() => save()} disabled={saving || mediaBusy !== null} className="bg-brand-gradient text-white hover:opacity-90">
            <Save /> {saving ? "Speichere…" : "Speichern"}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.state === "blocked") blocker.reset();
        }}
        title="Änderungen verwerfen?"
        description="Du hast ungespeicherte Änderungen. Wenn du die Seite verlässt, gehen sie verloren."
        confirmLabel="Verwerfen"
        cancelLabel="Weiter bearbeiten"
        destructive
        onConfirm={() => {
          if (blocker.state === "blocked") blocker.proceed();
        }}
      />
    </div>
  );
}

export default function FigureEditorPage() {
  const { id } = useParams();
  const { service } = useServices();
  const [fresh] = useState(() => service.newInput());
  const figure = useFigure(id);

  if (!id) return <EditorForm initial={fresh} original={null} />;
  if (figure.isLoading) return <div className="p-8 text-muted-foreground">Lade Figur…</div>;
  if (!figure.data) return <div className="p-8 text-muted-foreground">Figur nicht gefunden.</div>;
  return <EditorForm key={figure.data.id} initial={FigureRepository.toInput(figure.data)} original={figure.data} />;
}