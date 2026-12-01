import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "@/app/App";
import { ServicesProvider, type Services } from "@/app/services";
import { TauriPlatform, TauriSql } from "@/platform/tauri";
import { FigureService } from "@/services/figureService";
import { WorkflowService } from "@/services/workflowService";
import { ExportService } from "@/services/exportService";
import "@/index.css";

const root = createRoot(document.getElementById("root")!);

function Fatal({ title, message }: { title: string; message: string }) {
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="max-w-lg space-y-3 rounded-2xl border border-destructive/40 bg-card p-8">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}

async function bootstrap() {
  if (!("__TAURI_INTERNALS__" in window)) {
    root.render(
      <Fatal
        title="Bitte als Desktop-App starten"
        message="pole-position speichert alle Daten in einer lokalen SQLite-Datenbank und läuft deshalb im Tauri-Fenster (npm run tauri dev)."
      />,
    );
    return;
  }
  try {
    const platform = new TauriPlatform();
    await platform.info();
    const sql = new TauriSql();
    const figureService = new FigureService(sql, platform);
    const planner = new WorkflowService(sql);
    const services: Services = { service: figureService, planner, exporter: new ExportService(sql, figureService, planner), platform, media: platform };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 } } });
    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <ServicesProvider value={services}>
            <App />
          </ServicesProvider>
        </QueryClientProvider>
      </StrictMode>,
    );
  } catch (e) {
    root.render(<Fatal title="pole-position konnte nicht starten" message={e instanceof Error ? e.message : String(e)} />);
  }
}

void bootstrap();
