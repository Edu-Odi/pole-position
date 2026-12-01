import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/editor-fields";
import { SimpleSelect } from "@/components/SimpleSelect";
import { errorText } from "@/app/notify";
import { COURSE_LEVELS, COURSE_LEVEL_LABELS, type CourseLevel, type WorkflowMeta, type WorkflowMetaInput } from "@/domain/workflow";

const EMPTY: WorkflowMetaInput = { name: "", description: "", courseLevel: "mixed", estimatedDurationMin: null, goal: "", notes: "" };

export const COURSE_LEVEL_OPTIONS = COURSE_LEVELS.map((l) => ({ value: l, label: COURSE_LEVEL_LABELS[l] }));

/** Dialog zum Anlegen und Bearbeiten der Kurs-Grunddaten. */
export function WorkflowMetaDialog({
  open,
  onOpenChange,
  workflow,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workflow: WorkflowMeta | null;
  onSubmit: (input: WorkflowMetaInput) => Promise<void>;
}) {
  const [form, setForm] = useState<WorkflowMetaInput>(EMPTY);
  const [minutes, setMinutes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(workflow ? { name: workflow.name, description: workflow.description, courseLevel: workflow.courseLevel, estimatedDurationMin: workflow.estimatedDurationMin, goal: workflow.goal, notes: workflow.notes } : EMPTY);
    setMinutes(workflow?.estimatedDurationMin?.toString() ?? "");
    setError(null);
  }, [open, workflow]);

  const submit = async () => {
    const trimmed = minutes.trim();
    const parsed = trimmed === "" ? null : Number(trimmed);
    if (parsed !== null && !Number.isFinite(parsed)) {
      setError("Bitte die Dauer in Minuten als Zahl angeben");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ ...form, estimatedDurationMin: parsed });
      onOpenChange(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{workflow ? "Kurs bearbeiten" : "Neuer Kurs"}</DialogTitle>
            <DialogDescription>Die Gesamtdauer berechnet sich aus den Karten im Ablauf; hier kannst du eine Zielzeit angeben.</DialogDescription>
          </DialogHeader>
          <Field label="Name *" htmlFor="wf-name">
            <Input id="wf-name" value={form.name} maxLength={120} autoFocus onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kurslevel">
              <SimpleSelect<CourseLevel> value={form.courseLevel} onChange={(courseLevel) => setForm({ ...form, courseLevel })} options={COURSE_LEVEL_OPTIONS} className="w-full" ariaLabel="Kurslevel" />
            </Field>
            <Field label="Geschätzte Gesamtdauer (Minuten)" htmlFor="wf-minutes">
              <Input id="wf-minutes" inputMode="numeric" value={minutes} placeholder="z. B. 60" onChange={(e) => setMinutes(e.target.value)} />
            </Field>
          </div>
          <Field label="Beschreibung" htmlFor="wf-desc">
            <Textarea id="wf-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Zielsetzung" htmlFor="wf-goal">
            <Textarea id="wf-goal" rows={2} value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} />
          </Field>
          <Field label="Notizen" htmlFor="wf-notes">
            <Textarea id="wf-notes" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Abbrechen
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Speichere…" : workflow ? "Speichern" : "Kurs anlegen"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
