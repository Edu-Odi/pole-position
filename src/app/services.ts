import { createContext, useContext } from "react";
import type { FigureService } from "@/services/figureService";
import type { WorkflowService } from "@/services/workflowService";
import type { ExportService } from "@/services/exportService";
import type { AppPlatform, MediaStore } from "@/platform/ports";

export interface Services {
  service: FigureService;
  planner: WorkflowService;
  exporter: ExportService;
  platform: AppPlatform;
  media: MediaStore;
}

const ServicesContext = createContext<Services | null>(null);

export const ServicesProvider = ServicesContext.Provider;

export function useServices(): Services {
  const ctx = useContext(ServicesContext);
  if (!ctx) throw new Error("Services sind nicht initialisiert");
  return ctx;
}
