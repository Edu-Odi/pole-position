import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface Option<T extends string> {
  value: T;
  label: string;
}

export function SimpleSelect<T extends string>({
  value,
  onChange,
  options,
  className,
  size,
  ariaLabel,
  placeholder,
}: {
  value: T | null;
  onChange: (value: T) => void;
  options: Option<T>[];
  className?: string;
  size?: "sm" | "default";
  ariaLabel?: string;
  placeholder?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as T)} items={options}>
      <SelectTrigger className={className} size={size} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
