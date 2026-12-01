import type { Difficulty } from "./types";

export interface DifficultyStyle {
  level: Difficulty;
  name: string;
  color: string;
}

export const DIFFICULTIES: readonly DifficultyStyle[] = [
  { level: 1, name: "Grün", color: "#22c55e" },
  { level: 2, name: "Hellgrün", color: "#84cc16" },
  { level: 3, name: "Gelb", color: "#eab308" },
  { level: 4, name: "Orange", color: "#f97316" },
  { level: 5, name: "Rot", color: "#ef4444" },
];

export function difficultyStyle(level: number): DifficultyStyle {
  const found = DIFFICULTIES.find((d) => d.level === level);
  return found ?? DIFFICULTIES[0]!;
}
