import { useEffect, useState, type ReactNode } from "react";
import { ArrowDownAZ, ArrowUpAZ, ChevronDown, LayoutGrid, List, Search, Star, X } from "lucide-react";
import { useCategories, useTags } from "@/app/queries";
import { useLibraryUi } from "@/app/store";
import { SimpleSelect } from "@/components/SimpleSelect";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DIFFICULTIES } from "@/domain/difficulty";
import { hasActiveFilters } from "@/domain/search";
import type { Difficulty, FigureSortKey } from "@/domain/types";
import { cn } from "@/lib/utils";

function FilterPopover({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger className={cn(buttonVariants({ variant: "outline" }), count > 0 && "border-primary/70 bg-primary/10")}>
        {label}
        {count > 0 && <span className="grid size-5 place-items-center rounded-full bg-primary text-[11px] text-primary-foreground">{count}</span>}
        <ChevronDown className="size-3.5 opacity-60" />
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-80 w-64 overflow-y-auto">
        {children}
      </PopoverContent>
    </Popover>
  );
}

function CheckRow({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-accent/60">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      {children}
    </label>
  );
}

const toggle = <T,>(list: T[], item: T, on: boolean): T[] => (on ? [...list, item] : list.filter((x) => x !== item));

export function FigureFilters({ total, shown }: { total: number; shown: number }) {
  const { filter, setFilter, resetFilter, viewMode, setViewMode } = useLibraryUi();
  const categories = useCategories();
  const tags = useTags();

  const [query, setQuery] = useState(filter.query);
  useEffect(() => setQuery(filter.query), [filter.query]);
  useEffect(() => {
    const t = setTimeout(() => query !== filter.query && setFilter({ query }), 150);
    return () => clearTimeout(t);
  }, [query, filter.query, setFilter]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-64 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="figure-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Suchen: Name, Alias, Beschreibung, Tag …  (Strg+F)"
            className="h-9 pr-8 pl-8"
            aria-label="Figuren durchsuchen"
          />
          {query && (
            <button
              type="button"
              aria-label="Suche leeren"
              onClick={() => {
                setQuery("");
                setFilter({ query: "" });
              }}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <FilterPopover label="Level" count={filter.difficulties.length}>
          {DIFFICULTIES.map((d) => (
            <CheckRow
              key={d.level}
              checked={filter.difficulties.includes(d.level)}
              onChange={(on) => setFilter({ difficulties: toggle<Difficulty>(filter.difficulties, d.level, on) })}
            >
              <span className="size-2.5 rounded-full" style={{ backgroundColor: d.color }} />
              Level {d.level} · {d.name}
            </CheckRow>
          ))}
        </FilterPopover>

        <FilterPopover label="Kategorie" count={filter.categoryIds.length}>
          {(categories.data ?? []).map((c) => (
            <CheckRow key={c.id} checked={filter.categoryIds.includes(c.id)} onChange={(on) => setFilter({ categoryIds: toggle(filter.categoryIds, c.id, on) })}>
              <span className="size-2.5 rounded-full" style={{ backgroundColor: c.color }} />
              <span className="flex-1 truncate">{c.name}</span>
              <span className="text-xs text-muted-foreground">{c.figureCount}</span>
            </CheckRow>
          ))}
        </FilterPopover>

        <FilterPopover label="Tags" count={filter.tagIds.length}>
          {(tags.data ?? []).length === 0 && <p className="p-1 text-sm text-muted-foreground">Noch keine Tags vergeben.</p>}
          {(tags.data ?? []).map((t) => (
            <CheckRow key={t.id} checked={filter.tagIds.includes(t.id)} onChange={(on) => setFilter({ tagIds: toggle(filter.tagIds, t.id, on) })}>
              <span className="flex-1 truncate">{t.name}</span>
              <span className="text-xs text-muted-foreground">{t.figureCount}</span>
            </CheckRow>
          ))}
        </FilterPopover>

        <Toggle
          pressed={filter.favoritesOnly}
          onPressedChange={(v) => setFilter({ favoritesOnly: v })}
          variant="outline"
          className={cn("h-8 gap-1.5 px-2.5", filter.favoritesOnly && "border-amber-300/60 text-amber-200")}
          aria-label="Nur Favoriten"
        >
          <Star className={cn("size-4", filter.favoritesOnly && "fill-amber-300 text-amber-300")} /> Favoriten
        </Toggle>

        <div className="ml-auto flex items-center gap-2">
          <SimpleSelect<FigureSortKey>
            value={filter.sort}
            onChange={(sort) => setFilter({ sort, direction: sort === "updated" ? "desc" : "asc" })}
            ariaLabel="Sortierung"
            options={[
              { value: "name", label: "Name" },
              { value: "difficulty", label: "Schwierigkeitsgrad" },
              { value: "updated", label: "Zuletzt geändert" },
            ]}
            className="w-44"
          />
          <Button
            variant="outline"
            size="icon"
            aria-label={filter.direction === "asc" ? "Aufsteigend sortiert – umkehren" : "Absteigend sortiert – umkehren"}
            onClick={() => setFilter({ direction: filter.direction === "asc" ? "desc" : "asc" })}
          >
            {filter.direction === "asc" ? <ArrowDownAZ /> : <ArrowUpAZ />}
          </Button>
          <ToggleGroup
            value={[viewMode]}
            onValueChange={(v) => v[0] && setViewMode(v[0] as "collection" | "list")}
            variant="outline"
            aria-label="Ansicht"
          >
            <ToggleGroupItem value="collection" aria-label="Kartenansicht">
              <LayoutGrid />
            </ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label="Listenansicht">
              <List />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span>
          {shown === total ? `${total} Figuren` : `${shown} von ${total} Figuren`}
        </span>
        {hasActiveFilters(filter) && (
          <Button variant="ghost" size="xs" onClick={() => resetFilter()}>
            <X /> Filter zurücksetzen
          </Button>
        )}
      </div>
    </div>
  );
}
