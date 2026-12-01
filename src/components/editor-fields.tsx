import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { DifficultyBadge } from "@/components/difficulty";
import type { FigureRef, RelationInput } from "@/domain/types";
import { cn } from "@/lib/utils";

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Liste einzelner Texte (Do's, Don'ts, Tipps, …) mit Hinzufügen/Entfernen. */
export function StringListEditor({
  items,
  onChange,
  placeholder,
  addLabel = "Eintrag hinzufügen",
  multiline,
}: {
  items: string[];
  onChange: (items: string[]) => void;
  placeholder?: string;
  addLabel?: string;
  multiline?: boolean;
}) {
  const update = (i: number, value: string) => onChange(items.map((x, idx) => (idx === i ? value : x)));
  const remove = (i: number) => onChange(items.filter((_, idx) => idx !== i));
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex items-start gap-2">
          {multiline ? (
            <Textarea
              value={item}
              rows={2}
              placeholder={placeholder}
              onChange={(e) => update(i, e.target.value)}
              aria-label={`${placeholder ?? "Eintrag"} ${i + 1}`}
            />
          ) : (
            <Input
              value={item}
              placeholder={placeholder}
              onChange={(e) => update(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (item.trim()) onChange([...items, ""]);
                }
              }}
              aria-label={`${placeholder ?? "Eintrag"} ${i + 1}`}
              autoFocus={item === "" && i === items.length - 1}
            />
          )}
          <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} aria-label="Eintrag entfernen">
            <X />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, ""])}>
        <Plus /> {addLabel}
      </Button>
    </div>
  );
}

/** Freie Eingabe mit Enter/Komma; Vorschläge aus vorhandenen Tags. */
export function TagInput({
  tags,
  onChange,
  suggestions = [],
  placeholder = "Tag eingeben und Enter drücken",
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");
  const has = (t: string) => tags.some((x) => x.toLocaleLowerCase("de") === t.toLocaleLowerCase("de"));
  const add = (raw: string) => {
    const t = raw.trim();
    if (t && !has(t)) onChange([...tags, t]);
    setDraft("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && !draft && tags.length) {
      onChange(tags.slice(0, -1));
    }
  };
  const open = suggestions.filter((s) => !has(s)).slice(0, 12);
  return (
    <div className="space-y-2">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-input/20 p-1.5 focus-within:ring-3 focus-within:ring-ring/40">
        {tags.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs">
            {t}
            <button type="button" aria-label={`Tag ${t} entfernen`} onClick={() => onChange(tags.filter((x) => x !== t))}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => add(draft)}
          placeholder={tags.length ? "" : placeholder}
          aria-label="Tags"
          className="min-w-32 flex-1 bg-transparent px-1.5 py-0.5 text-sm outline-none"
        />
      </div>
      {open.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Vorhanden:
          {open.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="rounded-full border border-border px-2 py-0.5 hover:bg-accent hover:text-foreground"
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Auswahl einer Figur aus der Bibliothek (Suche im Popover). */
export function FigurePicker({
  options,
  excludeIds,
  onPick,
  label = "Figur hinzufügen",
}: {
  options: FigureRef[];
  excludeIds: string[];
  onPick: (id: string) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const available = useMemo(() => options.filter((o) => !excludeIds.includes(o.id)), [options, excludeIds]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={buttonVariants({ variant: "outline", size: "sm" })}>
        <Plus /> {label}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <Command>
          <CommandInput placeholder="Figur suchen…" autoFocus />
          <CommandList>
            <CommandEmpty>Keine passende Figur gefunden.</CommandEmpty>
            {available.map((f) => (
              <CommandItem
                key={f.id}
                value={f.name}
                onSelect={() => {
                  onPick(f.id);
                  setOpen(false);
                }}
              >
                <span className="flex-1 truncate">{f.name}</span>
                <DifficultyBadge level={f.difficulty} />
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function FigureChips({
  ids,
  options,
  onRemove,
  emptyText = "Keine Figuren ausgewählt",
}: {
  ids: string[];
  options: FigureRef[];
  onRemove: (id: string) => void;
  emptyText?: string;
}) {
  const byId = new Map(options.map((o) => [o.id, o]));
  if (ids.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {ids.map((id) => {
        const f = byId.get(id);
        return (
          <span key={id} className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1 text-sm">
            {f?.name ?? "Unbekannte Figur"}
            {f && <DifficultyBadge level={f.difficulty} />}
            <button type="button" aria-label={`${f?.name ?? "Figur"} entfernen`} onClick={() => onRemove(id)}>
              <X className="size-3.5" />
            </button>
          </span>
        );
      })}
    </div>
  );
}

/** Beziehungsliste: je Eintrag eine Figur, eine Beschreibung des Übergangs und eine Begründung. */
export function RelationEditor({
  entries,
  onChange,
  options,
  excludeIds,
  addLabel,
}: {
  entries: RelationInput[];
  onChange: (entries: RelationInput[]) => void;
  options: FigureRef[];
  excludeIds: string[];
  addLabel: string;
}) {
  const byId = new Map(options.map((o) => [o.id, o]));
  const update = (id: string, patch: Partial<RelationInput>) =>
    onChange(entries.map((e) => (e.figureId === id ? { ...e, ...patch } : e)));
  return (
    <div className="space-y-3">
      {entries.map((e) => {
        const f = byId.get(e.figureId);
        return (
          <div key={e.figureId} className="space-y-2 rounded-xl border border-border bg-card/60 p-3">
            <div className="flex items-center gap-2">
              <span className="flex-1 font-medium">{f?.name ?? "Unbekannte Figur"}</span>
              {f && <DifficultyBadge level={f.difficulty} />}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Beziehung zu ${f?.name ?? "Figur"} entfernen`}
                onClick={() => onChange(entries.filter((x) => x.figureId !== e.figureId))}
              >
                <X />
              </Button>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <Input
                value={e.description}
                placeholder="Beschreibung des Übergangs"
                aria-label={`Beschreibung für ${f?.name ?? "Figur"}`}
                onChange={(ev) => update(e.figureId, { description: ev.target.value })}
              />
              <Input
                value={e.reason}
                placeholder="Begründung"
                aria-label={`Begründung für ${f?.name ?? "Figur"}`}
                onChange={(ev) => update(e.figureId, { reason: ev.target.value })}
              />
            </div>
          </div>
        );
      })}
      <FigurePicker
        options={options}
        excludeIds={[...excludeIds, ...entries.map((e) => e.figureId)]}
        label={addLabel}
        onPick={(id) => onChange([...entries, { figureId: id, description: "", reason: "" }])}
      />
    </div>
  );
}
