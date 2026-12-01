export type Difficulty = 1 | 2 | 3 | 4 | 5;

export const FIGURE_TYPES = ["trick", "spin", "transition", "floorwork", "conditioning", "other"] as const;
export type FigureType = (typeof FIGURE_TYPES)[number];

export const CONTENT_STATUSES = ["draft", "reviewed"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const FIGURE_TYPE_LABELS: Record<FigureType, string> = {
  trick: "Trick",
  spin: "Spin",
  transition: "Transition",
  floorwork: "Floorwork",
  conditioning: "Conditioning",
  other: "Sonstiges",
};

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  draft: "Entwurf",
  reviewed: "Geprüft",
};

export interface Category {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string | null;
  sortOrder: number;
  isSystem: boolean;
}

export interface CategoryWithCount extends Category {
  figureCount: number;
}

export interface CategoryRef {
  id: string;
  name: string;
  color: string;
  icon: string | null;
  isPrimary: boolean;
}

export interface TagWithCount {
  id: string;
  name: string;
  figureCount: number;
}

export interface MediaRef {
  id: string;
  relPath: string;
  thumbPath: string;
  sha256: string;
  width: number;
  height: number;
}

/** Ergebnis des Rust-Imports; wird erst beim Speichern der Figur in der Datenbank verknüpft. */
export interface ImportedMedia {
  relPath: string;
  thumbPath: string;
  sha256: string;
  width: number;
  height: number;
}

export type MediaChange = { action: "keep" } | { action: "remove" } | { action: "set"; media: ImportedMedia };

export interface FigureSummary {
  id: string;
  name: string;
  description: string;
  difficulty: Difficulty;
  figureType: FigureType;
  contentStatus: ContentStatus;
  isFavorite: boolean;
  thumbPath: string | null;
  categories: CategoryRef[];
  primaryCategory: CategoryRef | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface RelationEntry {
  figureId: string;
  name: string;
  difficulty: Difficulty;
  description: string;
  reason: string;
}

export interface FigureRelations {
  predecessors: RelationEntry[];
  successors: RelationEntry[];
  discouraged: RelationEntry[];
  alternatives: RelationEntry[];
}

export interface FigureRef {
  id: string;
  name: string;
  difficulty: Difficulty;
}

export interface Figure {
  id: string;
  name: string;
  description: string;
  difficulty: Difficulty;
  figureType: FigureType;
  contentStatus: ContentStatus;
  execution: string;
  videoUrl: string;
  aliases: string[];
  categories: CategoryRef[];
  primaryCategory: CategoryRef | null;
  tags: string[];
  isFavorite: boolean;
  dos: string[];
  donts: string[];
  safety: string[];
  mistakes: string[];
  tips: string[];
  prerequisiteFigures: FigureRef[];
  grips: string[];
  skills: string[];
  relations: FigureRelations;
  requiredBy: FigureRef[];
  illustration: MediaRef | null;
  photo: MediaRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface RelationInput {
  figureId: string;
  description: string;
  reason: string;
}

export interface FigureInput {
  id: string;
  name: string;
  description: string;
  difficulty: Difficulty;
  figureType: FigureType;
  contentStatus: ContentStatus;
  execution: string;
  videoUrl: string;
  aliases: string[];
  primaryCategoryId: string | null;
  additionalCategoryIds: string[];
  tags: string[];
  isFavorite: boolean;
  dos: string[];
  donts: string[];
  safety: string[];
  mistakes: string[];
  tips: string[];
  prerequisiteFigureIds: string[];
  grips: string[];
  skills: string[];
  predecessors: RelationInput[];
  successors: RelationInput[];
  discouraged: RelationInput[];
  alternatives: RelationInput[];
  illustration: MediaChange;
  photo: MediaChange;
}

export type FigureSortKey = "name" | "difficulty" | "updated";

export interface FigureFilter {
  query: string;
  difficulties: Difficulty[];
  categoryIds: string[];
  tagIds: string[];
  favoritesOnly: boolean;
  sort: FigureSortKey;
  direction: "asc" | "desc";
}

export const EMPTY_FILTER: FigureFilter = {
  query: "",
  difficulties: [],
  categoryIds: [],
  tagIds: [],
  favoritesOnly: false,
  sort: "name",
  direction: "asc",
};

export interface DeleteImpact {
  relationCount: number;
  requiredBy: FigureRef[];
  hasMedia: boolean;
  /** Kurse, die die Figur verwenden – solange das der Fall ist, kann sie nicht gelöscht werden. */
  usedInWorkflows: Array<{ id: string; name: string }>;
}
