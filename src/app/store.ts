import { create } from "zustand";
import { persist } from "zustand/middleware";
import { EMPTY_FILTER, type FigureFilter } from "@/domain/types";

export type ViewMode = "collection" | "list";

interface LibraryUiState {
  viewMode: ViewMode;
  filter: FigureFilter;
  setViewMode: (mode: ViewMode) => void;
  setFilter: (patch: Partial<FigureFilter>) => void;
  resetFilter: () => void;
}

/** Ansicht und Sortierung bleiben erhalten; Suche und Filter gelten für die laufende Sitzung. */
export const useLibraryUi = create<LibraryUiState>()(
  persist(
    (set) => ({
      viewMode: "collection",
      filter: EMPTY_FILTER,
      setViewMode: (viewMode) => set({ viewMode }),
      setFilter: (patch) => set((s) => ({ filter: { ...s.filter, ...patch } })),
      resetFilter: () => set((s) => ({ filter: { ...EMPTY_FILTER, sort: s.filter.sort, direction: s.filter.direction } })),
    }),
    {
      name: "pole-position-library-ui",
      partialize: (s) => ({
        viewMode: s.viewMode,
        filter: { ...EMPTY_FILTER, sort: s.filter.sort, direction: s.filter.direction },
      }),
    },
  ),
);
