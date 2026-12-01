import { useId } from "react";
import { useDefaultIllustration } from "@/app/queries";
import { useServices } from "@/app/services";
import { difficultyStyle } from "@/domain/difficulty";
import type { FigureType } from "@/domain/types";
import { cn } from "@/lib/utils";

/** Standard-Platzhalter: Pole mit einer stilisierten Linienführung je Figurentyp. */
export function PlaceholderIllustration({
  type = "trick",
  level = 1,
  className,
}: {
  type?: FigureType;
  level?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const accent = difficultyStyle(level).color;
  return (
    <svg viewBox="0 0 300 375" className={cn("block", className)} role="img" aria-label="Platzhalter-Illustration" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`bg${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1b1030" />
          <stop offset="0.55" stopColor="#2a1450" />
          <stop offset="1" stopColor="#4a1442" />
        </linearGradient>
        <radialGradient id={`glow${uid}`} cx="0.5" cy="0.45" r="0.6">
          <stop offset="0" stopColor="#c084fc" stopOpacity="0.35" />
          <stop offset="1" stopColor="#c084fc" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`pole${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#6b5a8a" />
          <stop offset="0.5" stopColor="#f3e8ff" />
          <stop offset="1" stopColor="#6b5a8a" />
        </linearGradient>
      </defs>
      <rect width="300" height="375" fill={`url(#bg${uid})`} />
      <rect width="300" height="375" fill={`url(#glow${uid})`} />
      <ellipse cx="150" cy="338" rx="105" ry="14" fill={accent} opacity="0.16" />
      <g fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" opacity="0.85">
        {type === "spin" && (
          <>
            <ellipse cx="150" cy="170" rx="70" ry="22" />
            <ellipse cx="150" cy="170" rx="52" ry="14" opacity="0.5" />
            <path d="M150 128 C 176 150, 126 190, 150 214" />
          </>
        )}
        {type === "transition" && <path d="M92 120 C 150 160, 90 220, 150 250 S 206 290, 214 300" />}
        {type === "floorwork" && <path d="M60 300 C 100 270, 130 320, 170 292 S 230 276, 252 300" />}
        {type === "conditioning" && <path d="M70 280 L 230 262 M88 280 L 88 310 M214 266 L 214 310" />}
        {(type === "trick" || type === "other") && (
          <>
            <path d="M150 110 L 150 200" />
            <path d="M150 140 L 100 170 M150 140 L 205 120" />
            <path d="M150 200 L 112 260 M150 200 L 196 240" />
            <circle cx="150" cy="96" r="12" />
          </>
        )}
      </g>
      <rect x="143" y="14" width="14" height="330" rx="7" fill={`url(#pole${uid})`} opacity="0.9" />
    </svg>
  );
}

interface FigureImageProps {
  /** Relativer Medienpfad (Vorschau oder Original); `null` zeigt den Standard-Platzhalter. */
  path?: string | null;
  type?: FigureType;
  level?: number;
  alt: string;
  className?: string;
  /** Welche Größe des eigenen Standardbilds verwendet wird, wenn `path` fehlt. */
  size?: "thumb" | "full";
  /** Eigenes Standardbild berücksichtigen (nur bei fehlendem Bild). */
  useDefault?: boolean;
  /** Bild sofort laden (für Druckansichten). */
  eager?: boolean;
}

export function FigureImage({ path, type, level, alt, className, size = "thumb", useDefault = true, eager = false }: FigureImageProps) {
  const { media } = useServices();
  const defaultImage = useDefaultIllustration();
  const fallback = useDefault ? (size === "full" ? defaultImage.data?.relPath : defaultImage.data?.thumbPath) : null;
  const rel = path ?? fallback ?? null;
  if (!rel) return <PlaceholderIllustration type={type} level={level} className={className} />;
  return <img src={media.urlFor(rel)} alt={alt} loading={eager ? "eager" : "lazy"} draggable={false}   className={cn("block object-top", className)} />;
}
