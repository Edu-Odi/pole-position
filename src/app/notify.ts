import { toast } from "sonner";

export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return "Unbekannter Fehler";
}

export function useNotify() {
  return {
    success: (message: string) => toast.success(message),
    error: (e: unknown, prefix?: string) => toast.error(prefix ? `${prefix}: ${errorText(e)}` : errorText(e)),
  };
}
