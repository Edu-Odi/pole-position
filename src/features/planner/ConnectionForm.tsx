import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/editor-fields";
import {
  CONNECTION_RATINGS,
  CONNECTION_RATING_COLORS,
  CONNECTION_RATING_LABELS,
  type ConnectionInput,
  type ConnectionRating,
} from "@/domain/workflow";
import { cn } from "@/lib/utils";

export const EMPTY_CONNECTION: ConnectionInput = { rating: "unreviewed", description: "", prerequisites: "", technicalNotes: "", alternativeNotes: "" };

export function RatingDot({ rating, className }: { rating: ConnectionRating; className?: string }) {
  return <span className={cn("inline-block size-2.5 shrink-0 rounded-full", className)} style={{ backgroundColor: CONNECTION_RATING_COLORS[rating] }} aria-hidden />;
}

/** Bewertung und Details eines Übergangs. Gilt für den Linear Planner und den Visual Flow gleichermaßen. */
export function ConnectionForm({
  sourceName,
  targetName,
  initial,
  exists,
  onSave,
  onDelete,
  compact,
}: {
  sourceName: string;
  targetName: string;
  initial: ConnectionInput;
  exists: boolean;
  onSave: (input: ConnectionInput) => Promise<unknown>;
  onDelete?: () => void;
  compact?: boolean;
}) {
  const [form, setForm] = useState<ConnectionInput>(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => setForm(initial), [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          await onSave(form);
        } finally {
          setSaving(false);
        }
      }}
    >
      <p className="text-sm">
        <span className="font-medium">{sourceName}</span> <span className="text-muted-foreground">→</span> <span className="font-medium">{targetName}</span>
      </p>
      <Field label="Bewertung des Übergangs">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Bewertung des Übergangs">
          {CONNECTION_RATINGS.map((r) => {
            const active = form.rating === r;
            const color = CONNECTION_RATING_COLORS[r];
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setForm({ ...form, rating: r })}
                className={cn("flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50", active ? "font-semibold" : "opacity-70 hover:opacity-100")}
                style={{ borderColor: active ? color : "rgba(167,139,250,0.2)", backgroundColor: active ? `${color}22` : "transparent", color: active ? color : undefined }}
              >
                <RatingDot rating={r} /> {CONNECTION_RATING_LABELS[r]}
              </button>
            );
          })}
        </div>
      </Field>
      <Field label="Beschreibung des Übergangs" htmlFor="conn-desc">
        <Textarea id="conn-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </Field>
      {!compact && (
        <>
          <Field label="Voraussetzungen" htmlFor="conn-pre">
            <Input id="conn-pre" value={form.prerequisites} onChange={(e) => setForm({ ...form, prerequisites: e.target.value })} />
          </Field>
          <Field label="Technische Hinweise" htmlFor="conn-tech">
            <Textarea id="conn-tech" rows={2} value={form.technicalNotes} onChange={(e) => setForm({ ...form, technicalNotes: e.target.value })} />
          </Field>
          <Field label="Alternative Übergänge" htmlFor="conn-alt">
            <Textarea id="conn-alt" rows={2} value={form.alternativeNotes} onChange={(e) => setForm({ ...form, alternativeNotes: e.target.value })} />
          </Field>
        </>
      )}
      <p className="text-[11px] leading-4 text-muted-foreground">Die Bewertung liegt bei dir – pole-position ist ein Planungstool und gibt keine Sicherheitsfreigabe.</p>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={saving || (exists && !dirty)}>
          {exists ? "Speichern" : "Verbindung anlegen"}
        </Button>
        {exists && onDelete && (
          <Button type="button" variant="ghost" size="sm" onClick={onDelete}>
            <Trash2 /> Verbindung löschen
          </Button>
        )}
      </div>
    </form>
  );
}
