import { cn } from "@/lib/utils";
import { DIFFICULTIES, difficultyStyle } from "@/domain/difficulty";

export function DifficultyPips({ level, className }: { level: number; className?: string }) {
  const { color } = difficultyStyle(level);
  return (
    <span className={cn("inline-flex items-center gap-1", className)} aria-hidden>
      {DIFFICULTIES.map((d) => (
        <span
          key={d.level}
          className="h-1.5 w-4 rounded-full transition-colors"
          style={{ backgroundColor: d.level <= level ? color : "rgba(255,255,255,0.12)" }}
        />
      ))}
    </span>
  );
}

export function DifficultyBadge({ level, className, showName }: { level: number; className?: string; showName?: boolean }) {
  const { color, name } = difficultyStyle(level);
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium", className)}
      style={{ borderColor: `${color}66`, backgroundColor: `${color}1f`, color }}
      title={`Level ${level} · ${name}`}
    >
      <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
      Level {level}
      {showName && <span className="opacity-80">· {name}</span>}
    </span>
  );
}

/** Auswahl 1–5 mit den Schwierigkeitsfarben. */
export function DifficultyPicker({ value, onChange }: { value: number; onChange: (level: 1 | 2 | 3 | 4 | 5) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Schwierigkeitsgrad">
      {DIFFICULTIES.map((d) => {
        const active = d.level === value;
        return (
          <button
            key={d.level}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(d.level)}
            className={cn(
              "flex min-w-24 flex-col items-center gap-0.5 rounded-xl border px-3 py-2 text-sm transition-all outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              active ? "scale-[1.03] font-semibold" : "opacity-70 hover:opacity-100",
            )}
            style={{
              borderColor: active ? d.color : "rgba(167,139,250,0.2)",
              backgroundColor: active ? `${d.color}26` : "transparent",
              color: active ? d.color : undefined,
              boxShadow: active ? `0 0 18px -6px ${d.color}` : undefined,
            }}
          >
            <span>Level {d.level}</span>
            <span className="text-[11px] font-normal opacity-80">{d.name}</span>
          </button>
        );
      })}
    </div>
  );
}
